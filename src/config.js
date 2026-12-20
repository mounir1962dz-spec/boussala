'use strict';
/**
 * إعدادات التطبيق — مصدرها الوحيد متغيرات البيئة.
 * لا توجد هنا أسرار ولا كلمات مرور افتراضية: انظر .env.example.
 */
const path = require('path');

const env = process.env;
const flag = (value, fallback) => (value === undefined || value === '' ? fallback : /^(1|true|yes|on)$/i.test(value));
const int = (value, fallback) => {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

const nodeEnv = env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';
const isTest = nodeEnv === 'test';

function parseTrustProxy(value) {
  if (value === undefined || value === '') return false;
  if (/^\d+$/.test(value)) return Number(value);
  if (/^(true|yes|on)$/i.test(value)) return 1;
  if (/^(false|no|off)$/i.test(value)) return false;
  return value; // مثل: loopback أو قائمة شبكات
}

const dataDir = env.BOUSSALA_DATA_DIR || path.join(__dirname, '..', 'data');

const config = Object.freeze({
  nodeEnv,
  isProd,
  isTest,
  port: int(env.PORT, 3000),
  dataDir,
  uploadDir: path.join(dataDir, 'uploads'),
  backupDir: path.join(dataDir, 'backups'),
  trustProxy: parseTrustProxy(env.BOUSSALA_TRUST_PROXY),

  // بذر البيانات التجريبية: مسموح افتراضياً خارج الإنتاج فقط.
  demoSeed: flag(env.BOUSSALA_DEMO_SEED, !isProd),
  demoPassword: env.BOUSSALA_DEMO_PASSWORD || '',
  adminUsername: (env.BOUSSALA_ADMIN_USERNAME || 'admin').toLowerCase(),
  adminPassword: env.BOUSSALA_ADMIN_PASSWORD || '',

  session: Object.freeze({
    cookieName: 'boussala_sid',
    idleMs: int(env.BOUSSALA_SESSION_IDLE_MIN, 120) * 60 * 1000,
    absoluteMs: int(env.BOUSSALA_SESSION_MAX_HOURS, 12) * 60 * 60 * 1000,
    maxPerUser: 10,
    cookieSecure: flag(env.BOUSSALA_COOKIE_SECURE, isProd),
  }),

  // مفتاح scrypt: 2^15 يكلّف ~32MB وبضع عشرات الميلي ثانية لكل تحقق.
  scryptN: int(env.BOUSSALA_SCRYPT_N, 32768),

  limits: Object.freeze({
    loginWindowMs: int(env.BOUSSALA_LOGIN_WINDOW_MIN, 15) * 60 * 1000,
    loginMaxFailsPerAccount: int(env.BOUSSALA_LOGIN_MAX_FAILS, 5),
    loginMaxFailsPerIp: int(env.BOUSSALA_LOGIN_MAX_FAILS_IP, 30),
    apiPerMinute: int(env.BOUSSALA_API_PER_MIN, 600),
    messagesPerMinute: int(env.BOUSSALA_MESSAGES_PER_MIN, 40),
    verifyPerMinute: int(env.BOUSSALA_VERIFY_PER_MIN, 30),
    jsonBytes: '256kb',
    messageBytes: '5mb', // يشمل تسجيلاً صوتياً بترميز Base64
    audioMaxBytes: 3 * 1024 * 1024,
  }),

  backups: Object.freeze({
    intervalMs: int(env.BOUSSALA_BACKUP_INTERVAL_HOURS, 6) * 60 * 60 * 1000,
    keep: int(env.BOUSSALA_BACKUP_KEEP, 14),
  }),

  accessLog: flag(env.BOUSSALA_ACCESS_LOG, !isTest),
});

module.exports = config;
