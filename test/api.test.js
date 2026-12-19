const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.BOUSSALA_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'boussala-test-'));
const { createApp } = require('../server');

let server;
let base;

before(async () => {
  const app = createApp();
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

async function login(username, password = '123456') {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = await res.json();
  return { status: res.status, data, token: data.token };
}

async function call(token, method, pathName, body) {
  const res = await fetch(`${base}/api${pathName}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

test('health endpoint', async () => {
  const res = await fetch(`${base}/api/health`);
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.ok, true);
});

test('login rejects wrong password and accepts demo account', async () => {
  const bad = await login('nour', 'wrong');
  assert.strictEqual(bad.status, 401);
  const good = await login('nour');
  assert.strictEqual(good.status, 200);
  assert.strictEqual(good.data.user.role, 'student');
  assert.strictEqual(good.data.user.password, undefined);
});

test('auth me and protected routes require token', async () => {
  const noToken = await fetch(`${base}/api/dashboard`);
  assert.strictEqual(noToken.status, 401);
  const { token } = await login('nour');
  const me = await call(token, 'GET', '/auth/me');
  assert.strictEqual(me.data.user.username, 'nour');
});

test('student dashboard returns chapter statistics', async () => {
  const { token } = await login('nour');
  const { status, data } = await call(token, 'GET', '/dashboard');
  assert.strictEqual(status, 200);
  assert.strictEqual(data.role, 'student');
  assert.strictEqual(data.chapters.total, 2);
  assert.strictEqual(data.chapters.approved, 1);
  assert.strictEqual(data.chapters.corrections, 1);
});

test('messages workflow between student and supervisor', async () => {
  const student = await login('nour');
  const supervisor = await login('boussanan');
  const sent = await call(student.token, 'POST', '/messages', { to: 'u_sup1', text: 'أستاذ، سلمت الفصل للمراجعة' });
  assert.strictEqual(sent.status, 201);
  const conversation = await call(supervisor.token, 'GET', '/messages?with=u_std1');
  assert.ok(conversation.data.some((m) => m.text === 'أستاذ، سلمت الفصل للمراجعة'));
  const unreadBefore = (await call(supervisor.token, 'GET', '/dashboard')).data.unreadMessages;
  await call(supervisor.token, 'POST', '/messages/read', { with: 'u_std1' });
  const unreadAfter = (await call(supervisor.token, 'GET', '/dashboard')).data.unreadMessages;
  assert.ok(unreadAfter < unreadBefore);
});

test('voice note message is stored and playable', async () => {
  const student = await login('nour');
  const bytes = Buffer.from('fake-audio-content');
  const sent = await call(student.token, 'POST', '/messages', {
    to: 'u_sup1',
    audio: { data: bytes.toString('base64'), mime: 'audio/webm' },
  });
  assert.strictEqual(sent.status, 201);
  assert.ok(sent.data.audioUrl);
  const res = await fetch(`${base}${sent.data.audioUrl}?token=${student.token}`);
  assert.strictEqual(res.status, 200);
  const received = Buffer.from(await res.arrayBuffer());
  assert.ok(received.equals(bytes));
});

test('meeting request, confirmation and cancellation', async () => {
  const student = await login('nour');
  const supervisor = await login('boussanan');
  const created = await call(student.token, 'POST', '/meetings', {
    with: 'u_sup1', title: 'لقاء اختبار', date: new Date(Date.now() + 86400000).toISOString(), mode: 'حضوري',
  });
  assert.strictEqual(created.status, 201);
  assert.strictEqual(created.data.status, 'pending');
  const confirm = await call(supervisor.token, 'PATCH', `/meetings/${created.data.id}`, { action: 'confirm' });
  assert.strictEqual(confirm.data.status, 'confirmed');
  const cancel = await call(student.token, 'PATCH', `/meetings/${created.data.id}`, { action: 'cancel' });
  assert.strictEqual(cancel.data.status, 'cancelled');
});

test('chapter workflow: draft, submit, corrections, resubmit, approve', async () => {
  const student = await login('nour');
  const supervisor = await login('boussanan');
  const otherSupervisor = await login('bichi');

  const created = await call(student.token, 'POST', '/chapters', { title: 'فصل اختبار', content: 'محتوى' });
  assert.strictEqual(created.status, 201);
  assert.strictEqual(created.data.status, 'draft');
  const id = created.data.id;

  const forbidden = await call(otherSupervisor.token, 'POST', `/chapters/${id}/review`, { status: 'approved', feedback: '' });
  assert.strictEqual(forbidden.status, 403);

  await call(student.token, 'POST', `/chapters/${id}/submit`);
  const corrections = await call(supervisor.token, 'POST', `/chapters/${id}/review`, { status: 'corrections', feedback: 'صحح التوثيق' });
  assert.strictEqual(corrections.data.status, 'corrections');

  const resubmit = await call(student.token, 'POST', `/chapters/${id}/submit`);
  assert.strictEqual(resubmit.data.status, 'submitted');
  assert.strictEqual(resubmit.data.version, 2);

  const approved = await call(supervisor.token, 'POST', `/chapters/${id}/review`, { status: 'approved', feedback: 'ممتاز' });
  assert.strictEqual(approved.data.status, 'approved');
});

test('documents: request, admin validation, certified download', async () => {
  const student = await login('nour');
  const admin = await login('admin');

  const forbidden = await call(student.token, 'POST', '/documents/requests/d1/validate');
  assert.strictEqual(forbidden.status, 403);

  const requested = await call(student.token, 'POST', '/documents/requests', { templateId: 't2', note: 'أرجو الشهادة' });
  assert.strictEqual(requested.status, 201);
  assert.strictEqual(requested.data.status, 'pending');

  const validated = await call(admin.token, 'POST', `/documents/requests/${requested.data.id}/validate`);
  assert.strictEqual(validated.data.status, 'validated');
  assert.ok(validated.data.certificationCode.startsWith('BOUSSALA-'));

  const download = await fetch(`${base}/api/documents/certified/${requested.data.id}/download?token=${student.token}`);
  assert.strictEqual(download.status, 200);
  const text = await download.text();
  assert.ok(text.includes(validated.data.certificationCode));
  assert.ok(text.includes('ستي نور الهدى'));
});

test('library: references search, add and permissions', async () => {
  const student = await login('nour');
  const library = await login('library');

  const search = await call(student.token, 'GET', '/references?q=حمشو');
  assert.strictEqual(search.data.length, 1);
  assert.strictEqual(search.data[0].authors, 'حمشو، أحمد');

  const forbidden = await call(student.token, 'POST', '/references', { title: 'x', authors: 'y', year: 2020 });
  assert.strictEqual(forbidden.status, 403);

  const added = await call(library.token, 'POST', '/references', {
    title: 'مرجع تجريبي', authors: 'اختبار، أحمد', year: 2024, source: 'مجلة اختبار', type: 'مقال',
  });
  assert.strictEqual(added.status, 201);
  const found = await call(student.token, 'GET', '/references?q=مرجع تجريبي');
  assert.strictEqual(found.data.length, 1);
});

test('APA formatter handles Arabic comma authors', async () => {
  const { token } = await login('nour');
  const { status, data } = await call(token, 'POST', '/apa/format', {
    authors: 'أبو دف، محمود خليل', year: 2002, title: 'تقييم أداء الأستاذ الجامعي',
    source: 'مجلة القراءة والمعرفة', type: 'article',
  });
  assert.strictEqual(status, 200);
  assert.ok(data.citation.startsWith('أبو دف، م. خ. (2002)'));
  assert.strictEqual(data.inText, '(أبو دف، 2002)');
});

test('groups: tasks, group chat and access control', async () => {
  const student = await login('nour');
  const otherStudent = await login('sara');
  const supervisor = await login('boussanan');

  const detail = await call(student.token, 'GET', '/groups/g1');
  assert.strictEqual(detail.status, 200);
  assert.strictEqual(detail.data.members.length, 2);

  const forbidden = await call(otherStudent.token, 'GET', '/groups/g1');
  assert.strictEqual(forbidden.status, 403);

  const task = await call(student.token, 'POST', '/groups/g1/tasks', { title: 'مهمة اختبار', assigneeId: 'u_std1' });
  assert.strictEqual(task.status, 201);
  const toggled = await call(student.token, 'PATCH', `/tasks/${task.data.id}`, { done: true });
  assert.strictEqual(toggled.data.done, true);

  const chat = await call(supervisor.token, 'POST', '/groups/g1/messages', { text: 'رسالة من المشرف للفوج' });
  assert.strictEqual(chat.status, 201);
  const fresh = await call(student.token, 'GET', '/groups/g1');
  assert.ok(fresh.data.messages.some((m) => m.text === 'رسالة من المشرف للفوج'));
});

test('BMC canvas: student edit and supervisor read', async () => {
  const student = await login('nour');
  const supervisor = await login('boussanan');

  const saved = await call(student.token, 'PUT', '/bmc/mine', { blocks: { revenueStreams: 'اشتراكات الجامعات' } });
  assert.strictEqual(saved.status, 200);
  assert.strictEqual(saved.data.blocks.revenueStreams, 'اشتراكات الجامعات');
  assert.strictEqual(saved.data.blocks.customerSegments.includes('الطلبة'), true);

  const read = await call(supervisor.token, 'GET', '/bmc/mine?studentId=u_std1');
  assert.strictEqual(read.status, 200);
  assert.strictEqual(read.data.blocks.revenueStreams, 'اشتراكات الجامعات');
});

test('evaluations: supervisor evaluation with score validation', async () => {
  const supervisor = await login('boussanan');
  const otherSupervisor = await login('bichi');
  const student = await login('nour');

  const invalid = await call(supervisor.token, 'POST', '/evaluations', { studentId: 'u_std1', score: 25 });
  assert.strictEqual(invalid.status, 400);

  const forbidden = await call(otherSupervisor.token, 'POST', '/evaluations', { studentId: 'u_std1', score: 10 });
  assert.strictEqual(forbidden.status, 403);

  const created = await call(supervisor.token, 'POST', '/evaluations', {
    studentId: 'u_std1', score: 17, period: 'السداسي الثاني', comment: 'تقدم ممتاز',
  });
  assert.strictEqual(created.status, 201);

  const mine = await call(student.token, 'GET', '/evaluations');
  assert.ok(mine.data.some((e) => e.period === 'السداسي الثاني' && e.score === 17));
});

test('admin: create user, assign supervisor, calendar event', async () => {
  const admin = await login('admin');
  const student = await login('nour');

  const forbidden = await call(student.token, 'POST', '/calendar/events', { title: 'x', date: new Date().toISOString() });
  assert.strictEqual(forbidden.status, 403);

  const user = await call(admin.token, 'POST', '/users', {
    username: 'teststudent', password: '123456', name: 'طالب اختبار', role: 'student', track: 'startup',
  });
  assert.strictEqual(user.status, 201);

  const assign = await call(admin.token, 'POST', '/admin/assign', { studentId: user.data.id, supervisorId: 'u_sup2' });
  assert.strictEqual(assign.status, 200);

  const event = await call(admin.token, 'POST', '/calendar/events', {
    title: 'حدث اختبار', date: new Date(Date.now() + 5 * 86400000).toISOString(), description: 'وصف',
  });
  assert.strictEqual(event.status, 201);
  const events = await call(student.token, 'GET', '/calendar/events');
  assert.ok(events.data.some((e) => e.title === 'حدث اختبار'));
});

test('notifications are returned for the student', async () => {
  const { token } = await login('nour');
  const { status, data } = await call(token, 'GET', '/notifications');
  assert.strictEqual(status, 200);
  assert.ok(Array.isArray(data));
  assert.ok(data.length > 0);
});
