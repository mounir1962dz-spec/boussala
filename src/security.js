'use strict';
/** ترويسات الأمان، تحديد المعدل، وفحص الأصل لطلبات الكوكيز. */
const { HttpError, forbidden } = require('./errors');

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function securityHeaders(req, res, next) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
  next();
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * حماية CSRF للمصادقة بالكوكي: SameSite=Strict هو خط الدفاع الأول، وهذا فحص ثانٍ
 * يرفض أي طلب متصفح صادر عن أصل مختلف. الطلبات غير المتصفحية (لا Origin ولا Sec-Fetch-Site)
 * لا تحمل كوكي المتصفح أصلاً، فلا خطر منها.
 */
function assertSameOrigin(req) {
  const origin = req.get('origin');
  if (origin) {
    let host;
    try {
      host = new URL(origin).host;
    } catch {
      throw forbidden('أصل الطلب غير صالح');
    }
    if (host !== req.get('host')) throw forbidden('طلب من أصل غير مسموح به');
    return;
  }
  const site = req.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') throw forbidden('طلب من أصل غير مسموح به');
}

function tooMany(retryAfterSec, message) {
  const err = new HttpError(429, message || 'طلبات كثيرة، يرجى المحاولة لاحقًا', 'RATE_LIMITED');
  err.headers = { 'Retry-After': String(Math.max(1, retryAfterSec)) };
  return err;
}

function startPruner(map, isStale, everyMs = 60 * 1000) {
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of map) if (isStale(v, now)) map.delete(k);
  }, everyMs);
  timer.unref();
  return timer;
}

/** محدّد معدل بنافذة ثابتة. keyFn يحدد صاحب الحصة (IP أو مستخدم). */
function rateLimit({ windowMs, max, keyFn = (req) => req.ip, message }) {
  const hits = new Map();
  startPruner(hits, (v, now) => now > v.resetAt);
  return function limiter(req, res, next) {
    const now = Date.now();
    const key = keyFn(req);
    let entry = hits.get(key);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) return next(tooMany(Math.ceil((entry.resetAt - now) / 1000), message));
    return next();
  };
}

/**
 * يعدّ المحاولات الفاشلة فقط، ويحظر المفتاح مؤقتاً عند بلوغ الحد.
 * يُستعمل لتسجيل الدخول بمفتاحين: (IP+الحساب) و(IP).
 */
class FailureLimiter {
  constructor({ max, windowMs }) {
    this.max = max;
    this.windowMs = windowMs;
    this.map = new Map();
    startPruner(this.map, (v, now) => now > v.windowStart + this.windowMs && now > v.lockedUntil);
  }

  retryAfterSec(key) {
    const e = this.map.get(key);
    const now = Date.now();
    if (e && e.lockedUntil > now) return Math.ceil((e.lockedUntil - now) / 1000);
    return 0;
  }

  fail(key) {
    const now = Date.now();
    let e = this.map.get(key);
    if (!e || now - e.windowStart > this.windowMs) {
      e = { count: 0, windowStart: now, lockedUntil: 0 };
      this.map.set(key, e);
    }
    e.count += 1;
    if (e.count >= this.max) e.lockedUntil = now + this.windowMs;
  }

  reset(key) {
    this.map.delete(key);
  }
}

module.exports = { securityHeaders, assertSameOrigin, rateLimit, FailureLimiter, tooMany, SAFE_METHODS, CSP };
