'use strict';
/**
 * أدوات مشتركة للاختبارات. كل ملف اختبار يعمل في عملية مستقلة (node --test)،
 * لذا يضبط بيئته هنا قبل تحميل التطبيق. ليست هذه الملفات اختبارات بذاتها.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const TEST_PASSWORD = 'Test-Pass-2026';

function setupEnv(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'boussala-test-'));
  Object.assign(process.env, {
    NODE_ENV: 'test',
    BOUSSALA_DATA_DIR: dir,
    BOUSSALA_DEMO_SEED: '1',
    BOUSSALA_DEMO_PASSWORD: TEST_PASSWORD,
    BOUSSALA_SCRYPT_N: '1024', // أسرع للاختبارات؛ الإنتاج الافتراضي 32768
    BOUSSALA_API_PER_MIN: '1000000',
    BOUSSALA_MESSAGES_PER_MIN: '1000000',
    BOUSSALA_LOGIN_MAX_FAILS: '1000',
    BOUSSALA_LOGIN_MAX_FAILS_IP: '1000',
    ...extra,
  });
  return dir;
}

function makeClient(getBase) {
  async function raw(method, pathName, { token, cookie, headers = {}, body, rawBody } = {}) {
    const h = { ...headers };
    if (token) h.Authorization = `Bearer ${token}`;
    if (cookie) h.Cookie = cookie;
    if (body !== undefined || rawBody !== undefined) h['Content-Type'] = h['Content-Type'] || 'application/json';
    const res = await fetch(`${getBase()}${pathName}`, {
      method,
      headers: h,
      body: rawBody !== undefined ? rawBody : (body !== undefined ? JSON.stringify(body) : undefined),
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { /* غير JSON */ }
    return { status: res.status, data, text, headers: res.headers };
  }

  async function login(username, password = TEST_PASSWORD, extra = {}) {
    const res = await raw('POST', '/api/auth/login', { body: { username, password }, ...extra });
    const cookie = (res.headers.get('set-cookie') || '').split(';')[0];
    return { ...res, token: res.data && res.data.token, cookie };
  }

  const call = async (token, method, pathName, body) => raw(method, `/api${pathName}`, { token, body });

  return { raw, login, call };
}

/** رأس EBML صالح يليه محتوى: يجتاز فحص البصمة كملف webm. */
const fakeWebm = (extra = 'fake-audio-content') => Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from(extra.padEnd(16, '.'))]);

module.exports = { setupEnv, makeClient, TEST_PASSWORD, fakeWebm };
