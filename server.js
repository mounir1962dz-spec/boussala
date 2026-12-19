const path = require('path');
const express = require('express');
const store = require('./src/store');
const authRoutes = require('./src/auth');
const coreRoutes = require('./src/routes-core');
const academicRoutes = require('./src/routes-academic');
const toolsRoutes = require('./src/routes-tools');

function createApp() {
  store.load();
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (req, res) => res.json({ ok: true, service: 'BOUSSALA API' }));
  app.use('/api/auth', authRoutes);
  app.use('/api', coreRoutes);
  app.use('/api', academicRoutes);
  app.use('/api', toolsRoutes);

  app.use('/api', (req, res) => res.status(404).json({ error: 'نقطة النهاية غير موجودة' }));

  app.use(express.static(path.join(__dirname, 'public')));
  app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: 'خطأ داخلي في الخادم' });
  });

  return app;
}

if (require.main === module) {
  const app = createApp();
  const port = process.env.PORT || 3000;
  app.listen(port, () => {
    console.log(`BOUSSALA running at http://localhost:${port}`);
  });
}

module.exports = { createApp };
