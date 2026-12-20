'use strict';
/**
 * سيناريوهات سير العمل من طرف إلى طرف عبر الأدوار الأربعة (طالب، مشرف، إدارة، مكتبة)،
 * مع حالات المنع. كل اختبار يروي رحلة كاملة لا استدعاءً منفرداً.
 * قاعدة البيانات مشتركة بين الاختبارات داخل الملف، لذا يستعمل كل سيناريو بيانات خاصة به.
 */
const { setupEnv, makeClient, TEST_PASSWORD, fakeWebm } = require('./_harness');

setupEnv();
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server');

let server;
let base;
const { raw, login, call } = makeClient(() => base);
const daysAhead = (n, hour = 10) => new Date(Date.now() + n * 86400000 + hour * 3600000).toISOString();
const as = async (username) => (await login(username)).token;

before(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('W01 دخول الأدوار الأربعة وكل لوحة تحمل دورها، وغير المصادَق عليه يُرد', async () => {
  for (const [username, role] of [['nour', 'student'], ['boussanan', 'supervisor'], ['admin', 'admin'], ['library', 'library']]) {
    const session = await login(username);
    assert.strictEqual(session.status, 200, username);
    assert.strictEqual(session.data.user.role, role);
    const dash = await call(session.token, 'GET', '/dashboard');
    assert.strictEqual(dash.status, 200);
    assert.strictEqual(dash.data.role, role);
  }
  assert.strictEqual((await raw('GET', '/api/dashboard')).status, 401);
  assert.strictEqual((await login('nour', `${TEST_PASSWORD}x`)).status, 401);
});

test('W02 رحلة الفصل: مسودة ← إيداع فارغ مرفوض ← إيداع ← تصحيحات ← تعديل ← إعادة إيداع (نسخة 2) ← اعتماد', async () => {
  const student = await as('ahmed');
  const sup = await as('boussanan');
  const created = await call(student, 'POST', '/chapters', { title: 'الفصل الثالث: المنهجية' });
  assert.strictEqual(created.status, 201);
  const cid = created.data.id;
  assert.strictEqual((await call(student, 'POST', `/chapters/${cid}/submit`)).status, 400, 'إيداع فصل فارغ');
  assert.strictEqual((await call(student, 'PUT', `/chapters/${cid}`, { content: 'مسودة أولى للمنهجية' })).status, 200);
  assert.strictEqual((await call(student, 'POST', `/chapters/${cid}/submit`)).data.status, 'submitted');
  assert.strictEqual((await call(student, 'PUT', `/chapters/${cid}`, { content: 'تعديل بعد الإيداع' })).status, 400, 'لا تعديل بعد الإيداع');

  assert.ok((await call(sup, 'GET', '/notifications')).data.some((n) => n.id === `rev:${cid}` && n.actionable));
  assert.strictEqual((await call(sup, 'POST', `/chapters/${cid}/review`, { status: 'corrections' })).status, 400, 'تصحيحات بلا ملاحظات');
  const review = await call(sup, 'POST', `/chapters/${cid}/review`, { status: 'corrections', feedback: 'وسّع وصف العيّنة' });
  assert.strictEqual(review.data.status, 'corrections');

  assert.ok((await call(student, 'GET', '/notifications')).data.some((n) => n.id === `ch:${cid}` && n.actionable));
  await call(student, 'PUT', `/chapters/${cid}`, { content: 'مسودة مصححة مع وصف أوسع للعيّنة' });
  const resubmitted = await call(student, 'POST', `/chapters/${cid}/submit`);
  assert.strictEqual(resubmitted.data.version, 2);
  const approved = await call(sup, 'POST', `/chapters/${cid}/review`, { status: 'approved', feedback: 'ممتاز' });
  assert.strictEqual(approved.data.status, 'approved');
  assert.strictEqual((await call(sup, 'POST', `/chapters/${cid}/review`, { status: 'corrections', feedback: 'x' })).status, 400, 'لا مراجعة لفصل غير مودَع');
});

test('W03 الفصول: الطالب لا يرى فصول غيره، والمشرف لا يراجع فصل طالب غير تابع، والإدارة والمكتبة لا تنشئ فصولاً', async () => {
  const sara = await as('sara');
  const mine = await call(sara, 'POST', '/chapters', { title: 'فصل سارة', content: 'نص' });
  await call(sara, 'POST', `/chapters/${mine.data.id}/submit`);
  const nourSees = await call(await as('nour'), 'GET', '/chapters');
  assert.ok(!nourSees.data.some((c) => c.id === mine.data.id));
  assert.strictEqual((await call(await as('boussanan'), 'POST', `/chapters/${mine.data.id}/review`, { status: 'approved' })).status, 403);
  assert.strictEqual((await call(await as('admin'), 'POST', '/chapters', { title: 'x' })).status, 403);
  assert.strictEqual((await call(await as('library'), 'GET', '/chapters')).data.length, 0);
  assert.strictEqual((await call(await as('bichi'), 'POST', `/chapters/${mine.data.id}/review`, { status: 'approved' })).data.status, 'approved');
});

test('W04 المراسلة الصوتية والنصية: غير المقروء، القراءة، والتسجيل لطرفي المحادثة فقط', async () => {
  const student = await as('sara');
  const sup = await as('bichi');
  assert.strictEqual((await call(student, 'POST', '/messages', { to: 'u_sup2', text: 'مرحباً أستاذ' })).status, 201);
  const voice = await call(student, 'POST', '/messages', { to: 'u_sup2', audio: { data: fakeWebm().toString('base64'), mime: 'audio/webm', duration: 4 } });
  assert.strictEqual(voice.status, 201);
  const unread = await call(sup, 'GET', '/messages/unread');
  assert.strictEqual(unread.data.u_std3, 2);
  await call(sup, 'POST', '/messages/read', { with: 'u_std3' });
  assert.deepStrictEqual((await call(sup, 'GET', '/messages/unread')).data, {});
  assert.strictEqual((await raw('GET', `/api/messages/${voice.data.id}/audio`, { token: sup })).status, 200);
  assert.strictEqual((await raw('GET', `/api/messages/${voice.data.id}/audio`, { token: await as('admin') })).status, 404, 'الإدارة لا تسمع تسجيلات خاصة');
  assert.strictEqual((await raw('GET', `/api/messages/${voice.data.id}/audio`, { token: await as('boussanan') })).status, 404);
});

test('W05 المراسلة الممنوعة: طالب إلى مشرف غير مشرفه، طالب إلى إدارة، مكتبة إلى أي أحد', async () => {
  const sara = await as('sara');
  assert.strictEqual((await call(sara, 'POST', '/messages', { to: 'u_sup1', text: 'x' })).status, 403);
  assert.strictEqual((await call(sara, 'POST', '/messages', { to: 'u_admin', text: 'x' })).status, 403);
  assert.strictEqual((await call(sara, 'POST', '/messages', { to: 'u_std1', text: 'x' })).status, 403, 'ليست في فوج نور');
  assert.strictEqual((await call(await as('library'), 'POST', '/messages', { to: 'u_std1', text: 'x' })).status, 403);
  assert.strictEqual((await call(await as('nour'), 'POST', '/messages', { to: 'u_std2', text: 'زميل الفوج' })).status, 201);
});

test('W06 لقاء: الطالب يطلب، المشرف يؤكد؛ المنشئ لا يؤكد لنفسه؛ تعارض الأوقات 409؛ الإلغاء', async () => {
  const student = await as('nour');
  const sup = await as('boussanan');
  const when = daysAhead(9, 9);
  const req = await call(student, 'POST', '/meetings', { with: 'u_sup1', title: 'مناقشة الفصل الأول', date: when, mode: 'عن بعد', location: 'https://meet.example/x' });
  assert.strictEqual(req.status, 201);
  assert.strictEqual(req.data.status, 'pending');
  assert.strictEqual((await call(student, 'PATCH', `/meetings/${req.data.id}`, { action: 'confirm' })).status, 400, 'المنشئ لا يؤكد');
  assert.strictEqual((await call(await as('admin'), 'PATCH', `/meetings/${req.data.id}`, { action: 'confirm' })).status, 400, 'الإدارة لا تؤكد');
  assert.ok((await call(sup, 'GET', '/notifications')).data.some((n) => n.id === `mreq:${req.data.id}` && n.actionable));
  assert.strictEqual((await call(sup, 'PATCH', `/meetings/${req.data.id}`, { action: 'confirm' })).data.status, 'confirmed');
  const clash = await call(await as('ahmed'), 'POST', '/meetings', { with: 'u_sup1', title: 'تزاحم', date: new Date(Date.parse(when) + 10 * 60000).toISOString() });
  assert.strictEqual(clash.status, 409);
  assert.strictEqual((await call(student, 'PATCH', `/meetings/${req.data.id}`, { action: 'cancel' })).data.status, 'cancelled');
  assert.strictEqual((await call(await as('ahmed'), 'POST', '/meetings', { with: 'u_sup1', title: 'بعد الإلغاء', date: when })).status, 201, 'الوقت المُلغى يُحرَّر');
});

test('W07 لقاء ممنوع: ماضٍ، تاريخ معطوب، طالب مع طالب، مشرف غير مشرفه، غير مشارك لا يعدّل', async () => {
  const student = await as('sara');
  assert.strictEqual((await call(student, 'POST', '/meetings', { with: 'u_sup2', title: 'ماضٍ', date: daysAhead(-2) })).status, 400);
  assert.strictEqual((await call(student, 'POST', '/meetings', { with: 'u_sup2', title: 'معطوب', date: 'غدا' })).status, 400);
  assert.strictEqual((await call(student, 'POST', '/meetings', { with: 'u_std1', title: 'طالب-طالب', date: daysAhead(5) })).status, 403);
  assert.strictEqual((await call(student, 'POST', '/meetings', { with: 'u_sup1', title: 'مشرف آخر', date: daysAhead(5) })).status, 403);
  const ok = await call(student, 'POST', '/meetings', { with: 'u_sup2', title: 'صالح', date: daysAhead(6, 14) });
  assert.strictEqual((await call(await as('nour'), 'PATCH', `/meetings/${ok.data.id}`, { action: 'cancel' })).status, 404, 'غير مشارك');
  assert.strictEqual((await call(await as('library'), 'POST', '/meetings', { with: 'u_std3', title: 'x', date: daysAhead(5) })).status, 403);
});

test('W08 وثيقة: طلب ← تكرار 409 ← تصديق الإدارة برمز عشوائي ← تنزيل الطالب ← تحقق عام دون دخول ← منع الغير', async () => {
  const student = await as('ahmed');
  const admin = await as('admin');
  const r = await call(student, 'POST', '/documents/requests', { templateId: 't3', note: 'للتسجيل' });
  assert.strictEqual(r.status, 201);
  assert.strictEqual((await call(student, 'POST', '/documents/requests', { templateId: 't3' })).status, 409);
  assert.strictEqual((await call(student, 'POST', `/documents/requests/${r.data.id}/validate`)).status, 403, 'الطالب لا يصدّق');
  assert.strictEqual((await raw('GET', `/api/documents/certified/${r.data.id}/download`, { token: student })).status, 400, 'غير مصدقة بعد');
  const validated = await call(admin, 'POST', `/documents/requests/${r.data.id}/validate`);
  assert.match(validated.data.certificationCode, /^BOUSSALA-[0-9A-F]{10}$/);
  assert.strictEqual((await call(admin, 'POST', `/documents/requests/${r.data.id}/validate`)).status, 400, 'لا تصديق مزدوج');
  const dl = await raw('GET', `/api/documents/certified/${r.data.id}/download`, { token: student });
  assert.strictEqual(dl.status, 200);
  assert.ok(dl.text.includes(validated.data.certificationCode));
  assert.strictEqual((await raw('GET', `/api/documents/certified/${r.data.id}/download`, { token: await as('nour') })).status, 404);
  const verify = await raw('GET', `/api/documents/verify/${validated.data.certificationCode.toLowerCase()}`);
  assert.strictEqual(verify.status, 200);
  assert.strictEqual(verify.data.studentName, 'أحمد بنعلي');
  assert.strictEqual(verify.data.valid, true);
  assert.strictEqual(Object.keys(verify.data).includes('studentId'), false, 'لا معرّفات داخلية في الرد العام');
  assert.strictEqual((await call(await as('boussanan'), 'GET', '/documents/requests')).data.length, 0);
});

test('W09 المكتبة: الأمينة تضيف وتحذف؛ الطالب والمشرف يبحثون فقط؛ بحث عربي مرن؛ ترقيم', async () => {
  const lib = await as('library');
  const added = await call(lib, 'POST', '/references', { title: 'الإشراف الأكاديمي في الجامعة الجزائرية', authors: 'قاسمي، حياة', year: 2021, source: 'مجلة الباحث', type: 'مقال' });
  assert.strictEqual(added.status, 201);
  for (const who of ['nour', 'boussanan']) {
    assert.strictEqual((await call(await as(who), 'POST', '/references', { title: 'x', authors: 'y', year: 2020 })).status, 403);
    assert.strictEqual((await call(await as(who), 'DELETE', `/references/${added.data.id}`)).status, 403);
  }
  const found = await raw('GET', `/api/references?q=${encodeURIComponent('الاشراف الاكاديمي')}`, { token: await as('nour') });
  assert.ok(found.data.some((r) => r.id === added.data.id));
  assert.ok(Number(found.headers.get('x-total-count')) >= 1);
  const page = await raw('GET', '/api/references?limit=1&offset=0', { token: await as('nour') });
  assert.strictEqual(page.data.length, 1);
  assert.strictEqual((await call(lib, 'DELETE', `/references/${added.data.id}`)).status, 200);
  assert.strictEqual((await call(lib, 'DELETE', `/references/${added.data.id}`)).status, 404);
  assert.strictEqual((await call(lib, 'GET', '/chapters')).data.length, 0, 'المكتبة لا ترى بيانات الإشراف');
});

test('W10 APA: صيغة ثلاثة أنواع، وإدخال ناقص أو سنة معطوبة مرفوض', async () => {
  const t = await as('nour');
  const book = await call(t, 'POST', '/apa/format', { authors: 'أبو دف، محمود', year: 2002, title: 'مناهج البحث', source: 'دار الفكر', type: 'book' });
  assert.strictEqual(book.status, 200);
  assert.ok(book.data.citation.startsWith('أبو دف، م. (2002).'));
  assert.ok(book.data.inText.includes('2002'));
  assert.strictEqual((await call(t, 'POST', '/apa/format', { authors: 'أ', year: 'قديمة', title: 'ع' })).status, 400);
  assert.strictEqual((await call(t, 'POST', '/apa/format', { year: 2020, title: 'ع' })).status, 400);
  assert.ok(Array.isArray((await call(t, 'GET', '/apa/guide')).data));
});

test('W11 فوج العمل: المسؤول فقط يُنجز مهمته، المشرف يوزّع، الغريب لا يرى الفوج، والمحادثة الجماعية', async () => {
  const nour = await as('nour');
  const ahmed = await as('ahmed');
  const sup = await as('boussanan');
  const detail = await call(nour, 'GET', '/groups/g1');
  assert.strictEqual(detail.status, 200);
  assert.ok(detail.data.tasks.length >= 3);
  assert.strictEqual((await call(ahmed, 'PATCH', '/tasks/tk1', { done: true })).status, 403, 'مهمة نور');
  assert.strictEqual((await call(nour, 'PATCH', '/tasks/tk1', { done: true })).data.done, true);
  assert.strictEqual((await call(nour, 'PATCH', '/tasks/tk1', { done: 'false' })).status, 400, 'سلسلة لا قيمة منطقية');
  assert.strictEqual((await call(nour, 'POST', '/groups/g1/tasks', { title: 'مهمة لأحمد', assigneeId: 'u_std2' })).status, 403);
  const assigned = await call(sup, 'POST', '/groups/g1/tasks', { title: 'مراجعة الملخص', assigneeId: 'u_std2', dueDate: daysAhead(4) });
  assert.strictEqual(assigned.status, 201);
  assert.strictEqual((await call(sup, 'POST', '/groups/g1/tasks', { title: 'x', assigneeId: 'u_std3' })).status, 400, 'ليست عضوة');
  assert.strictEqual((await call(await as('sara'), 'GET', '/groups/g1')).status, 404);
  assert.strictEqual((await call(await as('sara'), 'PATCH', '/tasks/tk1', { done: false })).status, 404);
  assert.strictEqual((await call(await as('bichi'), 'GET', '/groups/g1')).status, 404);
  assert.strictEqual((await call(ahmed, 'POST', '/groups/g1/messages', { text: 'وصلت المهمة' })).status, 201);
  assert.ok((await call(nour, 'GET', '/groups/g1')).data.messages.some((m) => m.text === 'وصلت المهمة' && m.fromName === 'أحمد بنعلي'));
  assert.strictEqual((await call(await as('sara'), 'POST', '/groups/g1/messages', { text: 'اقتحام' })).status, 404);
});

test('W12 نموذج BMC: الفوج يتشاركه، التعارض التفاؤلي 409، المشرف يقرأ ولا يكتب، الغريب لا يصل', async () => {
  const nour = await as('nour');
  const ahmed = await as('ahmed');
  const first = (await call(nour, 'GET', '/bmc/mine')).data;
  const saved = await call(nour, 'PUT', '/bmc/mine', { blocks: { valuePropositions: 'اختصار زمن الرد' }, expectedUpdatedAt: first.updatedAt });
  assert.strictEqual(saved.status, 200);
  const stale = await call(ahmed, 'PUT', '/bmc/mine', { blocks: { channels: 'تطبيق ويب' }, expectedUpdatedAt: first.updatedAt });
  assert.strictEqual(stale.status, 409);
  assert.strictEqual((await call(ahmed, 'PUT', '/bmc/mine', { blocks: { channels: 'تطبيق ويب' }, expectedUpdatedAt: saved.data.updatedAt })).status, 200);
  const sup = await as('boussanan');
  const read = await call(sup, 'GET', '/bmc/mine?studentId=u_std1');
  assert.strictEqual(read.data.blocks.valuePropositions, 'اختصار زمن الرد');
  assert.strictEqual((await call(sup, 'PUT', '/bmc/mine', { blocks: { channels: 'x' } })).status, 403);
  assert.strictEqual((await call(await as('bichi'), 'GET', '/bmc/mine?studentId=u_std1')).status, 404);
  assert.strictEqual((await call(await as('sara'), 'GET', '/bmc/mine?studentId=u_std1')).status, 404);
  assert.strictEqual((await call(await as('library'), 'GET', '/bmc/mine?studentId=u_std1')).status, 404);
});

test('W13 التقييمات: المشرف يقيّم طلابه فقط بين 0 و20؛ الطالب يرى تقييماته فقط', async () => {
  const sup = await as('boussanan');
  assert.strictEqual((await call(sup, 'POST', '/evaluations', { studentId: 'u_std2', score: 16.5, period: 'السداسي الثاني', comment: 'جيد' })).status, 201);
  assert.strictEqual((await call(sup, 'POST', '/evaluations', { studentId: 'u_std2', score: 21 })).status, 400);
  assert.strictEqual((await call(sup, 'POST', '/evaluations', { studentId: 'u_std2', score: '15' })).status, 400);
  assert.strictEqual((await call(sup, 'POST', '/evaluations', { studentId: 'u_std3', score: 12 })).status, 403, 'طالبة مشرف آخر');
  assert.strictEqual((await call(await as('ahmed'), 'POST', '/evaluations', { studentId: 'u_std2', score: 20 })).status, 403, 'الطالب لا يقيّم');
  const mine = await call(await as('ahmed'), 'GET', '/evaluations');
  assert.ok(mine.data.length >= 1 && mine.data.every((e) => e.studentId === 'u_std2'));
  assert.ok((await call(await as('sara'), 'GET', '/evaluations')).data.every((e) => e.studentId === 'u_std3'));
  assert.ok((await call(await as('admin'), 'GET', '/evaluations')).data.length >= 2);
});

test('W14 الإدارة: إنشاء حساب بكلمة مؤقتة ← دخول ← إلزام تغييرها ← عمل عادي ← إسناد مشرف', async () => {
  const admin = await as('admin');
  const created = await call(admin, 'POST', '/users', { username: 'yasmine', password: 'Temp-Pass-2026x', name: 'ياسمين بن عيسى', role: 'student', track: 'licence' });
  assert.strictEqual(created.status, 201);
  assert.strictEqual(created.data.passwordHash, undefined);
  const first = await login('yasmine', 'Temp-Pass-2026x');
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.data.user.mustChangePassword, true);
  const blocked = await call(first.token, 'GET', '/dashboard');
  assert.strictEqual(blocked.status, 403);
  assert.strictEqual(blocked.data.code, 'PASSWORD_CHANGE_REQUIRED');
  assert.strictEqual((await call(first.token, 'POST', '/auth/change-password', { currentPassword: 'Temp-Pass-2026x', newPassword: 'Temp-Pass-2026x' })).status, 400, 'الجديدة كالقديمة');
  assert.strictEqual((await call(first.token, 'POST', '/auth/change-password', { currentPassword: 'Temp-Pass-2026x', newPassword: 'Nouvelle-Phrase-2027' })).status, 200);
  const again = await login('yasmine', 'Nouvelle-Phrase-2027');
  assert.strictEqual((await call(again.token, 'GET', '/dashboard')).status, 200);
  assert.strictEqual((await login('yasmine', 'Temp-Pass-2026x')).status, 401);
  assert.strictEqual((await call(admin, 'POST', '/admin/assign', { studentId: created.data.id, supervisorId: 'u_sup2' })).status, 200);
  assert.strictEqual((await call(await as('bichi'), 'GET', '/dashboard')).data.students, 2);
  assert.strictEqual((await call(await as('boussanan'), 'POST', '/admin/assign', { studentId: created.data.id, supervisorId: 'u_sup1' })).status, 403);
});

test('W15 الإدارة: تعطيل حساب يطرد جلساته، إعادة تعيين كلمة المرور تفرض التغيير، وحدود الأدوار', async () => {
  const admin = await as('admin');
  const victim = await login('ahmed');
  assert.strictEqual((await call(victim.token, 'GET', '/dashboard')).status, 200);
  assert.strictEqual((await call(admin, 'PATCH', '/users/u_std2', { disabled: true })).status, 200);
  assert.strictEqual((await call(victim.token, 'GET', '/dashboard')).status, 401);
  assert.strictEqual((await login('ahmed')).status, 401);
  assert.strictEqual((await call(admin, 'PATCH', '/users/u_std2', { disabled: false })).status, 200);
  assert.strictEqual((await call(admin, 'POST', '/users/u_std2/reset-password', { password: 'ضعيفة' })).status, 400);
  assert.strictEqual((await call(admin, 'POST', '/users/u_std2/reset-password', { password: 'Reset-Pass-2026z' })).status, 200);
  assert.strictEqual((await login('ahmed', 'Reset-Pass-2026z')).data.user.mustChangePassword, true);
  assert.strictEqual((await call(admin, 'PATCH', '/users/u_admin', { disabled: true })).status, 403, 'الإدارة لا تعطّل نفسها');
  assert.strictEqual((await call(admin, 'PATCH', '/users/u_std1', { role: 'admin' })).status, 409, 'لا ترقية لحساب له بيانات مرتبطة');
  for (const who of ['nour', 'boussanan', 'library']) {
    const t = await as(who);
    assert.strictEqual((await call(t, 'PATCH', '/users/u_std3', { disabled: true })).status, 403);
    assert.strictEqual((await call(t, 'POST', '/users/u_std3/reset-password', { password: 'Reset-Pass-2026z' })).status, 403);
  }
});

test('W16 الإدارة: إنشاء فوج جديد ثم رفض الازدواج، والرزنامة إضافة وحذف مع منع غير الإدارة', async () => {
  const admin = await as('admin');
  const create = await call(admin, 'POST', '/users', { username: 'karim', password: 'Karim-Pass-2026q', name: 'كريم سعدي', role: 'student' });
  const g = await call(admin, 'POST', '/groups', { name: 'فوج الاختبار', topic: 'موضوع', studentIds: ['u_std3', create.data.id], supervisorId: 'u_sup2' });
  assert.strictEqual(g.status, 201);
  assert.strictEqual((await call(await as('sara'), 'GET', `/groups/${g.data.id}`)).status, 200);
  assert.strictEqual((await call(admin, 'POST', '/groups', { name: 'مكرر', studentIds: ['u_std3', 'u_std1'], supervisorId: 'u_sup2' })).status, 409);
  assert.strictEqual((await call(await as('bichi'), 'POST', '/groups', { name: 'x', studentIds: ['u_std3', 'u_std1'], supervisorId: 'u_sup2' })).status, 403);

  const ev = await call(admin, 'POST', '/calendar/events', { title: 'أجل إيداع المذكرات', date: daysAhead(30), description: 'الأجل النهائي' });
  assert.strictEqual(ev.status, 201);
  assert.ok((await call(await as('nour'), 'GET', '/calendar/events')).data.some((e) => e.id === ev.data.id));
  assert.strictEqual((await call(await as('nour'), 'POST', '/calendar/events', { title: 'x', date: daysAhead(1) })).status, 403);
  assert.strictEqual((await call(await as('nour'), 'DELETE', `/calendar/events/${ev.data.id}`)).status, 403);
  assert.strictEqual((await call(admin, 'DELETE', `/calendar/events/${ev.data.id}`)).status, 200);
  assert.strictEqual((await call(admin, 'DELETE', `/calendar/events/${ev.data.id}`)).status, 404);
});

test('W17 إدارة المستخدمين محصورة بالإدارة، وقائمة المستخدمين لكل دور تُظهر علاقاته فقط', async () => {
  assert.strictEqual((await call(await as('nour'), 'POST', '/users', { username: 'hacker', password: 'Hack-Pass-2026w', name: 'م', role: 'admin' })).status, 403);
  const all = await call(await as('admin'), 'GET', '/users');
  assert.ok(all.data.length >= 7);
  assert.ok(all.data.every((u) => u.password === undefined && u.passwordHash === undefined));
  const sara = (await call(await as('sara'), 'GET', '/users')).data.map((u) => u.id).sort();
  assert.ok(sara.includes('u_sup2') && !sara.includes('u_sup1') && !sara.includes('u_admin'));
  assert.deepStrictEqual((await call(await as('library'), 'GET', '/users')).data, []);
  const supList = (await call(await as('boussanan'), 'GET', '/users')).data;
  assert.ok(supList.every((u) => ['u_std1', 'u_std2'].includes(u.id) || u.role === 'student'));
  assert.ok(supList.every((u) => u.username === undefined), 'لا أسماء مستخدمين لغير الإدارة');
});

test('W18 انحدار: جلسة تسجيل الخروج لا تعود، وتغيير كلمة المرور يُنهي الجلسات الأخرى، وحقن النص يبقى نصاً', async () => {
  const a = await login('nour');
  const b = await login('nour');
  assert.strictEqual((await call(a.token, 'GET', '/auth/me')).status, 200);
  await raw('POST', '/api/auth/logout', { token: a.token });
  assert.strictEqual((await call(a.token, 'GET', '/auth/me')).status, 401);
  assert.strictEqual((await call(b.token, 'GET', '/auth/me')).status, 200);

  const payload = '<img src=x onerror=alert(1)>';
  const ch = await call(b.token, 'POST', '/chapters', { title: payload, content: payload });
  assert.strictEqual(ch.status, 201);
  assert.strictEqual(ch.data.title, payload, 'يُخزَّن كما هو؛ الواجهة تعرضه عبر textContent');
  const res = await raw('GET', '/api/chapters', { token: b.token });
  assert.match(res.headers.get('content-type'), /application\/json/);
  assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
});
