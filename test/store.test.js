'use strict';
/** التخزين: الترحيل من قاعدة بيانات النسخة القديمة، الحفظ الذري، النسخ الاحتياطي، والتعافي من التلف. */
const { setupEnv } = require('./_harness');

const dataDir = setupEnv({ BOUSSALA_BACKUP_INTERVAL_HOURS: '0' });
const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const store = require('../src/store');
const passwords = require('../src/passwords');

const dbFile = path.join(dataDir, 'db.json');
const backups = () => fs.readdirSync(path.join(dataDir, 'backups')).sort();

const legacyDb = () => ({
  users: [
    { id: 'u_admin', username: 'admin', password: '123456', name: 'الإدارة', role: 'admin' },
    { id: 'u_std1', username: 'Nour', password: 'Quite-Strong-1', name: 'نور', role: 'student', track: 'startup', groupId: null },
    { id: 'u_sup1', username: 'boussanan', password: '123456', name: 'مشرف', role: 'supervisor' },
  ],
  assignments: [{ studentId: 'u_std1', supervisorId: 'u_sup1' }],
  chapters: [], messages: [],
  meetings: [{ id: 'm1', studentId: 'u_std1', supervisorId: 'u_sup1', title: 't', date: '2026-12-22T10:00:00.000Z', mode: 'حضوري', location: '', status: 'confirmed', createdAt: '2026-12-18T09:00:00.000Z' }],
  documentRequests: [{ id: 'd1', studentId: 'u_std1', templateId: 't1', status: 'validated', note: '', certificationCode: 'BOUSSALA-D1', createdAt: '2026-12-17T09:00:00.000Z', validatedAt: '2026-12-19T14:19:38.282Z' }],
  sessions: { 'plaintext-token-leaked-in-file': { userId: 'u_admin', createdAt: '2026-12-19T00:00:00.000Z' } },
});

beforeEach(() => {
  store._resetForTests();
  fs.rmSync(dbFile, { force: true });
  fs.rmSync(path.join(dataDir, 'backups'), { recursive: true, force: true });
});

test('ترحيل قاعدة بيانات قديمة: كلمات مرور مجزّأة بلا فقدان حسابات، وجلسات مُسقطة، ونسخة احتياطية قبل الترحيل', async () => {
  fs.writeFileSync(dbFile, JSON.stringify(legacyDb()));
  const db = store.load();

  assert.strictEqual(db.schemaVersion, 2);
  assert.strictEqual(db.users.length, 3, 'لا حساب يضيع');
  for (const u of db.users) {
    assert.strictEqual(u.password, undefined);
    assert.match(u.passwordHash, /^scrypt\$/);
  }
  // كلمات المرور القديمة تبقى صالحة بعد الترحيل (لا فقدان للحسابات التجريبية).
  assert.strictEqual(await passwords.verifyPassword('123456', db.users[0].passwordHash), true);
  assert.strictEqual(await passwords.verifyPassword('Quite-Strong-1', db.users[1].passwordHash), true);
  assert.strictEqual(db.users[1].username, 'nour', 'تطبيع اسم المستخدم');
  assert.deepStrictEqual(db.sessions, {}, 'الرموز كانت مكشوفة في الملف');
  assert.strictEqual(db.meetings[0].createdBy, 'u_std1');
  assert.strictEqual(db.documentRequests[0].certificationCode, 'BOUSSALA-D1', 'الرموز الصادرة تبقى كما هي');
  for (const k of ['references', 'calendarEvents', 'groups', 'groupTasks', 'groupMessages', 'bmc', 'evaluations', 'apaGuide']) {
    assert.ok(Array.isArray(db[k]), `المجموعة ${k} ناقصة`);
  }
  const pre = backups().filter((f) => f.includes('pre-migration-v0'));
  assert.strictEqual(pre.length, 1, 'نسخة قبل الترحيل');
  const restored = JSON.parse(fs.readFileSync(path.join(dataDir, 'backups', pre[0]), 'utf8'));
  assert.strictEqual(restored.users[0].password, '123456', 'النسخة تحفظ الأصل للرجوع');
  assert.ok(store.takeNotices().some((n) => n.includes('ترحيل البيانات')));
  assert.strictEqual(JSON.parse(fs.readFileSync(dbFile, 'utf8')).users[0].password, undefined, 'الملف على القرص مُرحَّل');
});

test('الترحيل لا يعيد نفسه ولا ينشئ نسخة عند التشغيل التالي', () => {
  fs.writeFileSync(dbFile, JSON.stringify(legacyDb()));
  store.load();
  const hash = store.load().users[0].passwordHash;
  store._resetForTests();
  const again = store.load();
  assert.strictEqual(again.users[0].passwordHash, hash);
  assert.strictEqual(backups().filter((f) => f.includes('pre-migration')).length, 1);
});

test('الحفظ ذرّي: لا ملفات مؤقتة متبقية، والمحتوى JSON صالح دائماً', () => {
  const db = store.load();
  for (let i = 0; i < 20; i += 1) {
    db.calendarEvents.push({ id: `x${i}`, title: `t${i}`, date: '2026-12-25T09:00:00.000Z', description: '' });
    store.save();
    JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  }
  assert.deepStrictEqual(fs.readdirSync(dataDir).filter((f) => f.endsWith('.tmp')), []);
  assert.strictEqual(JSON.parse(fs.readFileSync(dbFile, 'utf8')).calendarEvents.length, 20 + 3);
});

test('ملف تالف: تُستعاد أحدث نسخة سليمة ويُحفظ التالف للفحص', () => {
  const db = store.load();
  db.references.push({ id: 'keep', title: 'مرجع مهم', authors: 'أ', year: 2020, source: '', type: 'مقال' });
  store.save(); // الفاصل = 0 ساعة، فتُنشأ نسخة احتياطية تلقائية
  assert.ok(backups().length >= 1);

  fs.writeFileSync(dbFile, '{"users": [ {"id": "trunc');
  store._resetForTests();
  const recovered = store.load();
  assert.ok(recovered.references.some((r) => r.id === 'keep'));
  assert.ok(fs.readdirSync(dataDir).some((f) => f.startsWith('db.json.corrupt-')));
  assert.ok(store.takeNotices().some((n) => n.includes('تالفاً')));
  JSON.parse(fs.readFileSync(dbFile, 'utf8'));
});

test('ملف تالف بلا أي نسخة سليمة: يفشل صراحةً ولا يُعاد البذر فوقه', () => {
  fs.writeFileSync(dbFile, 'not json at all');
  store._resetForTests();
  assert.throws(() => store.load(), /تالف ولا توجد نسخة احتياطية سليمة/);
  assert.strictEqual(fs.readFileSync(dbFile, 'utf8'), 'not json at all', 'الملف الأصلي لم يُمَسّ');
});

test('تدوير النسخ الاحتياطية يحتفظ بالعدد المحدد فقط', () => {
  const db = store.load();
  for (let i = 0; i < 20; i += 1) {
    db.apaGuide.push({ title: `t${i}`, content: 'c' });
    store.backupFile(`t${String(i).padStart(2, '0')}`);
  }
  assert.ok(backups().length <= 14);
});

test('أول تشغيل بوضع العرض: لا كلمة مرور ثابتة، كل الحسابات تعمل بكلمة المرور المضبوطة', async () => {
  const db = store.load();
  assert.strictEqual(db.schemaVersion, 2);
  assert.ok(db.users.length >= 7 && db.users.every((u) => u.passwordHash && !u.password));
  assert.strictEqual(await passwords.verifyPassword(process.env.BOUSSALA_DEMO_PASSWORD, db.users[0].passwordHash), true);
  assert.deepStrictEqual(db.sessions, {});
  assert.ok(db.meetings.every((m) => m.createdBy));
});
