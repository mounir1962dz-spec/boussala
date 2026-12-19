const crypto = require('crypto');

const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const asyncH = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function publicUser(u) {
  if (!u) return null;
  const { password, ...rest } = u;
  return rest;
}

function supervisorOf(db, studentId) {
  const a = db.assignments.find((x) => x.studentId === studentId);
  return a ? db.users.find((u) => u.id === a.supervisorId) : null;
}

function studentsOf(db, supervisorId) {
  return db.assignments.filter((x) => x.supervisorId === supervisorId)
    .map((x) => db.users.find((u) => u.id === x.studentId)).filter(Boolean);
}

function canAccessStudent(db, user, studentId) {
  if (user.role === 'admin') return true;
  if (user.role === 'student') return user.id === studentId;
  if (user.role === 'supervisor') {
    return db.assignments.some((a) => a.studentId === studentId && a.supervisorId === user.id);
  }
  return false;
}

function groupOf(db, user) {
  if (user.role !== 'student' || !user.groupId) return null;
  return db.groups.find((g) => g.id === user.groupId) || null;
}

function inGroup(db, user, group) {
  if (!group) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'supervisor') return group.supervisorId === user.id;
  if (user.role === 'student') return group.studentIds.includes(user.id);
  return false;
}

module.exports = { id, now, asyncH, publicUser, supervisorOf, studentsOf, canAccessStudent, groupOf, inGroup };
