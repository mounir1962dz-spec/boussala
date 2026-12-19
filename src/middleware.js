const store = require('./store');

function extractToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7);
  return req.query.token || '';
}

function requireAuth(req, res, next) {
  const token = extractToken(req);
  const db = store.load();
  const session = token && db.sessions[token];
  if (!session) return res.status(401).json({ error: 'يجب تسجيل الدخول أولًا' });
  const user = db.users.find((u) => u.id === session.userId);
  if (!user) return res.status(401).json({ error: 'يجب تسجيل الدخول أولًا' });
  req.user = user;
  req.token = token;
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'صلاحية غير كافية لهذه العملية' });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole };
