'use strict';
const store = require('./store');
const config = require('./config');
const sessions = require('./sessions');
const { HttpError, unauthorized, forbidden } = require('./errors');
const { assertSameOrigin, SAFE_METHODS } = require('./security');

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const key = part.slice(0, i).trim();
    if (!(key in out)) {
      try { out[key] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* قيمة مشوهة: تُتجاهل */ }
    }
  }
  return out;
}

/** الرمز يُقبل من ترويسة Authorization أو من الكوكي HttpOnly، ولا يُقبل أبداً من عنوان URL. */
function extractToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return { token: header.slice(7).trim(), via: 'bearer' };
  const cookie = parseCookies(req.headers.cookie)[config.session.cookieName];
  if (cookie) return { token: cookie, via: 'cookie' };
  return { token: '', via: null };
}

function authenticate({ allowPasswordChange }) {
  return function requireAuth(req, res, next) {
    try {
      const { token, via } = extractToken(req);
      if (!token) throw unauthorized();
      const db = store.load();
      const found = sessions.resolve(db, token);
      if (!found || found.expired) {
        if (found && found.dirty) store.save();
        throw unauthorized('انتهت الجلسة، يرجى تسجيل الدخول من جديد');
      }
      const user = db.users.find((u) => u.id === found.session.userId);
      if (!user || user.disabled) {
        sessions.revoke(db, token);
        store.save();
        throw unauthorized();
      }
      if (via === 'cookie' && !SAFE_METHODS.has(req.method)) assertSameOrigin(req);
      if (user.mustChangePassword && !allowPasswordChange) {
        throw new HttpError(403, 'يجب تغيير كلمة المرور قبل المتابعة', 'PASSWORD_CHANGE_REQUIRED');
      }
      if (found.dirty) store.save();
      req.user = user;
      req.token = token;
      req.sessionKey = found.key;
      req.authVia = via;
      next();
    } catch (err) {
      next(err);
    }
  };
}

const requireAuth = authenticate({ allowPasswordChange: false });
const requireAuthAllowPasswordChange = authenticate({ allowPasswordChange: true });

function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) return next(forbidden());
    return next();
  };
}

module.exports = { requireAuth, requireAuthAllowPasswordChange, requireRole, extractToken, parseCookies };
