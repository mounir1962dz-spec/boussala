'use strict';
const express = require('express');
const fs = require('fs');
const path = require('path');
const store = require('./store');
const config = require('./config');
const { requireAuth, requireRole } = require('./middleware');
const { asyncH, badRequest, conflict, notFound, forbidden } = require('./errors');
const { id, now, publicUser, nameOf } = require('./helpers');
const { validate, str, num, bool, oneOf, isoDate, id: idRule, list: listRule, intParam } = require('./validate');
const { parseAudio, MIME_BY_EXT } = require('./audio');
const { rateLimit } = require('./security');
const { audit, who } = require('./audit');
const policy = require('./policy');

const router = express.Router();
router.use(requireAuth);

const messageLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: config.limits.messagesPerMinute,
  keyFn: (req) => req.user.id,
  message: 'أرسلت رسائل كثيرة في وقت قصير. انتظر قليلاً.',
});

/* ------------------------------ الرسائل ------------------------------ */

function withNames(db, message) {
  const { audio, ...rest } = message;
  return {
    ...rest,
    fromName: nameOf(db, message.fromId),
    toName: nameOf(db, message.toId),
    audioUrl: audio ? `/api/messages/${message.id}/audio` : null,
    audioDuration: audio ? audio.duration || 0 : null,
  };
}

router.get('/messages', asyncH((req, res) => {
  const other = validate(req.query, { with: idRule({ label: 'المحاور', required: true }) }).with;
  const limit = intParam(req.query.limit, { label: 'limit', def: 100, min: 1, max: 200 });
  const before = req.query.before !== undefined ? validate(req.query, { before: isoDate({ label: 'before' }) }).before : null;
  const db = store.load();
  let list = db.messages.filter((m) => (m.fromId === req.user.id && m.toId === other) || (m.fromId === other && m.toId === req.user.id));
  if (before) list = list.filter((m) => Date.parse(m.createdAt) < Date.parse(before));
  list.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  res.json(list.slice(-limit).map((m) => withNames(db, m)));
}));

router.get('/messages/unread', asyncH((req, res) => {
  const counts = {};
  store.load().messages.forEach((m) => {
    if (m.toId === req.user.id && !(m.readBy || []).includes(req.user.id)) counts[m.fromId] = (counts[m.fromId] || 0) + 1;
  });
  res.json(counts);
}));

router.post('/messages', messageLimiter, asyncH((req, res) => {
  const body = validate(req.body, {
    to: idRule({ label: 'المستقبل', required: true }),
    text: str({ label: 'نص الرسالة', max: 4000, multiline: true }),
  });
  const db = store.load();
  const recipient = db.users.find((u) => u.id === body.to && !u.disabled);
  if (!recipient) throw notFound('المستقبل غير موجود');
  if (!policy.canMessage(db, req.user, recipient)) throw forbidden('لا يمكنك مراسلة هذا المستخدم: لا تربطكما علاقة إشراف أو فوج مشترك');
  const hasAudio = req.body.audio !== undefined && req.body.audio !== null;
  if (!body.text && !hasAudio) throw badRequest('نص أو تسجيل صوتي مطلوب');

  const message = { id: id(), fromId: req.user.id, toId: recipient.id, text: body.text || '', createdAt: now(), readBy: [] };
  let audioPath = null;
  if (hasAudio) {
    const { buffer, format } = parseAudio(req.body.audio);
    const duration = validate({ d: req.body.audio.duration }, { d: num({ label: 'مدة التسجيل', min: 0, max: 900 }) }).d || 0;
    const file = `${message.id}.${format.ext}`;
    audioPath = path.join(config.uploadDir, file);
    fs.writeFileSync(audioPath, buffer, { flag: 'wx', mode: 0o600 });
    message.audio = { file, mime: format.mime, duration, bytes: buffer.length };
  }
  try {
    db.messages.push(message);
    store.save();
  } catch (err) {
    db.messages.pop();
    if (audioPath) fs.rmSync(audioPath, { force: true });
    throw err;
  }
  res.status(201).json(withNames(db, message));
}));

router.get('/messages/:messageId/audio', asyncH((req, res) => {
  const db = store.load();
  const message = db.messages.find((m) => m.id === req.params.messageId);
  // نفس الرد لغير الموجود وغير المصرّح: لا نكشف وجود الرسائل.
  if (!message || !message.audio || ![message.fromId, message.toId].includes(req.user.id)) {
    throw notFound('الملف الصوتي غير موجود');
  }
  const file = path.join(config.uploadDir, path.basename(message.audio.file));
  if (!fs.existsSync(file)) throw notFound('الملف الصوتي غير موجود');
  const mime = MIME_BY_EXT[path.extname(file).slice(1)] || 'application/octet-stream';
  // sendFile يدعم Range (يلزم لتشغيل الصوت في Safari ولتقديم المقطع).
  res.sendFile(file, { headers: { 'Content-Type': mime, 'Content-Disposition': 'inline', 'Cache-Control': 'private, max-age=3600' }, dotfiles: 'allow' });
}));

router.post('/messages/read', asyncH((req, res) => {
  const { with: other } = validate(req.body, { with: idRule({ label: 'المحاور', required: true }) });
  const db = store.load();
  let changed = false;
  db.messages.forEach((m) => {
    if (m.fromId === other && m.toId === req.user.id && !(m.readBy || []).includes(req.user.id)) {
      m.readBy = [...(m.readBy || []), req.user.id];
      changed = true;
    }
  });
  if (changed) store.save();
  res.json({ ok: true });
}));

/* ------------------------------ اللقاءات ------------------------------ */

const MEETING_SLOT_MS = 30 * 60 * 1000;
const PAST_TOLERANCE_MS = 5 * 60 * 1000;

const withMeetingNames = (db, m) => ({ ...m, studentName: nameOf(db, m.studentId), supervisorName: nameOf(db, m.supervisorId) });

router.get('/meetings', asyncH((req, res) => {
  const db = store.load();
  let list = db.meetings;
  if (req.user.role === 'student') list = list.filter((m) => m.studentId === req.user.id);
  else if (req.user.role === 'supervisor') list = list.filter((m) => m.supervisorId === req.user.id);
  else if (req.user.role !== 'admin') list = [];
  list = [...list].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  res.json(list.map((m) => withMeetingNames(db, m)));
}));

const overlaps = (m, dateMs) => m.status !== 'cancelled' && Math.abs(Date.parse(m.date) - dateMs) < MEETING_SLOT_MS;

router.post('/meetings', requireRole('student', 'supervisor'), asyncH((req, res) => {
  const body = validate(req.body, {
    with: idRule({ label: 'المحاور', required: true }),
    title: str({ label: 'عنوان اللقاء', required: true, max: 150 }),
    date: isoDate({ label: 'التاريخ والوقت', required: true }),
    mode: oneOf(['حضوري', 'عن بعد'], { label: 'نمط اللقاء' }),
    location: str({ label: 'المكان أو الرابط', max: 200 }),
  });
  const db = store.load();
  const other = db.users.find((u) => u.id === body.with && !u.disabled);
  if (!other) throw notFound('المستخدم غير موجود');
  const isPair = (req.user.role === 'student' && other.role === 'supervisor') || (req.user.role === 'supervisor' && other.role === 'student');
  if (!isPair || !policy.canMessage(db, req.user, other)) throw forbidden('يمكن جدولة اللقاءات مع المشرف أو الطالب المرتبط بك فقط');

  const dateMs = Date.parse(body.date);
  if (dateMs < Date.now() - PAST_TOLERANCE_MS) throw badRequest('لا يمكن جدولة لقاء في وقت ماضٍ');
  const student = req.user.role === 'student' ? req.user : other;
  const supervisor = req.user.role === 'supervisor' ? req.user : other;
  if (db.meetings.some((m) => (m.supervisorId === supervisor.id || m.studentId === student.id) && overlaps(m, dateMs))) {
    throw conflict('يوجد لقاء آخر لأحد الطرفين في هذا الوقت (±30 دقيقة)');
  }

  const meeting = {
    id: id(), studentId: student.id, supervisorId: supervisor.id, title: body.title, date: body.date,
    mode: body.mode || 'حضوري', location: body.location || '', status: 'pending', createdBy: req.user.id, createdAt: now(),
  };
  db.meetings.push(meeting);
  store.save();
  res.status(201).json(meeting);
}));

router.patch('/meetings/:meetingId', asyncH((req, res) => {
  const { action } = validate(req.body, { action: oneOf(['confirm', 'cancel'], { label: 'الإجراء', required: true }) });
  const db = store.load();
  const meeting = db.meetings.find((m) => m.id === req.params.meetingId);
  const participant = meeting && [meeting.studentId, meeting.supervisorId].includes(req.user.id);
  if (!meeting || !(participant || req.user.role === 'admin')) throw notFound('اللقاء غير موجود');
  if (meeting.status === 'cancelled') throw badRequest('هذا اللقاء ملغى بالفعل');
  if (action === 'confirm') {
    // التأكيد من الطرف الآخر فقط، لا من منشئ الطلب ولا من الإدارة.
    if (meeting.status !== 'pending' || !participant || req.user.id === meeting.createdBy) {
      throw badRequest('لا يمكنك تأكيد هذا اللقاء');
    }
    meeting.status = 'confirmed';
  } else {
    meeting.status = 'cancelled';
  }
  store.save();
  res.json(meeting);
}));

/* ------------------------------ فصول المذكرة ------------------------------ */

const chapterFields = {
  title: str({ label: 'عنوان الفصل', max: 200 }),
  content: str({ label: 'محتوى الفصل', max: 100000, multiline: true, trim: false }),
};

router.get('/chapters', asyncH((req, res) => {
  const db = store.load();
  let list = db.chapters;
  if (req.user.role === 'student') list = list.filter((c) => c.studentId === req.user.id);
  else if (req.user.role === 'supervisor') {
    const ids = new Set(policy.studentsOf(db, req.user.id).map((s) => s.id));
    list = list.filter((c) => ids.has(c.studentId));
  } else if (req.user.role !== 'admin') list = [];
  list = [...list].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  res.json(list.map((c) => ({ ...c, studentName: nameOf(db, c.studentId) })));
}));

router.post('/chapters', requireRole('student'), asyncH((req, res) => {
  const body = validate(req.body, { ...chapterFields, title: str({ label: 'عنوان الفصل', required: true, max: 200 }) });
  const db = store.load();
  const chapter = {
    id: id(), studentId: req.user.id, title: body.title, content: body.content || '',
    status: 'draft', version: 1, feedback: '', createdAt: now(), updatedAt: now(), submittedAt: null,
  };
  db.chapters.push(chapter);
  store.save();
  res.status(201).json(chapter);
}));

const ownChapter = (db, req) => {
  const chapter = db.chapters.find((c) => c.id === req.params.chapterId && c.studentId === req.user.id);
  if (!chapter) throw notFound('الفصل غير موجود');
  return chapter;
};

/** تعديل نص الفصل: متاح للطالب صاحبه في حالتي المسودة وطلب التصحيحات فقط. */
router.put('/chapters/:chapterId', requireRole('student'), asyncH((req, res) => {
  const body = validate(req.body, chapterFields);
  const db = store.load();
  const chapter = ownChapter(db, req);
  if (!['draft', 'corrections'].includes(chapter.status)) throw badRequest('لا يمكن تعديل فصل مودع أو معتمد');
  if (body.title !== undefined) {
    if (!body.title) throw badRequest('عنوان الفصل مطلوب');
    chapter.title = body.title;
  }
  if (body.content !== undefined) chapter.content = body.content;
  chapter.updatedAt = now();
  store.save();
  res.json(chapter);
}));

router.post('/chapters/:chapterId/submit', requireRole('student'), asyncH((req, res) => {
  const db = store.load();
  const chapter = ownChapter(db, req);
  if (!['draft', 'corrections'].includes(chapter.status)) throw badRequest('لا يمكن إيداع فصل في هذه الحالة');
  if (!chapter.content.trim()) throw badRequest('لا يمكن إيداع فصل فارغ: أضف محتواه أولاً');
  if (chapter.status === 'corrections') chapter.version += 1;
  chapter.status = 'submitted';
  chapter.submittedAt = now();
  chapter.updatedAt = now();
  store.save();
  res.json(chapter);
}));

router.post('/chapters/:chapterId/review', requireRole('supervisor'), asyncH((req, res) => {
  const body = validate(req.body, {
    status: oneOf(['approved', 'corrections'], { label: 'الحالة', required: true }),
    feedback: str({ label: 'الملاحظات', max: 5000, multiline: true }),
  });
  const db = store.load();
  const chapter = db.chapters.find((c) => c.id === req.params.chapterId);
  if (!chapter) throw notFound('الفصل غير موجود');
  if (!policy.canAccessStudent(db, req.user, chapter.studentId)) throw forbidden('هذا الفصل ليس ضمن إشرافك');
  if (chapter.status !== 'submitted') throw badRequest('الفصل غير مودع بعد');
  if (body.status === 'corrections' && !body.feedback) throw badRequest('اكتب ملاحظاتك: الطالب يحتاجها ليعرف ما يصحّح');
  chapter.status = body.status;
  chapter.feedback = body.feedback || '';
  chapter.updatedAt = now();
  store.save();
  audit('chapter_reviewed', { ...who(req), chapterId: chapter.id, status: chapter.status });
  res.json(chapter);
}));

/* ------------------------------ أفواج العمل ------------------------------ */

const groupView = (db, g) => ({
  ...g,
  members: g.studentIds.map((sid) => publicUser(db.users.find((u) => u.id === sid))).filter(Boolean)
    .map(({ id: mid, name, role }) => ({ id: mid, name, role })),
  supervisorName: nameOf(db, g.supervisorId),
});

router.get('/groups', asyncH((req, res) => {
  const db = store.load();
  let list = db.groups;
  if (req.user.role === 'student') list = list.filter((g) => g.studentIds.includes(req.user.id));
  else if (req.user.role === 'supervisor') list = list.filter((g) => g.supervisorId === req.user.id);
  else if (req.user.role !== 'admin') list = [];
  res.json(list.map((g) => groupView(db, g)));
}));

router.post('/groups', requireRole('admin'), asyncH((req, res) => {
  const body = validate(req.body, {
    name: str({ label: 'اسم الفوج', required: true, max: 100 }),
    topic: str({ label: 'الموضوع', max: 300 }),
    studentIds: listRule(idRule({ label: 'الطالب' }), { label: 'الأعضاء', required: true, min: 2, max: 10 }),
    supervisorId: idRule({ label: 'المشرف', required: true }),
  });
  const db = store.load();
  const supervisor = db.users.find((u) => u.id === body.supervisorId && u.role === 'supervisor' && !u.disabled);
  if (!supervisor) throw badRequest('المشرف غير موجود');
  const students = body.studentIds.map((sid) => db.users.find((u) => u.id === sid && u.role === 'student' && !u.disabled));
  if (students.some((s) => !s)) throw badRequest('أحد الأعضاء غير موجود أو ليس طالباً');
  const taken = students.find((s) => s.groupId && db.groups.some((g) => g.id === s.groupId));
  if (taken) throw conflict(`الطالب «${taken.name}» عضو في فوج آخر`);

  const group = { id: id(), name: body.name, topic: body.topic || '', studentIds: body.studentIds, supervisorId: supervisor.id, createdAt: now() };
  db.groups.push(group);
  students.forEach((s) => { s.groupId = group.id; });
  store.save();
  audit('group_created', { ...who(req), groupId: group.id });
  res.status(201).json(group);
}));

const groupFor = (db, req) => {
  const group = db.groups.find((g) => g.id === req.params.groupId);
  if (!group || !policy.inGroup(db, req.user, group)) throw notFound('الفوج غير موجود');
  return group;
};

router.get('/groups/:groupId', asyncH((req, res) => {
  const db = store.load();
  const group = groupFor(db, req);
  const tasks = db.groupTasks.filter((t) => t.groupId === group.id).map((t) => ({ ...t, assigneeName: nameOf(db, t.assigneeId) }));
  const messages = db.groupMessages.filter((m) => m.groupId === group.id)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)).slice(-200)
    .map((m) => ({ ...m, fromName: nameOf(db, m.fromId) }));
  res.json({ ...groupView(db, group), tasks, messages });
}));

router.post('/groups/:groupId/tasks', asyncH((req, res) => {
  const body = validate(req.body, {
    title: str({ label: 'عنوان المهمة', required: true, max: 200 }),
    assigneeId: idRule({ label: 'المسؤول', required: true }),
    dueDate: isoDate({ label: 'تاريخ الاستحقاق' }),
  });
  const db = store.load();
  const group = groupFor(db, req);
  const isSupervisor = group.supervisorId === req.user.id || req.user.role === 'admin';
  if (!isSupervisor && body.assigneeId !== req.user.id) throw forbidden('يمكنك إنشاء مهمة لنفسك فقط');
  if (!group.studentIds.includes(body.assigneeId)) throw badRequest('المسؤول ليس عضوًا في الفوج');
  const task = { id: id(), groupId: group.id, title: body.title, assigneeId: body.assigneeId, dueDate: body.dueDate || null, done: false };
  db.groupTasks.push(task);
  store.save();
  res.status(201).json(task);
}));

router.patch('/tasks/:taskId', asyncH((req, res) => {
  const { done } = validate(req.body, { done: bool({ label: 'الإنجاز', required: true }) });
  const db = store.load();
  const task = db.groupTasks.find((t) => t.id === req.params.taskId);
  const group = task && db.groups.find((g) => g.id === task.groupId);
  // من ليس في الفوج لا يعرف بوجود المهمة (404)، ومن في الفوج وليست مهمته يُمنع (403).
  if (!task || !group || !policy.inGroup(db, req.user, group)) throw notFound('المهمة غير موجودة');
  const isSupervisor = group.supervisorId === req.user.id || req.user.role === 'admin';
  if (!isSupervisor && task.assigneeId !== req.user.id) throw forbidden('يمكن لصاحب المهمة أو المشرف فقط تغيير حالتها');
  task.done = done;
  store.save();
  res.json(task);
}));

router.post('/groups/:groupId/messages', messageLimiter, asyncH((req, res) => {
  const { text } = validate(req.body, { text: str({ label: 'نص الرسالة', required: true, max: 2000, multiline: true }) });
  const db = store.load();
  const group = groupFor(db, req);
  const message = { id: id(), groupId: group.id, fromId: req.user.id, text, createdAt: now(), readBy: [] };
  db.groupMessages.push(message);
  store.save();
  res.status(201).json({ ...message, fromName: req.user.name });
}));

module.exports = router;
