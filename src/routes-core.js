'use strict';
const express = require('express');
const store = require('./store');
const { requireAuth, requireRole } = require('./middleware');
const { asyncH, badRequest, conflict, notFound, forbidden } = require('./errors');
const { id, now, publicUser, minimalUser } = require('./helpers');
const { validate, str, num, bool, oneOf, isoDate, id: idRule } = require('./validate');
const passwords = require('./passwords');
const sessions = require('./sessions');
const policy = require('./policy');
const { audit, who } = require('./audit');
const { buildDashboard } = require('./services/dashboard');
const { buildNotifications } = require('./services/notifications');

const router = express.Router();
router.use(requireAuth);

const ROLES = ['student', 'supervisor', 'admin', 'library'];
const TRACKS = ['licence', 'startup'];

/* ------------------------------ المستخدمون ------------------------------ */

router.get('/users', asyncH((req, res) => {
  const q = validate(req.query, { role: oneOf(ROLES, { label: 'الدور' }), mine: oneOf(['1'], { label: 'mine' }) });
  const db = store.load();
  if (req.user.role === 'admin') {
    return res.json(db.users.filter((u) => !q.role || u.role === q.role).map(publicUser));
  }
  // غير الإدارة: لا يرون إلا من تربطهم بهم علاقة إشراف أو فوج، وبحقول أدنى.
  let visible = policy.contactsOf(db, req.user);
  if (req.user.role === 'supervisor' && q.mine === '1') visible = policy.studentsOf(db, req.user.id);
  return res.json(visible.filter((u) => !q.role || u.role === q.role).map(minimalUser));
}));

router.post('/users', requireRole('admin'), asyncH((req, res) => {
  const body = validate(req.body, {
    username: str({ label: 'اسم المستخدم', required: true, min: 3, max: 32, lower: true, pattern: /^[a-z0-9._-]+$/, patternMessage: 'اسم المستخدم: أحرف لاتينية صغيرة وأرقام و . _ - فقط' }),
    password: str({ label: 'كلمة المرور', required: true, max: 128, trim: false }),
    name: str({ label: 'الاسم الكامل', required: true, max: 100 }),
    role: oneOf(ROLES, { label: 'الدور', required: true }),
    track: oneOf(TRACKS, { label: 'المسار' }),
    title: str({ label: 'الصفة', max: 100 }),
  });
  const weak = passwords.checkPasswordPolicy(body.password, { username: body.username });
  if (weak) throw badRequest(weak);
  const db = store.load();
  if (db.users.some((u) => u.username.toLowerCase() === body.username)) throw conflict('اسم المستخدم مستعمل بالفعل');

  const user = {
    id: id(), username: body.username, name: body.name, role: body.role,
    passwordHash: passwords.hashPasswordSync(body.password), mustChangePassword: true,
  };
  if (body.role === 'student') user.track = body.track || 'licence';
  if (body.role === 'supervisor' && body.title) user.title = body.title;
  db.users.push(user);
  store.save();
  audit('user_created', { ...who(req), targetId: user.id, role: user.role });
  res.status(201).json(publicUser(user));
}));

function hasDependents(db, userId) {
  return db.assignments.some((a) => a.studentId === userId || a.supervisorId === userId)
    || db.groups.some((g) => g.studentIds.includes(userId) || g.supervisorId === userId)
    || db.chapters.some((c) => c.studentId === userId)
    || db.meetings.some((m) => m.studentId === userId || m.supervisorId === userId)
    || db.evaluations.some((e) => e.studentId === userId || e.supervisorId === userId);
}

router.patch('/users/:userId', requireRole('admin'), asyncH((req, res) => {
  const body = validate(req.body, {
    name: str({ label: 'الاسم', max: 100 }),
    role: oneOf(ROLES, { label: 'الدور' }),
    track: oneOf(TRACKS, { label: 'المسار' }),
    title: str({ label: 'الصفة', max: 100 }),
    disabled: bool({ label: 'تعطيل الحساب' }),
  });
  const db = store.load();
  const user = db.users.find((u) => u.id === req.params.userId);
  if (!user) throw notFound('المستخدم غير موجود');
  const self = user.id === req.user.id;

  if (body.name) user.name = body.name;
  if (body.title !== undefined && user.role === 'supervisor') user.title = body.title;
  if (body.role && body.role !== user.role) {
    if (self) throw forbidden('لا يمكنك تغيير دورك الخاص');
    if (hasDependents(db, user.id)) throw conflict('لا يمكن تغيير دور مستخدم لديه بيانات مرتبطة (إشراف، فصول، لقاءات...)');
    user.role = body.role;
    if (user.role === 'student') user.track = user.track || 'licence'; else delete user.track;
    audit('user_role_changed', { ...who(req), targetId: user.id, role: user.role });
  }
  if (body.track && user.role === 'student') user.track = body.track;
  if (body.disabled !== undefined && Boolean(user.disabled) !== body.disabled) {
    if (self) throw forbidden('لا يمكنك تعطيل حسابك الخاص');
    if (body.disabled) {
      user.disabled = true;
      sessions.revokeAllForUser(db, user.id);
    } else {
      delete user.disabled;
    }
    audit(body.disabled ? 'user_disabled' : 'user_enabled', { ...who(req), targetId: user.id });
  }
  store.save();
  res.json(publicUser(user));
}));

router.post('/users/:userId/reset-password', requireRole('admin'), asyncH((req, res) => {
  const { password } = validate(req.body, { password: str({ label: 'كلمة المرور الجديدة', required: true, max: 128, trim: false }) });
  const db = store.load();
  const user = db.users.find((u) => u.id === req.params.userId);
  if (!user) throw notFound('المستخدم غير موجود');
  const weak = passwords.checkPasswordPolicy(password, { username: user.username });
  if (weak) throw badRequest(weak);
  user.passwordHash = passwords.hashPasswordSync(password);
  user.mustChangePassword = true;
  sessions.revokeAllForUser(db, user.id, user.id === req.user.id ? req.sessionKey : undefined);
  store.save();
  audit('password_reset_by_admin', { ...who(req), targetId: user.id });
  res.json({ ok: true });
}));

router.post('/admin/assign', requireRole('admin'), asyncH((req, res) => {
  const { studentId, supervisorId } = validate(req.body, {
    studentId: idRule({ label: 'الطالب', required: true }),
    supervisorId: idRule({ label: 'المشرف', required: true }),
  });
  const db = store.load();
  const student = db.users.find((u) => u.id === studentId && u.role === 'student');
  const supervisor = db.users.find((u) => u.id === supervisorId && u.role === 'supervisor' && !u.disabled);
  if (!student || !supervisor) throw badRequest('الطالب أو المشرف غير موجود');
  db.assignments = db.assignments.filter((a) => a.studentId !== studentId);
  db.assignments.push({ studentId, supervisorId });
  store.save();
  audit('supervisor_assigned', { ...who(req), studentId, supervisorId });
  res.json({ ok: true, assignment: { studentId, supervisorId } });
}));

/* ------------------------------ لوحة المتابعة والتنبيهات ------------------------------ */

router.get('/dashboard', asyncH((req, res) => {
  res.json(buildDashboard(store.load(), req.user));
}));

router.get('/notifications', asyncH((req, res) => {
  res.json(buildNotifications(store.load(), req.user));
}));

/* ------------------------------ الرزنامة ------------------------------ */

router.get('/calendar/events', asyncH((req, res) => {
  const events = [...store.load().calendarEvents].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  res.json(events);
}));

router.post('/calendar/events', requireRole('admin'), asyncH((req, res) => {
  const body = validate(req.body, {
    title: str({ label: 'العنوان', required: true, max: 150 }),
    date: isoDate({ label: 'التاريخ', required: true }),
    description: str({ label: 'الوصف', max: 1000, multiline: true }),
  });
  const db = store.load();
  const event = { id: id(), title: body.title, date: body.date, description: body.description || '' };
  db.calendarEvents.push(event);
  store.save();
  audit('calendar_event_created', { ...who(req), eventId: event.id });
  res.status(201).json(event);
}));

router.delete('/calendar/events/:eventId', requireRole('admin'), asyncH((req, res) => {
  const db = store.load();
  const before = db.calendarEvents.length;
  db.calendarEvents = db.calendarEvents.filter((e) => e.id !== req.params.eventId);
  if (db.calendarEvents.length === before) throw notFound('الحدث غير موجود');
  store.save();
  audit('calendar_event_deleted', { ...who(req), eventId: req.params.eventId });
  res.json({ ok: true });
}));

/* ------------------------------ التقييمات ------------------------------ */

router.get('/evaluations', asyncH((req, res) => {
  const db = store.load();
  let list = db.evaluations;
  if (req.user.role === 'student') list = list.filter((e) => e.studentId === req.user.id);
  else if (req.user.role === 'supervisor') list = list.filter((e) => e.supervisorId === req.user.id);
  else if (req.user.role !== 'admin') list = [];
  list = [...list].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  res.json(list.map((e) => ({
    ...e,
    studentName: (db.users.find((u) => u.id === e.studentId) || {}).name,
    supervisorName: (db.users.find((u) => u.id === e.supervisorId) || {}).name,
  })));
}));

router.post('/evaluations', requireRole('supervisor'), asyncH((req, res) => {
  const body = validate(req.body, {
    studentId: idRule({ label: 'الطالب', required: true }),
    score: num({ label: 'النقاط', required: true, min: 0, max: 20 }),
    period: str({ label: 'الفترة', max: 60 }),
    comment: str({ label: 'التعليق', max: 2000, multiline: true }),
  });
  const db = store.load();
  if (!policy.isAssigned(db, body.studentId, req.user.id)) throw forbidden('هذا الطالب ليس ضمن إشرافك');
  const evaluation = {
    id: id(), studentId: body.studentId, supervisorId: req.user.id, score: body.score,
    comment: body.comment || '', period: body.period || '', createdAt: now(),
  };
  db.evaluations.push(evaluation);
  store.save();
  res.status(201).json(evaluation);
}));

module.exports = router;
