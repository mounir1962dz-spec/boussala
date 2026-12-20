'use strict';
const { setupEnv, makeClient } = require('./_harness');

setupEnv({
  BOUSSALA_LOGIN_MAX_FAILS: '3',
  BOUSSALA_LOGIN_MAX_FAILS_IP: '8',
  BOUSSALA_MESSAGES_PER_MIN: '4',
  BOUSSALA_VERIFY_PER_MIN: '3',
});
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server');

let server;
let base;
const { raw, login, call } = makeClient(() => base);

before(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('القوة الغاشمة: يُحظر الحساب بعد المحاولات الفاشلة، حتى بكلمة المرور الصحيحة، مع Retry-After', async () => {
  for (let i = 0; i < 3; i += 1) assert.strictEqual((await login('ahmed', `wrong-${i}`)).status, 401);
  const blocked = await login('ahmed');
  assert.strictEqual(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.strictEqual(blocked.data.code, 'RATE_LIMITED');
  // حساب آخر من العنوان نفسه لا يتأثر بحظر (IP+حساب).
  assert.strictEqual((await login('sara')).status, 200);
});

test('النجاح لا يُحتسب فشلاً', async () => {
  for (let i = 0; i < 6; i += 1) assert.strictEqual((await login('bichi')).status, 200);
});

test('حدّ الرسائل لكل مستخدم', async () => {
  const { token } = await login('nour');
  const codes = [];
  for (let i = 0; i < 6; i += 1) codes.push((await call(token, 'POST', '/messages', { to: 'u_sup1', text: `m${i}` })).status);
  assert.deepStrictEqual(codes, [201, 201, 201, 201, 429, 429]);
  assert.strictEqual((await call((await login('boussanan')).token, 'POST', '/messages', { to: 'u_std1', text: 'ok' })).status, 201, 'مستخدم آخر لا يتأثر');
});

test('حدّ التحقق العلني من الوثائق', async () => {
  const codes = [];
  for (let i = 0; i < 5; i += 1) codes.push((await raw('GET', '/api/documents/verify/BOUSSALA-AAAAAAAAAA')).status);
  assert.deepStrictEqual(codes, [404, 404, 404, 429, 429]);
});

// يجب أن يبقى الأخير: يستنفد حدّ العنوان فتُحظر كل محاولة دخول لاحقة من العنوان نفسه.
test('حشو بيانات الاعتماد: حدّ العنوان يشمل أسماء مستخدمين مختلفة', async () => {
  const users = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9'];
  const statuses = [];
  for (const u of users) statuses.push((await login(u, 'whatever-1')).status);
  assert.ok(statuses.includes(429), `لم يُحظر العنوان: ${statuses}`);
});
