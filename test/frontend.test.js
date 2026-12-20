'use strict';
/** دوال الواجهة النقية (بلا DOM): التواريخ بتوقيت الجزائر، وتحويل مدخلات النماذج. */
const { test } = require('node:test');
const assert = require('node:assert');

const load = () => import('../public/js/lib/format.js');

test('localInputToIso يفسّر الوقت بتوقيت الجزائر (UTC+1) لا بتوقيت الجهاز', async () => {
  const f = await load();
  assert.strictEqual(f.localInputToIso('2026-12-25T09:00'), '2026-12-25T08:00:00.000Z');
  assert.strictEqual(f.localInputToIso('2026-01-01T00:30'), '2025-12-31T23:30:00.000Z');
  assert.strictEqual(f.localInputToIso('2026-02-31T10:00'), null, 'تاريخ غير موجود');
  assert.strictEqual(f.localInputToIso('2026-12-25T25:00'), null);
  assert.strictEqual(f.localInputToIso(''), null);
  assert.strictEqual(f.localInputToIso('غدًا'), null);
});

test('dateInputToIso يثبّت اليوم عند منتصف النهار فلا ينزلق عبر التحويلات', async () => {
  const f = await load();
  assert.strictEqual(f.dateInputToIso('2026-12-25'), '2026-12-25T11:00:00.000Z');
  assert.strictEqual(f.isoToDateInput('2026-12-25T11:00:00.000Z'), '2026-12-25');
  assert.strictEqual(f.isoToDateInput('2026-12-25T23:30:00.000Z'), '2026-12-26', 'منتصف الليل الجزائري يتبع اليوم التالي');
});

test('الذهاب والإياب ISO ← حقل ← ISO ثابت', async () => {
  const f = await load();
  for (const iso of ['2026-06-15T07:45:00.000Z', '2026-12-31T22:59:00.000Z', '2027-03-01T00:00:00.000Z']) {
    assert.strictEqual(f.localInputToIso(f.isoToLocalInput(iso)), iso);
  }
});

test('العرض بتوقيت الجزائر بنظام 24 ساعة وأرقام لاتينية', async () => {
  const f = await load();
  const text = f.fmtDateTime('2026-12-25T13:05:00.000Z'); // 14:05 بالجزائر
  assert.match(text, /14:05/);
  assert.match(text, /2026/);
  assert.doesNotMatch(text, /[\u0660-\u0669]/, 'لا أرقام هندية');
  assert.strictEqual(f.fmtDateTime(null), '');
  assert.strictEqual(f.fmtDateTime('ليس تاريخاً'), '');
});

test('fmtScore لا يستعمل المائل الذي يقلب الأرقام في RTL', async () => {
  const f = await load();
  assert.strictEqual(f.fmtScore(15.5), '15.5 من 20');
});

test('isPast وfmtDuration وinitial', async () => {
  const f = await load();
  assert.strictEqual(f.isPast('2020-01-01T00:00:00Z', Date.parse('2026-01-01')), true);
  assert.strictEqual(f.isPast('2030-01-01T00:00:00Z', Date.parse('2026-01-01')), false);
  assert.strictEqual(f.fmtDuration(125), '02:05');
  assert.strictEqual(f.initial('  نور'), 'ن');
  assert.strictEqual(f.initial(''), '؟');
});
