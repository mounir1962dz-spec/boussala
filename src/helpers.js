'use strict';
const crypto = require('crypto');

const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();

/** المستخدم كما يراه نفسه أو الإدارة: بلا أي أثر لكلمة المرور. */
function publicUser(u) {
  if (!u) return null;
  // eslint-disable-next-line no-unused-vars
  const { password, passwordHash, ...rest } = u;
  return rest;
}

/** ما يراه الآخرون: لا اسم مستخدم ولا مسار ولا حالة حساب. */
function minimalUser(u) {
  if (!u) return null;
  const out = { id: u.id, name: u.name, role: u.role };
  if (u.title) out.title = u.title;
  return out;
}

const nameOf = (db, userId) => (db.users.find((u) => u.id === userId) || {}).name || '';

module.exports = { id, now, publicUser, minimalUser, nameOf };
