const express = require('express');
const fs = require('fs');
const path = require('path');
const store = require('./store');
const { requireAuth, requireRole } = require('./middleware');
const { id, now, asyncH, publicUser, canAccessStudent, inGroup, studentsOf } = require('./helpers');

const router = express.Router();
router.use(requireAuth);

function withNames(db, message) {
  const from = db.users.find((u) => u.id === message.fromId);
  const to = db.users.find((u) => u.id === message.toId);
  return {
    ...message,
    fromName: from ? from.name : '',
    toName: to ? to.name : '',
    audioUrl: message.audio ? `/api/messages/${message.id}/audio` : null,
  };
}

router.get('/messages', asyncH((req, res) => {
  const db = store.load();
  const other = req.query.with;
  if (!other) return res.status(400).json({ error: 'المعامل with مطلوب' });
  const list = db.messages.filter((m) =>
    (m.fromId === req.user.id && m.toId === other) || (m.fromId === other && m.toId === req.user.id))
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  res.json(list.map((m) => withNames(db, m)));
}));

router.post('/messages', asyncH((req, res) => {
  const { to, text, audio } = req.body || {};
  const db = store.load();
  const recipient = db.users.find((u) => u.id === to);
  if (!recipient) return res.status(404).json({ error: 'المستقبل غير موجود' });
  if (!text && !(audio && audio.data)) return res.status(400).json({ error: 'نص أو تسجيل صوتي مطلوب' });
  const message = {
    id: id(), fromId: req.user.id, toId: to,
    text: text || '', createdAt: now(), readBy: [],
  };
  if (audio && audio.data) {
    const ext = (audio.mime || '').includes('ogg') ? 'ogg'
      : (audio.mime || '').includes('mpeg') ? 'mp3' : 'webm';
    const file = `${message.id}.${ext}`;
    fs.writeFileSync(path.join(store.UPLOAD_DIR, file), Buffer.from(audio.data, 'base64'));
    message.audio = { file, mime: audio.mime || `audio/${ext}`, duration: audio.duration || 0 };
  }
  db.messages.push(message);
  store.save();
  res.status(201).json(withNames(db, message));
}));

router.get('/messages/:messageId/audio', asyncH((req, res) => {
  const db = store.load();
  const message = db.messages.find((m) => m.id === req.params.messageId);
  if (!message || !message.audio) return res.status(404).json({ error: 'الملف الصوتي غير موجود' });
  if (![message.fromId, message.toId].includes(req.user.id) && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'صلاحية غير كافية' });
  }
  const file = path.join(store.UPLOAD_DIR, message.audio.file);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'الملف الصوتي غير موجود' });
  res.setHeader('Content-Type', message.audio.mime);
  fs.createReadStream(file).pipe(res);
}));

router.post('/messages/read', asyncH((req, res) => {
  const { with: other } = req.body || {};
  const db = store.load();
  db.messages.forEach((m) => {
    if (m.fromId === other && m.toId === req.user.id && !(m.readBy || []).includes(req.user.id)) {
      m.readBy = [...(m.readBy || []), req.user.id];
    }
  });
  store.save();
  res.json({ ok: true });
}));

router.get('/meetings', asyncH((req, res) => {
  const db = store.load();
  let list = db.meetings;
  if (req.user.role === 'student') list = list.filter((m) => m.studentId === req.user.id);
  else if (req.user.role === 'supervisor') list = list.filter((m) => m.supervisorId === req.user.id);
  else if (req.user.role !== 'admin') list = [];
  list = [...list].sort((a, b) => new Date(a.date) - new Date(b.date));
  res.json(list.map((m) => ({
    ...m,
    studentName: (db.users.find((u) => u.id === m.studentId) || {}).name,
    supervisorName: (db.users.find((u) => u.id === m.supervisorId) || {}).name,
  })));
}));

router.post('/meetings', requireRole('student', 'supervisor'), asyncH((req, res) => {
  const { with: otherId, title, date, mode, location } = req.body || {};
  if (!otherId || !title || !date) return res.status(400).json({ error: 'المحاور والعنوان والتاريخ مطلوبة' });
  const db = store.load();
  const other = db.users.find((u) => u.id === otherId);
  if (!other) return res.status(404).json({ error: 'المستخدم غير موجود' });
  const meeting = {
    id: id(), title, date, mode: mode || 'حضوري', location: location || '',
    status: 'pending', createdBy: req.user.id, createdAt: now(),
    studentId: req.user.role === 'student' ? req.user.id : other.id,
    supervisorId: req.user.role === 'supervisor' ? req.user.id : other.id,
  };
  if (meeting.studentId === meeting.supervisorId) return res.status(400).json({ error: 'محاور غير صحيح' });
  db.meetings.push(meeting);
  store.save();
  res.status(201).json(meeting);
}));

router.patch('/meetings/:meetingId', asyncH((req, res) => {
  const { action } = req.body || {};
  const db = store.load();
  const meeting = db.meetings.find((m) => m.id === req.params.meetingId);
  if (!meeting) return res.status(404).json({ error: 'اللقاء غير موجود' });
  const participant = [meeting.studentId, meeting.supervisorId].includes(req.user.id) || req.user.role === 'admin';
  if (!participant) return res.status(403).json({ error: 'صلاحية غير كافية' });
  if (action === 'confirm' && meeting.status === 'pending' && req.user.id !== meeting.createdBy) {
    meeting.status = 'confirmed';
  } else if (action === 'cancel') {
    meeting.status = 'cancelled';
  } else {
    return res.status(400).json({ error: 'عملية غير مسموحة على هذا اللقاء' });
  }
  store.save();
  res.json(meeting);
}));

router.get('/chapters', asyncH((req, res) => {
  const db = store.load();
  let list = db.chapters;
  if (req.user.role === 'student') list = list.filter((c) => c.studentId === req.user.id);
  else if (req.user.role === 'supervisor') {
    const ids = studentsOf(db, req.user.id).map((s) => s.id);
    list = list.filter((c) => ids.includes(c.studentId));
  } else if (req.user.role !== 'admin') list = [];
  list = [...list].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  res.json(list.map((c) => ({
    ...c,
    studentName: (db.users.find((u) => u.id === c.studentId) || {}).name,
  })));
}));

router.post('/chapters', requireRole('student'), asyncH((req, res) => {
  const { title, content } = req.body || {};
  if (!title) return res.status(400).json({ error: 'عنوان الفصل مطلوب' });
  const db = store.load();
  const chapter = {
    id: id(), studentId: req.user.id, title, content: content || '',
    status: 'draft', version: 1, feedback: '',
    createdAt: now(), updatedAt: now(), submittedAt: null,
  };
  db.chapters.push(chapter);
  store.save();
  res.status(201).json(chapter);
}));

router.post('/chapters/:chapterId/submit', requireRole('student'), asyncH((req, res) => {
  const db = store.load();
  const chapter = db.chapters.find((c) => c.id === req.params.chapterId && c.studentId === req.user.id);
  if (!chapter) return res.status(404).json({ error: 'الفصل غير موجود' });
  if (!['draft', 'corrections'].includes(chapter.status)) {
    return res.status(400).json({ error: 'لا يمكن إيداع فصل في هذه الحالة' });
  }
  if (chapter.status === 'corrections') chapter.version += 1;
  chapter.status = 'submitted';
  chapter.submittedAt = now();
  chapter.updatedAt = now();
  store.save();
  res.json(chapter);
}));

router.post('/chapters/:chapterId/review', requireRole('supervisor'), asyncH((req, res) => {
  const { status, feedback } = req.body || {};
  if (!['approved', 'corrections'].includes(status)) {
    return res.status(400).json({ error: 'الحالة يجب أن تكون approved أو corrections' });
  }
  const db = store.load();
  const chapter = db.chapters.find((c) => c.id === req.params.chapterId);
  if (!chapter) return res.status(404).json({ error: 'الفصل غير موجود' });
  if (!canAccessStudent(db, req.user, chapter.studentId)) {
    return res.status(403).json({ error: 'هذا الفصل ليس ضمن إشرافك' });
  }
  if (chapter.status !== 'submitted') return res.status(400).json({ error: 'الفصل غير مودع بعد' });
  chapter.status = status;
  chapter.feedback = feedback || '';
  chapter.updatedAt = now();
  store.save();
  res.json(chapter);
}));

router.get('/groups', asyncH((req, res) => {
  const db = store.load();
  let list = db.groups;
  if (req.user.role === 'student') list = list.filter((g) => g.studentIds.includes(req.user.id));
  else if (req.user.role === 'supervisor') list = list.filter((g) => g.supervisorId === req.user.id);
  else if (req.user.role !== 'admin') list = [];
  res.json(list.map((g) => ({
    ...g,
    members: g.studentIds.map((sid) => publicUser(db.users.find((u) => u.id === sid))).filter(Boolean),
    supervisorName: (db.users.find((u) => u.id === g.supervisorId) || {}).name,
  })));
}));

router.post('/groups', requireRole('admin'), asyncH((req, res) => {
  const { name, topic, studentIds, supervisorId } = req.body || {};
  if (!name || !Array.isArray(studentIds) || studentIds.length < 2 || !supervisorId) {
    return res.status(400).json({ error: 'الاسم والمشرف وعضوان على الأقل في الفوج مطلوبون' });
  }
  const db = store.load();
  const group = { id: id(), name, topic: topic || '', studentIds, supervisorId, createdAt: now() };
  db.groups.push(group);
  studentIds.forEach((sid) => {
    const u = db.users.find((x) => x.id === sid);
    if (u) u.groupId = group.id;
  });
  store.save();
  res.status(201).json(group);
}));

router.get('/groups/:groupId', asyncH((req, res) => {
  const db = store.load();
  const group = db.groups.find((g) => g.id === req.params.groupId);
  if (!group) return res.status(404).json({ error: 'الفوج غير موجود' });
  if (!inGroup(db, req.user, group)) return res.status(403).json({ error: 'صلاحية غير كافية' });
  const tasks = db.groupTasks.filter((t) => t.groupId === group.id).map((t) => ({
    ...t,
    assigneeName: (db.users.find((u) => u.id === t.assigneeId) || {}).name,
  }));
  const messages = db.groupMessages.filter((m) => m.groupId === group.id)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    .map((m) => ({
      ...m,
      fromName: (db.users.find((u) => u.id === m.fromId) || {}).name,
    }));
  res.json({
    ...group,
    members: group.studentIds.map((sid) => publicUser(db.users.find((u) => u.id === sid))).filter(Boolean),
    supervisorName: (db.users.find((u) => u.id === group.supervisorId) || {}).name,
    tasks, messages,
  });
}));

router.post('/groups/:groupId/tasks', asyncH((req, res) => {
  const { title, assigneeId, dueDate } = req.body || {};
  if (!title || !assigneeId) return res.status(400).json({ error: 'العنوان والمسؤول مطلوبان' });
  const db = store.load();
  const group = db.groups.find((g) => g.id === req.params.groupId);
  if (!group) return res.status(404).json({ error: 'الفوج غير موجود' });
  const isSupervisor = group.supervisorId === req.user.id || req.user.role === 'admin';
  const isMember = req.user.role === 'student' && group.studentIds.includes(req.user.id);
  if (!isSupervisor && !isMember) return res.status(403).json({ error: 'صلاحية غير كافية' });
  if (!isSupervisor && assigneeId !== req.user.id) {
    return res.status(403).json({ error: 'يمكنك إنشاء مهمة لنفسك فقط' });
  }
  if (!group.studentIds.includes(assigneeId)) return res.status(400).json({ error: 'المسؤول ليس عضوًا في الفوج' });
  const task = { id: id(), groupId: group.id, title, assigneeId, dueDate: dueDate || null, done: false };
  db.groupTasks.push(task);
  store.save();
  res.status(201).json(task);
}));

router.patch('/tasks/:taskId', asyncH((req, res) => {
  const db = store.load();
  const task = db.groupTasks.find((t) => t.id === req.params.taskId);
  if (!task) return res.status(404).json({ error: 'المهمة غير موجودة' });
  const group = db.groups.find((g) => g.id === task.groupId);
  const isSupervisor = group && (group.supervisorId === req.user.id || req.user.role === 'admin');
  if (!isSupervisor && task.assigneeId !== req.user.id) {
    return res.status(403).json({ error: 'صلاحية غير كافية' });
  }
  task.done = Boolean(req.body && req.body.done);
  store.save();
  res.json(task);
}));

router.post('/groups/:groupId/messages', asyncH((req, res) => {
  const { text } = req.body || {};
  if (!text) return res.status(400).json({ error: 'النص مطلوب' });
  const db = store.load();
  const group = db.groups.find((g) => g.id === req.params.groupId);
  if (!group) return res.status(404).json({ error: 'الفوج غير موجود' });
  if (!inGroup(db, req.user, group)) return res.status(403).json({ error: 'صلاحية غير كافية' });
  const message = { id: id(), groupId: group.id, fromId: req.user.id, text, createdAt: now(), readBy: [] };
  db.groupMessages.push(message);
  store.save();
  res.status(201).json({ ...message, fromName: req.user.name });
}));

module.exports = router;
