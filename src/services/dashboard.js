'use strict';
const { studentsOf } = require('../policy');

const average = (list) => (list.length ? Math.round((list.reduce((s, e) => s + e.score, 0) / list.length) * 10) / 10 : null);

function upcoming(items, field, n = 3) {
  const nowMs = Date.now();
  return items.filter((x) => Date.parse(x[field]) >= nowMs)
    .sort((a, b) => Date.parse(a[field]) - Date.parse(b[field])).slice(0, n);
}

const unreadCount = (db, me) => db.messages.filter((m) => m.toId === me.id && !(m.readBy || []).includes(me.id)).length;

function studentDashboard(db, me) {
  const chapters = db.chapters.filter((c) => c.studentId === me.id);
  const byStatus = (s) => chapters.filter((c) => c.status === s).length;
  const meetings = db.meetings.filter((m) => m.studentId === me.id && m.status !== 'cancelled');
  const group = me.groupId ? db.groups.find((g) => g.id === me.groupId) : null;
  const tasks = group ? db.groupTasks.filter((t) => t.groupId === group.id) : [];
  return {
    role: me.role,
    chapters: {
      total: chapters.length, approved: byStatus('approved'), corrections: byStatus('corrections'),
      submitted: byStatus('submitted'), draft: byStatus('draft'),
    },
    upcomingMeetings: upcoming(meetings, 'date'),
    unreadMessages: unreadCount(db, me),
    pendingDocuments: db.documentRequests.filter((d) => d.studentId === me.id && d.status === 'pending').length,
    groupTasks: { total: tasks.length, done: tasks.filter((t) => t.done).length },
    evaluationsAvg: average(db.evaluations.filter((e) => e.studentId === me.id)),
    nextEvents: upcoming(db.calendarEvents, 'date'),
  };
}

function supervisorDashboard(db, me) {
  const students = studentsOf(db, me.id);
  const ids = new Set(students.map((s) => s.id));
  const chapters = db.chapters.filter((c) => ids.has(c.studentId));
  const meetings = db.meetings.filter((m) => m.supervisorId === me.id && m.status !== 'cancelled');
  return {
    role: me.role,
    students: students.length,
    toReview: chapters.filter((c) => c.status === 'submitted').length,
    correctionsSent: chapters.filter((c) => c.status === 'corrections').length,
    upcomingMeetings: upcoming(meetings, 'date'),
    // الطلبات التي تنتظر تأكيد هذا المشرف (أنشأها الطالب).
    meetingRequests: meetings.filter((m) => m.status === 'pending' && m.createdBy !== me.id).length,
    unreadMessages: unreadCount(db, me),
    nextEvents: upcoming(db.calendarEvents, 'date'),
  };
}

function adminDashboard(db, me) {
  const countByRole = (r) => db.users.filter((u) => u.role === r).length;
  return {
    role: me.role,
    users: {
      total: db.users.length, students: countByRole('student'),
      supervisors: countByRole('supervisor'), library: countByRole('library'),
    },
    pendingDocuments: db.documentRequests.filter((d) => d.status === 'pending').length,
    groups: db.groups.length,
    nextEvents: upcoming(db.calendarEvents, 'date'),
  };
}

function buildDashboard(db, me) {
  if (me.role === 'student') return studentDashboard(db, me);
  if (me.role === 'supervisor') return supervisorDashboard(db, me);
  if (me.role === 'admin') return adminDashboard(db, me);
  return { role: me.role, references: db.references.length, nextEvents: upcoming(db.calendarEvents, 'date') };
}

module.exports = { buildDashboard, upcoming };
