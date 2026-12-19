const express = require('express');
const crypto = require('crypto');
const store = require('./store');
const { requireAuth } = require('./middleware');
const { asyncH, publicUser, now } = require('./helpers');

const router = express.Router();

router.post('/login', asyncH((req, res) => {
  const { username, password } = req.body || {};
  const db = store.load();
  const user = db.users.find((u) => u.username === username && u.password === password);
  if (!user) return res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
  const token = crypto.randomBytes(24).toString('hex');
  db.sessions[token] = { userId: user.id, createdAt: now() };
  store.save();
  res.json({ token, user: publicUser(user) });
}));

router.post('/logout', requireAuth, asyncH((req, res) => {
  const db = store.load();
  delete db.sessions[req.token];
  store.save();
  res.json({ ok: true });
}));

router.get('/me', requireAuth, asyncH((req, res) => {
  res.json({ user: publicUser(req.user) });
}));

module.exports = router;
