'use strict';
/**
 * سجل تدقيق للأحداث الأمنية والإدارية (JSON lines).
 * قاعدة صارمة: لا كلمات مرور ولا رموز جلسات ولا محتوى رسائل في أي حقل.
 */
const fs = require('fs');
const path = require('path');
const config = require('./config');

const MAX_BYTES = 5 * 1024 * 1024;
let file = null;

function target() {
  if (!file) {
    fs.mkdirSync(config.dataDir, { recursive: true });
    file = path.join(config.dataDir, 'audit.log');
  }
  return file;
}

function rotateIfNeeded(f) {
  try {
    if (fs.statSync(f).size > MAX_BYTES) fs.renameSync(f, `${f}.1`);
  } catch {
    /* الملف غير موجود بعد */
  }
}

function audit(event, data = {}) {
  const line = JSON.stringify({ t: new Date().toISOString(), event, ...data });
  try {
    const f = target();
    rotateIfNeeded(f);
    fs.appendFileSync(f, `${line}\n`, { mode: 0o600 });
  } catch (err) {
    console.error('[audit] تعذّرت الكتابة:', err.message);
  }
}

/** حقول موحّدة مأخوذة من الطلب. */
const who = (req) => ({ ip: req.ip, userId: req.user ? req.user.id : null });

module.exports = { audit, who };
