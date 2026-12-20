'use strict';
/**
 * قواعد الصلاحيات على مستوى المورد (من يحق له رؤية/مراسلة/تعديل ماذا).
 * دوال نقية تعتمد على db فقط، فتُختبر دون خادم.
 */

const findUser = (db, id) => db.users.find((u) => u.id === id) || null;

function isAssigned(db, studentId, supervisorId) {
  return db.assignments.some((a) => a.studentId === studentId && a.supervisorId === supervisorId);
}

function supervisorOf(db, studentId) {
  const a = db.assignments.find((x) => x.studentId === studentId);
  return a ? findUser(db, a.supervisorId) : null;
}

function studentsOf(db, supervisorId) {
  return db.assignments.filter((x) => x.supervisorId === supervisorId)
    .map((x) => findUser(db, x.studentId)).filter(Boolean);
}

function canAccessStudent(db, user, studentId) {
  if (user.role === 'admin') return true;
  if (user.role === 'student') return user.id === studentId;
  if (user.role === 'supervisor') return isAssigned(db, studentId, user.id);
  return false;
}

function inGroup(db, user, group) {
  if (!group) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'supervisor') return group.supervisorId === user.id;
  if (user.role === 'student') return group.studentIds.includes(user.id);
  return false;
}

function groupsOfStudent(db, studentId) {
  return db.groups.filter((g) => g.studentIds.includes(studentId));
}

/** المراسلة مسموحة فقط ضمن علاقة إشراف قائمة أو فوج عمل مشترك. */
function canMessage(db, a, b) {
  if (!a || !b || a.id === b.id) return false;
  const [student, supervisor] = a.role === 'student' && b.role === 'supervisor' ? [a, b]
    : a.role === 'supervisor' && b.role === 'student' ? [b, a] : [null, null];
  if (student) {
    return isAssigned(db, student.id, supervisor.id)
      || db.groups.some((g) => g.supervisorId === supervisor.id && g.studentIds.includes(student.id));
  }
  if (a.role === 'student' && b.role === 'student') {
    return db.groups.some((g) => g.studentIds.includes(a.id) && g.studentIds.includes(b.id));
  }
  return false;
}

/** قائمة من يحق للمستخدم مراسلتهم أو جدولة لقاء معهم. */
function contactsOf(db, user) {
  return db.users.filter((u) => u.id !== user.id && !u.disabled && canMessage(db, user, u));
}

module.exports = {
  findUser, isAssigned, supervisorOf, studentsOf, canAccessStudent, inGroup, groupsOfStudent, canMessage, contactsOf,
};
