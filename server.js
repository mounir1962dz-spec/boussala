'use strict';
const path = require('path');
const express = require('express');
const config = require('./src/config');
const store = require('./src/store');
const { securityHeaders, rateLimit } = require('./src/security');
const { errorHandler, notFoundApi } = require('./src/errors');
const sessions = require('./src/sessions');
const publicRoutes = require('./src/routes-public');
const authRoutes = require('./src/auth');
const coreRoutes = require('./src/routes-core');
const academicRoutes = require('./src/routes-academic');
const toolsRoutes = require('./src/routes-tools');

function accessLog(req, res, next) {
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    // نسجّل المسار دون سلسلة الاستعلام، ودون أي ترويسة أو جسم.
    console.log(`${new Date().toISOString()} ${req.ip} ${req.method} ${req.path} ${res.statusCode} ${ms.toFixed(1)}ms${req.user ? ` u=${req.user.id}` : ''}`);
  });
  next();
}

function createApp() {
  const db = store.load();
  if (sessions.purgeExpired(db)) store.save();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  if (config.accessLog) app.use(accessLog);
  app.use(securityHeaders);

  app.use('/api', rateLimit({ windowMs: 60 * 1000, max: config.limits.apiPerMinute }));
  // حدّ كبير لمسار الرسائل وحده (يحمل الصوت)، وصغير لبقية المسارات.
  app.use('/api/messages', express.json({ limit: config.limits.messageBytes }));
  app.use('/api', express.json({ limit: config.limits.jsonBytes }));

  app.use('/api', publicRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api', coreRoutes);
  app.use('/api', academicRoutes);
  app.use('/api', toolsRoutes);
  app.use('/api', notFoundApi);

  const publicDir = path.join(__dirname, 'public');
  app.use(express.static(publicDir, { dotfiles: 'ignore', index: false, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
  // مسارات الواجهة (SPA). الملفات ذات الامتداد المفقودة تعطي 404 حقيقياً بدل صفحة HTML.
  app.get('*', (req, res, next) => {
    if (path.extname(req.path)) return next();
    return res.sendFile(path.join(publicDir, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } });
  });

  app.use(errorHandler);
  return app;
}

if (require.main === module) {
  const app = createApp();
  store.takeNotices().forEach((n) => console.log(`[boussala] ${n}`));
  const server = app.listen(config.port, () => {
    console.log(`BOUSSALA running at http://localhost:${config.port} (${config.nodeEnv})`);
    if (config.isProd && !config.session.cookieSecure) {
      console.warn('[boussala] تحذير: BOUSSALA_COOKIE_SECURE=0 في الإنتاج. استعمل HTTPS خلف وكيل عكسي.');
    }
  });
  const shutdown = (signal) => {
    console.log(`[boussala] ${signal}: إغلاق هادئ...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

module.exports = { createApp };
