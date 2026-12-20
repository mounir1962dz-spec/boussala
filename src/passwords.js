'use strict';
/**
 * تجزئة كلمات المرور بخوارزمية scrypt المدمجة في Node (خوارزمية مخصصة
 * لكلمات المرور، مقاومة للذاكرة والعتاد). اخترناها بدل bcrypt/Argon2 لأنها
 * لا تحتاج حزماً أصلية تُبنى عند التثبيت؛ والصيغة المخزنة تحمل المعاملات
 * فيمكن رفع التكلفة لاحقاً مع إعادة التجزئة التلقائية عند الدخول.
 *
 * الصيغة: scrypt$N$r$p$salt(b64)$key(b64)
 */
const crypto = require('crypto');
const { promisify } = require('util');
const config = require('./config');

const scryptAsync = promisify(crypto.scrypt);
const KEYLEN = 64;
const SALTLEN = 16;
const R = 8;
const P = 1;
const MAX_PASSWORD_LENGTH = 256; // يمنع استنزاف المعالج بكلمات مرور ضخمة
const MAX_ACCEPTED_N = 2 ** 20; // يرفض معاملات مخزنة مشوهة

const maxmem = (N, r) => 256 * N * r;

function encode(N, r, p, salt, key) {
  return ['scrypt', N, r, p, salt.toString('base64'), key.toString('base64')].join('$');
}

function decode(stored) {
  if (typeof stored !== 'string') return null;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
  const [, N, r, p, salt, key] = parts;
  const d = { N: Number(N), r: Number(r), p: Number(p), salt: Buffer.from(salt, 'base64'), key: Buffer.from(key, 'base64') };
  if (![d.N, d.r, d.p].every(Number.isInteger) || d.N < 2 || d.N > MAX_ACCEPTED_N || (d.N & (d.N - 1)) !== 0) return null;
  if (d.key.length === 0 || d.salt.length === 0) return null;
  return d;
}

async function hashPassword(password, { N = config.scryptN } = {}) {
  const salt = crypto.randomBytes(SALTLEN);
  const key = await scryptAsync(password, salt, KEYLEN, { N, r: R, p: P, maxmem: maxmem(N, R) });
  return encode(N, R, P, salt, key);
}

function hashPasswordSync(password, { N = config.scryptN } = {}) {
  const salt = crypto.randomBytes(SALTLEN);
  const key = crypto.scryptSync(password, salt, KEYLEN, { N, r: R, p: P, maxmem: maxmem(N, R) });
  return encode(N, R, P, salt, key);
}

async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || password.length === 0 || password.length > MAX_PASSWORD_LENGTH) return false;
  const d = decode(stored);
  if (!d) return false;
  const key = await scryptAsync(password, d.salt, d.key.length, { N: d.N, r: d.r, p: d.p, maxmem: maxmem(d.N, d.r) });
  return key.length === d.key.length && crypto.timingSafeEqual(key, d.key);
}

/** هل التجزئة المخزنة أضعف من المعاملات الحالية؟ */
function needsRehash(stored) {
  const d = decode(stored);
  return !d || d.N < config.scryptN || d.r < R;
}

let dummyHash = null;
/** يستهلك زمناً مماثلاً لتحقق حقيقي حتى لا يكشف التوقيت وجود اسم المستخدم. */
async function dummyVerify(password) {
  if (!dummyHash) dummyHash = hashPasswordSync(crypto.randomBytes(8).toString('hex'));
  await verifyPassword(password, dummyHash);
  return false;
}

const COMMON = new Set([
  '12345678', '123456789', '1234567890', 'password', 'password1', 'qwertyuiop', 'azertyuiop',
  '11111111', '00000000', 'iloveyou', 'motdepasse', 'boussala', 'boussala123', 'admin123',
]);

/** سياسة كلمة المرور للحسابات الجديدة وعند التغيير. تُرجع رسالة خطأ أو null. */
function checkPasswordPolicy(password, { username = '' } = {}) {
  if (typeof password !== 'string') return 'كلمة المرور مطلوبة';
  if (password.length < 8) return 'كلمة المرور قصيرة: 8 أحرف على الأقل';
  if (password.length > 128) return 'كلمة المرور طويلة جدًا: 128 حرفًا كحد أقصى';
  if (/^(.)\1+$/.test(password)) return 'كلمة المرور ضعيفة: حرف واحد مكرر';
  if (COMMON.has(password.toLowerCase())) return 'كلمة المرور شائعة وسهلة التخمين';
  if (username && password.toLowerCase() === String(username).toLowerCase()) return 'كلمة المرور يجب ألا تطابق اسم المستخدم';
  return null;
}

module.exports = {
  hashPassword, hashPasswordSync, verifyPassword, needsRehash, dummyVerify, checkPasswordPolicy,
  MAX_PASSWORD_LENGTH, decode,
};
