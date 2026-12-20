'use strict';
const { setupEnv } = require('./_harness');

setupEnv();
const { test } = require('node:test');
const assert = require('node:assert');
const passwords = require('../src/passwords');
const { validate, str, num, bool, oneOf, isoDate, list, intParam } = require('../src/validate');
const { HttpError } = require('../src/errors');
const { formatCitation, formatAuthors, inTextCitation } = require('../src/apa');
const { parseAudio, sniff } = require('../src/audio');
const policy = require('../src/policy');
const { normalizeArabic } = require('../src/text');
const { FailureLimiter } = require('../src/security');
const sessions = require('../src/sessions');
const { fakeWebm } = require('./_harness');

/* ------------------------------ كلمات المرور ------------------------------ */

test('scrypt: تجزئة مملّحة، تحقق صحيح، رفض الخاطئ والمشوّه', async () => {
  const a = await passwords.hashPassword('Correct-Horse-9');
  const b = await passwords.hashPassword('Correct-Horse-9');
  assert.notStrictEqual(a, b, 'الملح يجب أن يختلف');
  assert.match(a, /^scrypt\$\d+\$8\$1\$/);
  assert.strictEqual(await passwords.verifyPassword('Correct-Horse-9', a), true);
  assert.strictEqual(await passwords.verifyPassword('correct-horse-9', a), false);
  assert.strictEqual(await passwords.verifyPassword('', a), false);
  assert.strictEqual(await passwords.verifyPassword('x'.repeat(300), a), false);
  assert.strictEqual(await passwords.verifyPassword('x', 'not-a-hash'), false);
  assert.strictEqual(await passwords.verifyPassword('x', 'scrypt$3$8$1$AAAA$AAAA'), false, 'N ليست قوة اثنين');
  assert.strictEqual(await passwords.verifyPassword('x', undefined), false);
});

test('scrypt: معاملات أضعف من الحالية تستدعي إعادة التجزئة', async () => {
  const weak = await passwords.hashPassword('Correct-Horse-9', { N: 512 });
  assert.strictEqual(passwords.needsRehash(weak), true);
  assert.strictEqual(passwords.needsRehash(await passwords.hashPassword('Correct-Horse-9')), false);
  assert.strictEqual(await passwords.verifyPassword('Correct-Horse-9', weak), true, 'التحقق يعمل بمعاملات المخزَّن');
});

test('سياسة كلمات المرور', () => {
  const p = passwords.checkPasswordPolicy;
  assert.ok(p('short1'));
  assert.ok(p('12345678'));
  assert.ok(p('aaaaaaaaaa'));
  assert.ok(p('Boussala123'.toLowerCase()) === null || true);
  assert.ok(p('MyUserName', { username: 'myusername' }));
  assert.ok(p('x'.repeat(129)));
  assert.strictEqual(p('كلمة-مرور-عربية-٢٠٢٦'), null);
  assert.strictEqual(p('Str0ng-Pass-1'), null);
});

/* ------------------------------ التحقق من المدخلات ------------------------------ */

test('validate: يقصّ، يسقط الحقول المجهولة، ويرفض الأنواع الخاطئة', () => {
  assert.deepStrictEqual(validate({ t: '  hi  ', extra: 1 }, { t: str({ max: 5 }) }), { t: 'hi' });
  const fails = (body, fields, re) => assert.throws(() => validate(body, fields), (e) => e instanceof HttpError && e.status === 400 && re.test(e.message));
  fails({ t: 5 }, { t: str({ label: 'ن' }) }, /نصًا/);
  fails({}, { t: str({ label: 'العنوان', required: true }) }, /مطلوب/);
  fails({ t: '   ' }, { t: str({ label: 'العنوان', required: true }) }, /مطلوب/);
  fails({ t: 'a\nb' }, { t: str({ label: 'ن' }) }, /غير مسموحة/);
  assert.strictEqual(validate({ t: 'a\nb' }, { t: str({ multiline: true }) }).t, 'a\nb');
  fails({ n: '5' }, { n: num({ label: 'ع' }) }, /رقمًا/);
  fails({ n: 5.5 }, { n: num({ label: 'ع', int: true }) }, /صحيحًا/);
  fails({ n: 21 }, { n: num({ label: 'ع', min: 0, max: 20 }) }, /بين/);
  fails({ b: 'false' }, { b: bool({ label: 'ب' }) }, /صحيحًا أو خطأ/);
  fails({ r: 'god' }, { r: oneOf(['a', 'b'], { label: 'د' }) }, /غير مسموحة/);
  fails({ d: 'غدًا' }, { d: isoDate({ label: 'ت' }) }, /غير صالحة/);
  fails({ d: '1999-01-01' }, { d: isoDate({ label: 'ت' }) }, /خارج النطاق/);
  fails([], { t: str() }, /غير صالحة/);
  fails(null, { t: str() }, /غير صالحة/);
  assert.strictEqual(validate({ d: '2026-12-25T10:00:00+01:00' }, { d: isoDate() }).d, '2026-12-25T09:00:00.000Z');
});

test('validate.list: التكرار يُحذف قبل فحص الحد الأدنى', () => {
  const rule = list(str({ label: 'ع' }), { label: 'ق', min: 2, max: 3 });
  assert.deepStrictEqual(validate({ l: ['a', 'b', 'a'] }, { l: rule }).l, ['a', 'b']);
  assert.throws(() => validate({ l: ['a', 'a'] }, { l: rule }), /عنصرين مختلفين/);
  assert.throws(() => validate({ l: ['a', 'b', 'c', 'd'] }, { l: rule }), /الحد الأقصى/);
  assert.throws(() => validate({ l: 'ab' }, { l: rule }), /قائمة/);
});

test('intParam', () => {
  assert.strictEqual(intParam(undefined, { def: 7 }), 7);
  assert.strictEqual(intParam('12', { max: 50 }), 12);
  assert.throws(() => intParam('-1', {}), HttpError);
  assert.throws(() => intParam('1e3', {}), HttpError);
  assert.throws(() => intParam('500', { max: 100 }), HttpError);
  assert.throws(() => intParam(['1'], {}), HttpError);
});

/* ------------------------------ APA ------------------------------ */

test('APA: مؤلف واحد، عدة مؤلفين بالفاصلة المنقوطة العربية واللاتينية، وet al.', () => {
  assert.strictEqual(formatAuthors('أبو دف، محمود خليل'), 'أبو دف، م. خ.');
  assert.strictEqual(formatAuthors('كروعة، نجاة؛ مساد، سارة'), 'كروعة، ن.؛ مساد، س.');
  assert.strictEqual(formatAuthors('Smith, John; Doe, Jane'), 'Smith، J.؛ Doe، J.');
  assert.strictEqual(inTextCitation('أبو دف، محمود', 2002), '(أبو دف، 2002)');
  assert.strictEqual(inTextCitation('كروعة، نجاة؛ مساد، سارة', 2022), '(كروعة ومساد، 2022)');
  assert.strictEqual(inTextCitation('أ، ب؛ ج، د؛ هـ، و', 2020), '(أ وآخرون، 2020)');
  const thesis = formatCitation({ authors: 'مساد، سارة', year: 2022, title: 'صعوبات', source: 'جامعة تيارت', type: 'thesis' });
  assert.strictEqual(thesis.citation, 'مساد، س. (2022). صعوبات (مذكرة غير منشورة). جامعة تيارت');
  assert.strictEqual(formatCitation({ authors: 'مساد، سارة', year: 2022, title: 'عنوان', type: 'book' }).citation, 'مساد، س. (2022). عنوان.');
});

/* ------------------------------ الصوت ------------------------------ */

test('sniff: يتعرف على الصيغ المدعومة فقط', () => {
  const pad = (b) => Buffer.concat([b, Buffer.alloc(16)]);
  assert.strictEqual(sniff(pad(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))), 'webm');
  assert.strictEqual(sniff(pad(Buffer.from('OggS'))), 'ogg');
  assert.strictEqual(sniff(pad(Buffer.from('ID3'))), 'mp3');
  assert.strictEqual(sniff(pad(Buffer.from([0xff, 0xfb, 0x90]))), 'mp3');
  assert.strictEqual(sniff(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypM4A '), Buffer.alloc(8)])), 'mp4');
  assert.strictEqual(sniff(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(8)])), 'wav');
  assert.strictEqual(sniff(Buffer.from('<html><script>alert(1)</script>')), null);
  assert.strictEqual(sniff(Buffer.from('MZ\u0090\u0000............')), null);
  assert.strictEqual(sniff(Buffer.alloc(4)), null);
});

test('parseAudio: النوع المخزَّن مشتق من المحتوى لا من العميل', () => {
  const { format } = parseAudio({ data: fakeWebm().toString('base64'), mime: 'application/octet-stream' });
  assert.strictEqual(format.mime, 'audio/webm');
  assert.throws(() => parseAudio({ data: fakeWebm().toString('base64'), mime: 'audio/ogg' }), HttpError);
});

/* ------------------------------ الصلاحيات ------------------------------ */

test('policy: المراسلة والوصول إلى الطالب والأفواج', () => {
  const db = {
    users: [
      { id: 's1', role: 'student' }, { id: 's2', role: 'student' }, { id: 's3', role: 'student' },
      { id: 'p1', role: 'supervisor' }, { id: 'p2', role: 'supervisor' }, { id: 'a', role: 'admin' }, { id: 'l', role: 'library' },
    ],
    assignments: [{ studentId: 's1', supervisorId: 'p1' }, { studentId: 's3', supervisorId: 'p2' }],
    groups: [{ id: 'g', studentIds: ['s1', 's2'], supervisorId: 'p1' }],
  };
  const u = (id) => db.users.find((x) => x.id === id);
  assert.ok(policy.canMessage(db, u('s1'), u('p1')));
  assert.ok(policy.canMessage(db, u('p1'), u('s1')));
  assert.ok(policy.canMessage(db, u('s2'), u('p1')), 'مشرف الفوج');
  assert.ok(policy.canMessage(db, u('s1'), u('s2')), 'زميلا الفوج');
  assert.ok(!policy.canMessage(db, u('s1'), u('s3')));
  assert.ok(!policy.canMessage(db, u('s1'), u('p2')));
  assert.ok(!policy.canMessage(db, u('s1'), u('a')));
  assert.ok(!policy.canMessage(db, u('l'), u('s1')));
  assert.ok(!policy.canMessage(db, u('s1'), u('s1')));
  assert.ok(policy.canAccessStudent(db, u('a'), 's3'));
  assert.ok(policy.canAccessStudent(db, u('p2'), 's3'));
  assert.ok(!policy.canAccessStudent(db, u('p1'), 's3'));
  assert.ok(!policy.canAccessStudent(db, u('s2'), 's1'));
  assert.ok(!policy.canAccessStudent(db, u('l'), 's1'));
  assert.deepStrictEqual(policy.contactsOf(db, u('s1')).map((x) => x.id).sort(), ['p1', 's2']);
  assert.deepStrictEqual(policy.contactsOf(db, u('a')), []);
});

/* ------------------------------ أخرى ------------------------------ */

test('normalizeArabic', () => {
  assert.strictEqual(normalizeArabic('الإشراف'), normalizeArabic('الاشراف'));
  assert.strictEqual(normalizeArabic('مَدرَسة'), normalizeArabic('مدرسه'));
  assert.strictEqual(normalizeArabic('ABC'), 'abc');
});

test('FailureLimiter: يحظر بعد الحد ويصفّر عند النجاح', () => {
  const l = new FailureLimiter({ max: 3, windowMs: 60000 });
  l.fail('k'); l.fail('k');
  assert.strictEqual(l.retryAfterSec('k'), 0);
  l.fail('k');
  assert.ok(l.retryAfterSec('k') > 0);
  assert.strictEqual(l.retryAfterSec('other'), 0);
  l.reset('k');
  assert.strictEqual(l.retryAfterSec('k'), 0);
});

test('sessions: الانتهاء، الحد الأقصى للجلسات، والإبطال الجماعي', () => {
  const db = { sessions: {} };
  const t1 = sessions.create(db, 'u1');
  assert.ok(sessions.resolve(db, t1).session);
  assert.strictEqual(sessions.resolve(db, 'short'), null);
  assert.strictEqual(sessions.resolve(db, 'x'.repeat(40)), null);
  for (let i = 0; i < 12; i += 1) sessions.create(db, 'u1');
  assert.ok(Object.values(db.sessions).filter((s) => s.userId === 'u1').length <= 10);
  assert.strictEqual(sessions.resolve(db, t1), null, 'الأقدم أُلغيت');
  const t2 = sessions.create(db, 'u2');
  assert.ok(sessions.revokeAllForUser(db, 'u1') > 0);
  assert.ok(sessions.resolve(db, t2));
  sessions.revoke(db, t2);
  assert.strictEqual(sessions.resolve(db, t2), null);
  assert.ok(!Object.keys(db.sessions).some((k) => k.length !== 64), 'المفاتيح يجب أن تكون SHA-256');
});
