'use strict';
const { setupEnv, makeClient, TEST_PASSWORD, fakeWebm } = require('./_harness');

const dataDir = setupEnv();
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createApp } = require('../server');
const store = require('../src/store');

let server;
let base;
const { raw, login, call } = makeClient(() => base);
const audioBody = (buf, mime = 'audio/webm') => ({ data: buf.toString('base64'), mime, duration: 3 });

before(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

/* ------------------------------ المصادقة والجلسات ------------------------------ */

test('كلمات المرور مجزّأة، والرموز الخام غير مخزنة في ملف البيانات', async () => {
  const { token } = await login('nour');
  const file = fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8');
  assert.ok(!file.includes(TEST_PASSWORD), 'كلمة المرور ظاهرة في الملف');
  assert.ok(!/"password"\s*:/.test(file), 'حقل password قديم ما زال موجوداً');
  assert.ok(file.includes('scrypt$'), 'لا توجد تجزئة scrypt');
  assert.ok(!file.includes(token), 'الرمز الخام مخزن');
  assert.ok(file.includes(crypto.createHash('sha256').update(token).digest('hex')), 'لا أثر لتجزئة الرمز');
});

test('الرمز لا يُقبل من عنوان URL إطلاقاً', async () => {
  const { token } = await login('nour');
  assert.strictEqual((await raw('GET', `/api/auth/me?token=${token}`)).status, 401);
  assert.strictEqual((await raw('GET', `/api/auth/me?token=${token}`, { token })).status, 200);
});

test('رسالة الخطأ واحدة لاسم مستخدم خاطئ وكلمة مرور خاطئة', async () => {
  const a = await login('nour', 'wrong-password');
  const b = await login('no-such-user', 'wrong-password');
  assert.strictEqual(a.status, 401);
  assert.strictEqual(b.status, 401);
  assert.strictEqual(a.data.error, b.data.error);
});

test('الكوكي HttpOnly + SameSite=Strict ويعمل للمصادقة، وتسجيل الخروج يبطله', async () => {
  const res = await login('nour');
  const setCookie = res.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Strict/i);
  assert.strictEqual((await raw('GET', '/api/auth/me', { cookie: res.cookie })).status, 200);
  const out = await raw('POST', '/api/auth/logout', { cookie: res.cookie });
  assert.strictEqual(out.status, 200);
  assert.strictEqual((await raw('GET', '/api/auth/me', { cookie: res.cookie })).status, 401);
  assert.strictEqual((await raw('GET', '/api/auth/me', { token: res.token })).status, 401, 'الرمز نفسه يجب أن يُبطل');
});

test('CSRF: طلب كتابة بكوكي من أصل آخر يُرفض', async () => {
  const { cookie } = await login('nour');
  const evil = await raw('POST', '/api/chapters', { cookie, headers: { Origin: 'http://evil.example' }, body: { title: 'x' } });
  assert.strictEqual(evil.status, 403);
  const cross = await raw('POST', '/api/chapters', { cookie, headers: { 'Sec-Fetch-Site': 'cross-site' }, body: { title: 'x' } });
  assert.strictEqual(cross.status, 403);
  const own = await raw('POST', '/api/chapters', { cookie, headers: { Origin: base }, body: { title: 'من نفس الأصل', content: 'م' } });
  assert.strictEqual(own.status, 201);
});

test('انتهاء الجلسة المطلق وبالخمول', async () => {
  const absolute = await login('nour');
  const idle = await login('nour');
  const db = store.load();
  const key = (t) => crypto.createHash('sha256').update(t).digest('hex');
  db.sessions[key(absolute.token)].expiresAt = Date.now() - 1000;
  db.sessions[key(idle.token)].lastSeenAt = Date.now() - 3 * 60 * 60 * 1000;
  const a = await call(absolute.token, 'GET', '/dashboard');
  const i = await call(idle.token, 'GET', '/dashboard');
  assert.strictEqual(a.status, 401);
  assert.strictEqual(i.status, 401);
  assert.ok(!db.sessions[key(absolute.token)], 'الجلسة المنتهية لم تُحذف');
});

test('تعطيل الحساب يُبطل جلساته ويمنع دخوله، والإدارة لا تعطّل نفسها', async () => {
  const admin = await login('admin');
  const victim = await login('sara');
  assert.strictEqual((await call(victim.token, 'GET', '/dashboard')).status, 200);
  assert.strictEqual((await call(admin.token, 'PATCH', '/users/u_std3', { disabled: true })).status, 200);
  assert.strictEqual((await call(victim.token, 'GET', '/dashboard')).status, 401);
  assert.strictEqual((await login('sara')).status, 401);
  assert.strictEqual((await call(admin.token, 'PATCH', '/users/u_admin', { disabled: true })).status, 403);
  await call(admin.token, 'PATCH', '/users/u_std3', { disabled: false });
  assert.strictEqual((await login('sara')).status, 200);
});

test('كلمة مرور جديدة بإلزام التغيير، وتغييرها يُبطل بقية الجلسات', async () => {
  const admin = await login('admin');
  const created = await call(admin.token, 'POST', '/users', { username: 'newbie', password: 'Temp-Pass-4455', name: 'مستخدم جديد', role: 'student' });
  assert.strictEqual(created.status, 201);
  assert.strictEqual(created.data.mustChangePassword, true);

  const first = await login('newbie', 'Temp-Pass-4455');
  const second = await login('newbie', 'Temp-Pass-4455');
  const blocked = await call(first.token, 'GET', '/dashboard');
  assert.strictEqual(blocked.status, 403);
  assert.strictEqual(blocked.data.code, 'PASSWORD_CHANGE_REQUIRED');

  assert.strictEqual((await call(first.token, 'POST', '/auth/change-password', { currentPassword: 'غير-صحيحة-1', newPassword: 'Another-Pass-77' })).status, 400);
  assert.strictEqual((await call(first.token, 'POST', '/auth/change-password', { currentPassword: 'Temp-Pass-4455', newPassword: '12345678' })).status, 400);
  assert.strictEqual((await call(first.token, 'POST', '/auth/change-password', { currentPassword: 'Temp-Pass-4455', newPassword: 'Another-Pass-77' })).status, 200);

  assert.strictEqual((await call(first.token, 'GET', '/dashboard')).status, 200);
  assert.strictEqual((await call(second.token, 'GET', '/dashboard')).status, 401, 'الجلسة الأخرى يجب أن تُبطل');
  assert.strictEqual((await login('newbie', 'Temp-Pass-4455')).status, 401);
  assert.strictEqual((await login('newbie', 'Another-Pass-77')).status, 200);
});

test('ترويسات الأمان موجودة ولا تُكشف هوية الخادم', async () => {
  const res = await raw('GET', '/');
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
  assert.strictEqual(res.headers.get('x-frame-options'), 'DENY');
  assert.strictEqual(res.headers.get('x-powered-by'), null);
  assert.strictEqual((await raw('GET', '/api/health')).headers.get('cache-control'), 'no-store');
});

/* ------------------------------ التحكم في الوصول ------------------------------ */

test('قائمة المستخدمين محصورة بالعلاقات، ولا تكشف أسماء المستخدمين لغير الإدارة', async () => {
  const sara = await login('sara');
  const list = await call(sara.token, 'GET', '/users');
  assert.deepStrictEqual(list.data.map((u) => u.id), ['u_sup2']);
  assert.ok(list.data.every((u) => u.username === undefined && u.track === undefined));
  assert.deepStrictEqual((await call((await login('library')).token, 'GET', '/users')).data, []);
  const nour = await call((await login('nour')).token, 'GET', '/users');
  assert.deepStrictEqual(nour.data.map((u) => u.id).sort(), ['u_std2', 'u_sup1']);
  const admin = await call((await login('admin')).token, 'GET', '/users');
  assert.ok(admin.data.length >= 7 && admin.data.every((u) => u.passwordHash === undefined));
});

test('المراسلة مقيدة بعلاقة إشراف أو فوج مشترك', async () => {
  const sara = await login('sara');
  const nour = await login('nour');
  assert.strictEqual((await call(sara.token, 'POST', '/messages', { to: 'u_sup1', text: 'x' })).status, 403);
  assert.strictEqual((await call(sara.token, 'POST', '/messages', { to: 'u_admin', text: 'x' })).status, 403);
  assert.strictEqual((await call(sara.token, 'POST', '/messages', { to: 'u_std1', text: 'x' })).status, 403);
  assert.strictEqual((await call(sara.token, 'POST', '/messages', { to: 'u_sup2', text: 'مشرفي' })).status, 201);
  assert.strictEqual((await call(nour.token, 'POST', '/messages', { to: 'u_std2', text: 'زميل الفوج' })).status, 201);
  assert.strictEqual((await call(nour.token, 'POST', '/messages', { to: 'u_std3', text: 'x' })).status, 403);
});

test('لا أحد يقرأ محادثة لا يكون طرفاً فيها', async () => {
  const bichi = await login('bichi');
  assert.deepStrictEqual((await call(bichi.token, 'GET', '/messages?with=u_std1')).data, []);
  const sara = await login('sara');
  assert.ok((await call(sara.token, 'GET', '/messages?with=u_sup1')).data.length === 0);
});

test('التسجيلات الصوتية: لطرفي المحادثة فقط، بنوع ثابت، وبدعم Range', async () => {
  const nour = await login('nour');
  const sent = await call(nour.token, 'POST', '/messages', { to: 'u_sup1', audio: audioBody(fakeWebm('0123456789abcdef0123')) });
  assert.strictEqual(sent.status, 201);
  const url = sent.data.audioUrl;
  for (const who of ['sara', 'bichi', 'admin', 'library', 'ahmed']) {
    const t = (await login(who)).token;
    assert.strictEqual((await raw('GET', url, { token: t })).status, 404, `${who} وصل إلى تسجيل ليس له`);
  }
  assert.strictEqual((await raw('GET', url)).status, 401);
  assert.strictEqual((await raw('GET', url, { token: (await login('boussanan')).token })).status, 200);
  const ranged = await fetch(`${base}${url}`, { headers: { Authorization: `Bearer ${nour.token}`, Range: 'bytes=0-3' } });
  assert.strictEqual(ranged.status, 206);
  assert.strictEqual(ranged.headers.get('content-type'), 'audio/webm');
  assert.strictEqual(ranged.headers.get('x-content-type-options'), 'nosniff');
});

test('التسجيلات الصوتية: رفض HTML ونوع مزيّف وحجم زائد وترميز معطوب', async () => {
  const { token } = await login('nour');
  const send = (audio) => call(token, 'POST', '/messages', { to: 'u_sup1', audio });
  const html = Buffer.from('<script>fetch("/api/auth/me")</script>');
  assert.strictEqual((await send(audioBody(html, 'text/html'))).status, 400);
  assert.strictEqual((await send(audioBody(html, 'audio/webm'))).status, 400, 'HTML بنوع صوتي معلن');
  assert.strictEqual((await send(audioBody(fakeWebm(), 'audio/mpeg'))).status, 400, 'النوع المعلن يخالف المحتوى');
  assert.strictEqual((await send({ data: '!!!ليس base64', mime: 'audio/webm' })).status, 400);
  assert.strictEqual((await send({ data: '', mime: 'audio/webm' })).status, 400);
  assert.strictEqual((await send('نص')).status, 400);
  const huge = Buffer.concat([fakeWebm(), Buffer.alloc(3 * 1024 * 1024)]);
  assert.strictEqual((await send(audioBody(huge))).status, 400);
  assert.strictEqual((await send(audioBody(fakeWebm('ok')))).status, 201);
  const leftovers = fs.readdirSync(path.join(dataDir, 'uploads')).filter((f) => !/\.(webm|ogg|mp3|m4a|wav)$/.test(f));
  assert.deepStrictEqual(leftovers, []);
});

test('مراجعة فصل طالب غير تابع، وتعديل فصل الغير، وتعديل فصل مودَع', async () => {
  const nour = await login('nour');
  const sara = await login('sara');
  const bichi = await login('bichi');
  assert.strictEqual((await call(bichi.token, 'POST', '/chapters/c1/review', { status: 'approved' })).status, 403);
  assert.strictEqual((await call(sara.token, 'PUT', '/chapters/c2', { content: 'اختراق' })).status, 404);
  assert.strictEqual((await call(sara.token, 'POST', '/chapters/c2/submit')).status, 404);
  const made = await call(nour.token, 'POST', '/chapters', { title: 'ف', content: 'نص' });
  await call(nour.token, 'POST', `/chapters/${made.data.id}/submit`);
  assert.strictEqual((await call(nour.token, 'PUT', `/chapters/${made.data.id}`, { content: 'بعد الإيداع' })).status, 400);
  const sup = await login('boussanan');
  assert.strictEqual((await call(sup.token, 'POST', `/chapters/${made.data.id}/review`, { status: 'corrections', feedback: '' })).status, 400);
});

test('مهام الأفواج: غير الأعضاء لا يرون، وغير المسؤول لا يعدّل، والقيم المنطقية صارمة', async () => {
  const nour = await login('nour');
  const sara = await login('sara');
  assert.strictEqual((await call(sara.token, 'PATCH', '/tasks/tk1', { done: true })).status, 404);
  assert.strictEqual((await call(sara.token, 'POST', '/groups/g1/tasks', { title: 'x', assigneeId: 'u_std1' })).status, 404);
  assert.strictEqual((await call(sara.token, 'POST', '/groups/g1/messages', { text: 'x' })).status, 404);
  assert.strictEqual((await call(nour.token, 'PATCH', '/tasks/tk2', { done: false })).status, 403, 'مهمة أحمد');
  assert.strictEqual((await call(nour.token, 'PATCH', '/tasks/tk1', { done: 'false' })).status, 400);
  assert.strictEqual((await call(nour.token, 'POST', '/groups/g1/tasks', { title: 'لأحمد', assigneeId: 'u_std2' })).status, 403);
});

test('اللقاءات: علاقات صالحة، تواريخ صالحة، تعارض، وتأكيد من الطرف الآخر فقط', async () => {
  const nour = await login('nour');
  const sup = await login('boussanan');
  const admin = await login('admin');
  const sara = await login('sara');
  const soon = (h) => new Date(Date.now() + h * 3600000).toISOString();

  assert.strictEqual((await call(sara.token, 'POST', '/meetings', { with: 'u_std1', title: 't', date: soon(30) })).status, 403);
  assert.strictEqual((await call(nour.token, 'POST', '/meetings', { with: 'u_sup2', title: 't', date: soon(30) })).status, 403);
  assert.strictEqual((await call(nour.token, 'POST', '/meetings', { with: 'u_sup1', title: 't', date: '2020-01-01T10:00:00Z' })).status, 400);
  assert.strictEqual((await call(nour.token, 'POST', '/meetings', { with: 'u_sup1', title: 't', date: 'ليس تاريخاً' })).status, 400);
  assert.strictEqual((await call(nour.token, 'POST', '/meetings', { with: 'u_sup1', title: 't', date: soon(30), mode: 'تخاطر' })).status, 400);

  const ok = await call(nour.token, 'POST', '/meetings', { with: 'u_sup1', title: 'لقاء', date: soon(100) });
  assert.strictEqual(ok.status, 201);
  const clash = await call((await login('ahmed')).token, 'POST', '/meetings', { with: 'u_sup1', title: 'تعارض', date: soon(100.2) });
  assert.strictEqual(clash.status, 409);

  assert.strictEqual((await call(nour.token, 'PATCH', `/meetings/${ok.data.id}`, { action: 'confirm' })).status, 400, 'المنشئ لا يؤكد');
  assert.strictEqual((await call(admin.token, 'PATCH', `/meetings/${ok.data.id}`, { action: 'confirm' })).status, 400, 'الإدارة لا تؤكد');
  assert.strictEqual((await call(sara.token, 'PATCH', `/meetings/${ok.data.id}`, { action: 'cancel' })).status, 404, 'غير طرف');
  assert.strictEqual((await call(sup.token, 'PATCH', `/meetings/${ok.data.id}`, { action: 'confirm' })).status, 200);
  assert.strictEqual((await call(sup.token, 'PATCH', `/meetings/${ok.data.id}`, { action: 'bogus' })).status, 400);
});

test('الوثائق: لا تكرار للطلبات، الرمز عشوائي وقابل للتحقق علناً، وتنزيل الغير ممنوع', async () => {
  const nour = await login('nour');
  const sara = await login('sara');
  const admin = await login('admin');
  const first = await call(nour.token, 'POST', '/documents/requests', { templateId: 't4' });
  assert.strictEqual(first.status, 201);
  assert.strictEqual((await call(nour.token, 'POST', '/documents/requests', { templateId: 't4' })).status, 409);
  assert.strictEqual((await call(nour.token, 'GET', `/documents/certified/${first.data.id}/download`)).status, 400, 'غير مصدقة');
  const v = await call(admin.token, 'POST', `/documents/requests/${first.data.id}/validate`);
  assert.ok(!v.data.certificationCode.includes(first.data.id.slice(0, 8).toUpperCase()), 'الرمز مشتق من المعرف');
  assert.strictEqual((await call(admin.token, 'POST', `/documents/requests/${first.data.id}/validate`)).status, 400);
  assert.strictEqual((await call(sara.token, 'GET', `/documents/certified/${first.data.id}/download`)).status, 404);

  const ok = await raw('GET', `/api/documents/verify/${v.data.certificationCode}`);
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.data.valid, true);
  assert.strictEqual(ok.data.studentName, 'ستي نور الهدى');
  assert.strictEqual((await raw('GET', '/api/documents/verify/BOUSSALA-0000000000')).status, 404);
  assert.strictEqual((await raw('GET', '/api/documents/verify/غير-صالح')).status, 404);
});

test('BMC: لا وصول لغير المكلَّف، 404 لا 500 لمعرف مجهول، وتعارض التعديل المتزامن', async () => {
  const nour = await login('nour');
  const ahmed = await login('ahmed');
  const sara = await login('sara');
  const bichi = await login('bichi');
  const admin = await login('admin');
  assert.strictEqual((await call(sara.token, 'GET', '/bmc/mine?studentId=u_std1')).status, 404);
  assert.strictEqual((await call(bichi.token, 'GET', '/bmc/mine?studentId=u_std1')).status, 404);
  assert.strictEqual((await call(admin.token, 'GET', '/bmc/mine?studentId=nope')).status, 404);
  assert.strictEqual((await call(bichi.token, 'GET', '/bmc/mine')).status, 400);

  const current = await call(nour.token, 'GET', '/bmc/mine');
  const mine = await call(nour.token, 'PUT', '/bmc/mine', { blocks: { costStructure: 'خوادم' }, expectedUpdatedAt: current.data.updatedAt });
  assert.strictEqual(mine.status, 200);
  const stale = await call(ahmed.token, 'PUT', '/bmc/mine', { blocks: { keyPartners: 'الجامعة' }, expectedUpdatedAt: current.data.updatedAt });
  assert.strictEqual(stale.status, 409);
  const fresh = await call(ahmed.token, 'PUT', '/bmc/mine', { blocks: { keyPartners: 'الجامعة' }, expectedUpdatedAt: mine.data.updatedAt });
  assert.strictEqual(fresh.status, 200);
  assert.strictEqual(fresh.data.blocks.costStructure, 'خوادم', 'تعديل الزميل ضاع');
  assert.strictEqual((await call(nour.token, 'PUT', '/bmc/mine', { blocks: { costStructure: 'x'.repeat(4001) } })).status, 400);
  assert.strictEqual((await call(nour.token, 'PUT', '/bmc/mine', { blocks: 'نص' })).status, 400);
});

/* ------------------------------ الإدارة والمكتبة ------------------------------ */

test('صلاحيات الإدارة: الطلاب والمشرفون والمكتبة ممنوعون من كل مسارات الإدارة', async () => {
  const targets = [
    ['POST', '/users', { username: 'x1x', password: 'Str0ng-Pass-1', name: 'n', role: 'student' }],
    ['PATCH', '/users/u_std1', { name: 'x' }],
    ['POST', '/users/u_std1/reset-password', { password: 'Str0ng-Pass-1' }],
    ['POST', '/admin/assign', { studentId: 'u_std1', supervisorId: 'u_sup2' }],
    ['POST', '/calendar/events', { title: 'x', date: new Date().toISOString() }],
    ['DELETE', '/calendar/events/e1'],
    ['POST', '/groups', { name: 'x', studentIds: ['u_std1', 'u_std3'], supervisorId: 'u_sup1' }],
    ['POST', '/documents/requests/d1/validate'],
  ];
  for (const who of ['nour', 'boussanan', 'library']) {
    const { token } = await login(who);
    for (const [method, p, body] of targets) {
      assert.strictEqual((await call(token, method, p, body)).status, 403, `${who} ${method} ${p}`);
    }
  }
});

test('تحقق إدارة المستخدمين: أدوار وكلمات مرور وأسماء غير صالحة، وتغيير دور من لديه بيانات', async () => {
  const { token } = await login('admin');
  const bad = (b) => call(token, 'POST', '/users', b);
  assert.strictEqual((await bad({ username: ' A b', password: 'Str0ng-Pass-1', name: 'n', role: 'student' })).status, 400);
  assert.strictEqual((await bad({ username: 'okname', password: 'Str0ng-Pass-1', name: 'n', role: 'wizard' })).status, 400);
  assert.strictEqual((await bad({ username: 'okname', password: '123456', name: 'n', role: 'student' })).status, 400);
  assert.strictEqual((await bad({ username: 'nour', password: 'Str0ng-Pass-1', name: 'n', role: 'student' })).status, 409);
  assert.strictEqual((await call(token, 'PATCH', '/users/u_std3', { role: 'superuser' })).status, 400);
  assert.strictEqual((await call(token, 'PATCH', '/users/u_std1', { role: 'library' })).status, 409);
  assert.strictEqual((await call(token, 'PATCH', '/users/u_admin', { role: 'student' })).status, 403);
  assert.strictEqual((await call(token, 'PATCH', '/users/inexistant', { name: 'x' })).status, 404);
});

test('إنشاء الأفواج: تحقق من الأعضاء والمشرف وعدم الازدواج', async () => {
  const { token } = await login('admin');
  assert.strictEqual((await call(token, 'POST', '/groups', { name: 'ف', studentIds: ['u_std3'], supervisorId: 'u_sup2' })).status, 400);
  assert.strictEqual((await call(token, 'POST', '/groups', { name: 'ف', studentIds: ['u_std3', 'u_sup1'], supervisorId: 'u_sup2' })).status, 400);
  assert.strictEqual((await call(token, 'POST', '/groups', { name: 'ف', studentIds: ['u_std3', 'u_std1'], supervisorId: 'u_sup2' })).status, 409);
  assert.strictEqual((await call(token, 'POST', '/groups', { name: 'ف', studentIds: ['u_std3', 'u_std3'], supervisorId: 'u_sup2' })).status, 400, 'تكرار العضو يُدمج فيصبح عضواً واحداً');
});

test('المكتبة: تحقق من المدخلات والصلاحيات والبحث العربي المرن', async () => {
  const lib = await login('library');
  const student = await login('nour');
  const add = (b) => call(lib.token, 'POST', '/references', b);
  assert.strictEqual((await add({ title: 't', authors: 'a', year: 'abc' })).status, 400);
  assert.strictEqual((await add({ title: 't', authors: 'a', year: 1700 })).status, 400);
  assert.strictEqual((await add({ title: 't', authors: 'a', year: 2020, type: 'تغريدة' })).status, 400);
  assert.strictEqual((await add({ title: '', authors: 'a', year: 2020 })).status, 400);
  assert.strictEqual((await call(student.token, 'DELETE', '/references/r1')).status, 403);
  assert.strictEqual((await call(lib.token, 'DELETE', '/references/inexistant')).status, 404);
  // «الإشراف» بألف مهموزة أو بدونها تعطي النتيجة نفسها.
  const a = await call(student.token, 'GET', `/references?q=${encodeURIComponent('الاشراف')}`);
  const b = await call(student.token, 'GET', `/references?q=${encodeURIComponent('الإشراف')}`);
  assert.ok(a.data.length > 0);
  assert.deepStrictEqual(a.data, b.data);
  const page = await raw('GET', '/api/references?limit=2&offset=1', { token: student.token });
  assert.strictEqual(page.data.length, 2);
  assert.ok(Number(page.headers.get('x-total-count')) >= 6);
  assert.strictEqual((await call(student.token, 'GET', '/references?limit=9999')).status, 400);
});

/* ------------------------------ المدخلات الضارة والحدود ------------------------------ */

test('JSON معطوب = 400، وجسم كبير = 413، والمسارات المجهولة = 404', async () => {
  const { token } = await login('nour');
  assert.strictEqual((await raw('POST', '/api/chapters', { token, rawBody: '{bad json' })).status, 400);
  assert.strictEqual((await raw('POST', '/api/chapters', { token, body: { title: 'ك', content: 'x'.repeat(300 * 1024) } })).status, 413);
  assert.strictEqual((await raw('POST', '/api/chapters', { token, rawBody: '[1,2]' })).status, 400);
  assert.strictEqual((await call(token, 'GET', '/no/such/route')).status, 404);
  assert.strictEqual((await raw('GET', '/data/db.json')).status, 404);
  assert.strictEqual((await raw('GET', '/js/missing.js')).status, 404);
  const spa = await raw('GET', '/messages');
  assert.strictEqual(spa.status, 200);
  assert.match(spa.text, /<div id="app">/);
});

test('مدخلات ضارة: حقن/XSS كنص خام لا يُنفَّذ ولا يكسر الخادم', async () => {
  const { token } = await login('nour');
  const payload = '<img src=x onerror=alert(1)>\' OR 1=1 --';
  const made = await call(token, 'POST', '/chapters', { title: payload, content: '{"$ne":null}' });
  assert.strictEqual(made.status, 201);
  assert.strictEqual(made.data.title, payload, 'يُخزَّن كما هو ويُعرض نصاً في الواجهة');
  assert.strictEqual((await call(token, 'POST', '/messages', { to: { $ne: null }, text: 'x' })).status, 400);
  assert.strictEqual((await call(token, 'POST', '/messages', { to: 'u_sup1', text: ['a'] })).status, 400);
  assert.strictEqual((await call(token, 'POST', '/chapters', { title: 'a\u0000b' })).status, 400);
  assert.strictEqual((await call(token, 'GET', '/messages?with[]=a')).status, 400);
  const res = await raw('GET', '/api/references?q=%5C%5C(%5B');
  assert.ok(res.status === 200 || res.status === 401);
});

test('سجل التدقيق يحتوي الأحداث الأمنية ولا يحتوي أسراراً', async () => {
  await login('nour', 'wrong-password-xyz');
  const log = fs.readFileSync(path.join(dataDir, 'audit.log'), 'utf8');
  assert.match(log, /"event":"login_failed"/);
  assert.match(log, /"event":"login"/);
  assert.ok(!log.includes('wrong-password-xyz'));
  assert.ok(!log.includes(TEST_PASSWORD));
  assert.ok(!/scrypt\$/.test(log));
});
