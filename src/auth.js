'use strict';
const express = require('express');
const store = require('./store');
const config = require('./config');
const sessions = require('./sessions');
const passwords = require('./passwords');
const { audit } = require('./audit');
const { DEMO_ACCOUNTS } = require('./seed');
const { asyncH, notFound, forbidden } = require('./errors');
const { publicUser } = require('./helpers');
const { validate, str } = require('./validate');
const { requireAuthAllowPasswordChange, extractToken } = require('./middleware');
const { FailureLimiter, assertSameOrigin, tooMany } = require('./security');

const router = express.Router();

const byAccount = new FailureLimiter({ max: config.limits.loginMaxFailsPerAccount, windowMs: config.limits.loginWindowMs });
const byIp = new FailureLimiter({ max: config.limits.loginMaxFailsPerIp, windowMs: config.limits.loginWindowMs });
const byPasswordChange = new FailureLimiter({ max: 5, windowMs: config.limits.loginWindowMs });

function setSessionCookie(res, token) {
  res.cookie(config.session.cookieName, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.session.cookieSecure,
    path: '/',
    maxAge: config.session.absoluteMs,
  });
}

const clearSessionCookie = (res) => res.clearCookie(config.session.cookieName, {
  httpOnly: true, sameSite: 'strict', secure: config.session.cookieSecure, path: '/',
});

/** قائمة الحسابات التجريبية (بلا كلمات مرور) — تظهر فقط في وضع العرض. */
router.get('/demo-accounts', (req, res, next) => {
  if (!config.demoSeed) return next(notFound());
  const db = store.load();
  return res.json(DEMO_ACCOUNTS.filter((a) => db.users.some((u) => u.username === a.username)));
});

router.post('/login', asyncH(async (req, res) => {
  assertSameOrigin(req);
  const { username, password } = validate(req.body, {
    username: str({ label: 'اسم المستخدم', required: true, max: 64, lower: true }),
    password: str({ label: 'كلمة المرور', required: true, max: passwords.MAX_PASSWORD_LENGTH, trim: false }),
  });
  const accountKey = `${req.ip}|${username}`;
  const retry = Math.max(byAccount.retryAfterSec(accountKey), byIp.retryAfterSec(req.ip));
  if (retry > 0) {
    audit('login_blocked', { ip: req.ip });
    throw tooMany(retry, 'محاولات دخول فاشلة كثيرة. حاول بعد قليل.');
  }

  const db = store.load();
  const user = db.users.find((u) => u.username.toLowerCase() === username);
  const ok = user ? await passwords.verifyPassword(password, user.passwordHash) : await passwords.dummyVerify(password);

  if (!user || !ok || user.disabled) {
    byAccount.fail(accountKey);
    byIp.fail(req.ip);
    // لا نسجّل اسم المستخدم المُدخل (قد يكون كلمة مرور أُدخلت في الحقل الخطأ).
    audit('login_failed', { ip: req.ip, userId: user ? user.id : null, disabled: Boolean(user && user.disabled && ok) });
    return res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة', code: 'BAD_CREDENTIALS' });
  }

  byAccount.reset(accountKey);
  if (passwords.needsRehash(user.passwordHash)) user.passwordHash = await passwords.hashPassword(password);
  const token = sessions.create(db, user.id, { ua: req.get('user-agent') });
  store.save();
  setSessionCookie(res, token);
  audit('login', { ip: req.ip, userId: user.id });
  // الحقل token يبقى لعملاء API غير المتصفح؛ المتصفح يعتمد على الكوكي HttpOnly.
  return res.json({ token, user: publicUser(user) });
}));

router.post('/logout', asyncH((req, res) => {
  assertSameOrigin(req);
  const { token } = extractToken(req);
  if (token) {
    const db = store.load();
    sessions.revoke(db, token);
    store.save();
  }
  clearSessionCookie(res);
  res.json({ ok: true });
}));

router.get('/me', requireAuthAllowPasswordChange, asyncH((req, res) => {
  res.json({ user: publicUser(req.user) });
}));

router.post('/change-password', requireAuthAllowPasswordChange, asyncH(async (req, res) => {
  const { currentPassword, newPassword } = validate(req.body, {
    currentPassword: str({ label: 'كلمة المرور الحالية', required: true, max: passwords.MAX_PASSWORD_LENGTH, trim: false }),
    newPassword: str({ label: 'كلمة المرور الجديدة', required: true, max: 128, trim: false }),
  });
  const key = `pw:${req.user.id}`;
  const retry = byPasswordChange.retryAfterSec(key);
  if (retry > 0) throw tooMany(retry, 'محاولات كثيرة. حاول بعد قليل.');

  if (!(await passwords.verifyPassword(currentPassword, req.user.passwordHash))) {
    byPasswordChange.fail(key);
    audit('password_change_failed', { ip: req.ip, userId: req.user.id });
    return res.status(400).json({ error: 'كلمة المرور الحالية غير صحيحة', code: 'BAD_CURRENT_PASSWORD' });
  }
  const weak = passwords.checkPasswordPolicy(newPassword, { username: req.user.username });
  if (weak) return res.status(400).json({ error: weak, code: 'WEAK_PASSWORD' });
  if (newPassword === currentPassword) return res.status(400).json({ error: 'اختر كلمة مرور مختلفة عن الحالية', code: 'WEAK_PASSWORD' });

  const db = store.load();
  const user = db.users.find((u) => u.id === req.user.id);
  if (!user) throw forbidden();
  user.passwordHash = await passwords.hashPassword(newPassword);
  delete user.mustChangePassword;
  const revoked = sessions.revokeAllForUser(db, user.id, req.sessionKey);
  store.save();
  byPasswordChange.reset(key);
  audit('password_changed', { ip: req.ip, userId: user.id, revokedSessions: revoked });
  return res.json({ ok: true, user: publicUser(user) });
}));

module.exports = router;
