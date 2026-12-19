const express = require('express');
const store = require('./store');
const { requireAuth, requireRole } = require('./middleware');
const { asyncH, id, now, publicUser, supervisorOf, studentsOf } = require('./helpers');

const router = express.Router();
router.use(requireAuth);

router.get('/users', asyncH((req, res) => {
  const db = store.load();
  let users = db.users;
  if (req.query.role) users = users.filter((u) => u.role === req.query.role);
  if (req.user.role === 'supervisor' && req.query.mine === '1') {
    const ids = studentsOf(db, req.user.id).map((u) => u.id);
    users = users.filter((u) => ids.includes(u.id));
  }
  res.json(users.map(publicUser));
}));

router.post('/users', requireRole('admin'), asyncH((req, res) => {
  const { username, password, name, role, track } = req.body || {};
  if (!username || !password || !name || !role) {
    return res.status(400).json({ error: 'username, password, name, role حقول مطلوبة' });
  }
  const db = store.load();
  if (db.users.some((u) => u.username === username)) {
    return res.status(409).json({ error: 'اسم المستخدم مستعمل بالفعل' });
  }
  const user = { id: id(), username, password, name, role };
  if (role === 'student') user.track = track === 'startup' ? 'startup' : 'licence';
  db.users.push(user);
  store.save();
  res.status(201).json(publicUser(user));
}));

router.patch('/users/:userId', requireRole('admin'), asyncH((req, res) => {
  const db = store.load();
  const user = db.users.find((u) => u.id === req.params.userId);
  if (!user) return res.status(404).json({ error: 'المستخدم غير موجود' });
  const { name, role, track } = req.body || {};
  if (name) user.name = name;
  if (role) user.role = role;
  if (track && user.role === 'student') user.track = track;
  store.save();
  res.json(publicUser(user));
}));

router.post('/admin/assign', requireRole('admin'), asyncH((req, res) => {
  const { studentId, supervisorId } = req.body || {};
  const db = store.load();
  const student = db.users.find((u) => u.id === studentId && u.role === 'student');
  const supervisor = db.users.find((u) => u.id === supervisorId && u.role === 'supervisor');
  if (!student || !supervisor) return res.status(400).json({ error: 'الطالب أو المشرف غير موجود' });
  db.assignments = db.assignments.filter((a) => a.studentId !== studentId);
  db.assignments.push({ studentId, supervisorId });
  store.save();
  res.json({ ok: true, assignment: { studentId, supervisorId } });
}));

router.get('/dashboard', asyncH((req, res) => {
  const db = store.load();
  const me = req.user;
  const upcoming = (items, dateField, n = 3) => items
    .filter((x) => new Date(x[dateField]) >= new Date())
    .sort((a, b) => new Date(a[dateField]) - new Date(b[dateField])).slice(0, n);
  const unread = (list) => list.filter((m) => m.toId === me.id && !(m.readBy || []).includes(me.id)).length;

  if (me.role === 'student') {
    const chapters = db.chapters.filter((c) => c.studentId === me.id);
    const byStatus = (s) => chapters.filter((c) => c.status === s).length;
    const meetings = db.meetings.filter((m) => m.studentId === me.id && m.status !== 'cancelled');
    const group = me.groupId ? db.groups.find((g) => g.id === me.groupId) : null;
    const tasks = group ? db.groupTasks.filter((t) => t.groupId === group.id) : [];
    const evaluations = db.evaluations.filter((e) => e.studentId === me.id);
    return res.json({
      role: me.role,
      chapters: {
        total: chapters.length, approved: byStatus('approved'), corrections: byStatus('corrections'),
        submitted: byStatus('submitted'), draft: byStatus('draft'),
      },
      upcomingMeetings: upcoming(meetings, 'date'),
      unreadMessages: unread(db.messages),
      pendingDocuments: db.documentRequests.filter((d) => d.studentId === me.id && d.status === 'pending').length,
      groupTasks: { total: tasks.length, done: tasks.filter((t) => t.done).length },
      evaluationsAvg: evaluations.length
        ? Math.round((evaluations.reduce((s, e) => s + e.score, 0) / evaluations.length) * 10) / 10 : null,
      nextEvents: upcoming(db.calendarEvents, 'date'),
    });
  }

  if (me.role === 'supervisor') {
    const students = studentsOf(db, me.id);
    const studentIds = students.map((s) => s.id);
    const chapters = db.chapters.filter((c) => studentIds.includes(c.studentId));
    const meetings = db.meetings.filter((m) => m.supervisorId === me.id && m.status !== 'cancelled');
    return res.json({
      role: me.role,
      students: students.length,
      toReview: chapters.filter((c) => c.status === 'submitted').length,
      correctionsSent: chapters.filter((c) => c.status === 'corrections').length,
      upcomingMeetings: upcoming(meetings, 'date'),
      meetingRequests: meetings.filter((m) => m.status === 'pending').length,
      unreadMessages: unread(db.messages),
      nextEvents: upcoming(db.calendarEvents, 'date'),
    });
  }

  if (me.role === 'admin') {
    const countByRole = (r) => db.users.filter((u) => u.role === r).length;
    return res.json({
      role: me.role,
      users: {
        total: db.users.length, students: countByRole('student'),
        supervisors: countByRole('supervisor'), library: countByRole('library'),
      },
      pendingDocuments: db.documentRequests.filter((d) => d.status === 'pending').length,
      groups: db.groups.length,
      nextEvents: upcoming(db.calendarEvents, 'date'),
    });
  }

  res.json({ role: me.role, references: db.references.length, nextEvents: upcoming(db.calendarEvents, 'date') });
}));

router.get('/notifications', asyncH((req, res) => {
  const db = store.load();
  const me = req.user;
  const items = [];
  const push = (type, text, date, link) => items.push({ id: id(), type, text, date, link });

  db.messages.filter((m) => m.toId === me.id && !(m.readBy || []).includes(me.id))
    .slice(-5).forEach((m) => {
      const from = db.users.find((u) => u.id === m.fromId);
      push('message', `رسالة جديدة من ${from ? from.name : 'مستخدم'}`, m.createdAt, '/messages');
    });

  const myMeetings = db.meetings.filter((m) =>
    (m.studentId === me.id || m.supervisorId === me.id) && m.status !== 'cancelled');
  myMeetings.filter((m) => m.status === 'pending').slice(-3).forEach((m) => {
    push('meeting', `طلب لقاء: ${m.title}`, m.createdAt, '/meetings');
  });
  myMeetings.filter((m) => new Date(m.date) >= new Date()).slice(0, 2).forEach((m) => {
    push('meeting', `لقاء قادم: ${m.title}`, m.date, '/meetings');
  });

  if (me.role === 'student') {
    db.chapters.filter((c) => c.studentId === me.id && ['approved', 'corrections'].includes(c.status))
      .slice(-3).forEach((c) => {
        push('chapter', c.status === 'approved' ? `تم اعتماد: ${c.title}` : `تصحيحات مطلوبة: ${c.title}`, c.updatedAt, '/chapters');
      });
    db.documentRequests.filter((d) => d.studentId === me.id && d.status === 'validated')
      .slice(-3).forEach((d) => {
        const t = db.documentTemplates.find((x) => x.id === d.templateId);
        push('document', `تم تصديق وثيقة: ${t ? t.name : ''}`, d.validatedAt, '/documents');
      });
  }

  if (me.role === 'supervisor') {
    const studentIds = studentsOf(db, me.id).map((s) => s.id);
    db.chapters.filter((c) => studentIds.includes(c.studentId) && c.status === 'submitted')
      .slice(-3).forEach((c) => {
        const s = db.users.find((u) => u.id === c.studentId);
        push('chapter', `فصل بانتظار المراجعة من ${s ? s.name : 'طالب'}`, c.submittedAt, '/chapters');
      });
  }

  if (me.role === 'admin') {
    db.documentRequests.filter((d) => d.status === 'pending').slice(-3).forEach((d) => {
      const s = db.users.find((u) => u.id === d.studentId);
      push('document', `طلب وثيقة بانتظار التصديق من ${s ? s.name : 'طالب'}`, d.createdAt, '/admin');
    });
  }

  db.calendarEvents.filter((e) => new Date(e.date) >= new Date()).slice(0, 3).forEach((e) => {
    push('event', `رزنامة: ${e.title}`, e.date, '/calendar');
  });

  items.sort((a, b) => new Date(b.date) - new Date(a.date));
  res.json(items.slice(0, 15));
}));

router.get('/calendar/events', asyncH((req, res) => {
  const db = store.load();
  const events = [...db.calendarEvents].sort((a, b) => new Date(a.date) - new Date(b.date));
  res.json(events);
}));

router.post('/calendar/events', requireRole('admin'), asyncH((req, res) => {
  const { title, date, description } = req.body || {};
  if (!title || !date) return res.status(400).json({ error: 'العنوان والتاريخ مطلوبان' });
  const db = store.load();
  const event = { id: id(), title, date, description: description || '' };
  db.calendarEvents.push(event);
  store.save();
  res.status(201).json(event);
}));

router.get('/evaluations', asyncH((req, res) => {
  const db = store.load();
  let list = db.evaluations;
  if (req.user.role === 'student') list = list.filter((e) => e.studentId === req.user.id);
  else if (req.user.role === 'supervisor') list = list.filter((e) => e.supervisorId === req.user.id);
  else if (req.user.role !== 'admin') list = [];
  res.json(list.map((e) => ({
    ...e,
    studentName: (db.users.find((u) => u.id === e.studentId) || {}).name,
    supervisorName: (db.users.find((u) => u.id === e.supervisorId) || {}).name,
  })));
}));

router.post('/evaluations', requireRole('supervisor'), asyncH((req, res) => {
  const { studentId, score, comment, period } = req.body || {};
  const db = store.load();
  const allowed = db.assignments.some((a) => a.studentId === studentId && a.supervisorId === req.user.id);
  if (!allowed) return res.status(403).json({ error: 'هذا الطالب ليس ضمن إشرافك' });
  if (typeof score !== 'number' || score < 0 || score > 20) {
    return res.status(400).json({ error: 'النقاط يجب أن تكون بين 0 و20' });
  }
  const evaluation = {
    id: id(), studentId, supervisorId: req.user.id, score,
    comment: comment || '', period: period || '', createdAt: now(),
  };
  db.evaluations.push(evaluation);
  store.save();
  res.status(201).json(evaluation);
}));

module.exports = router;
