'use strict';
/**
 * إدارة الجلسات. الرمز الخام لا يُخزَّن أبداً: المفتاح في قاعدة البيانات هو
 * SHA-256 للرمز، فتسرُّب ملف البيانات لا يمنح أحداً جلسة صالحة.
 * لكل جلسة: انتهاء مطلق (absoluteMs) وانتهاء بالخمول (idleMs).
 */
const crypto = require('crypto');
const config = require('./config');

const TOUCH_INTERVAL_MS = 60 * 1000;

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');

function purgeExpired(db, now = Date.now()) {
  let removed = 0;
  for (const [key, s] of Object.entries(db.sessions)) {
    if (!s || now > s.expiresAt || now - s.lastSeenAt > config.session.idleMs) {
      delete db.sessions[key];
      removed += 1;
    }
  }
  return removed;
}

function create(db, userId, meta = {}) {
  const now = Date.now();
  purgeExpired(db, now);
  // حدّ أقصى للجلسات المتزامنة لكل مستخدم: تُلغى الأقدم.
  const mine = Object.entries(db.sessions).filter(([, s]) => s.userId === userId).sort((a, b) => a[1].createdAt - b[1].createdAt);
  while (mine.length >= config.session.maxPerUser) delete db.sessions[mine.shift()[0]];

  const token = newToken();
  db.sessions[hashToken(token)] = {
    userId,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: now + config.session.absoluteMs,
    ua: String(meta.ua || '').slice(0, 120),
  };
  return token;
}

/** يُرجع { key, session, dirty } أو null. dirty=true تعني أن lastSeenAt تغيّر ويلزم الحفظ. */
function resolve(db, token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return null;
  const key = hashToken(token);
  const session = db.sessions[key];
  if (!session) return null;
  const now = Date.now();
  if (now > session.expiresAt || now - session.lastSeenAt > config.session.idleMs) {
    delete db.sessions[key];
    return { expired: true, key, dirty: true };
  }
  let dirty = false;
  if (now - session.lastSeenAt > TOUCH_INTERVAL_MS) {
    session.lastSeenAt = now;
    dirty = true;
  }
  return { key, session, dirty };
}

function revoke(db, token) {
  if (typeof token !== 'string') return false;
  return delete db.sessions[hashToken(token)];
}

function revokeAllForUser(db, userId, exceptKey) {
  let n = 0;
  for (const [key, s] of Object.entries(db.sessions)) {
    if (s.userId === userId && key !== exceptKey) {
      delete db.sessions[key];
      n += 1;
    }
  }
  return n;
}

module.exports = { create, resolve, revoke, revokeAllForUser, purgeExpired, hashToken };
