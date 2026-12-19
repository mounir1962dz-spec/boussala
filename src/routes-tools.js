const express = require('express');
const store = require('./store');
const { requireAuth, requireRole } = require('./middleware');
const { id, now, asyncH, canAccessStudent } = require('./helpers');

const router = express.Router();
router.use(requireAuth);

router.get('/documents/templates', asyncH((req, res) => {
  res.json(store.load().documentTemplates.map(({ body, ...t }) => t));
}));

router.get('/documents/templates/:templateId', asyncH((req, res) => {
  const t = store.load().documentTemplates.find((x) => x.id === req.params.templateId);
  if (!t) return res.status(404).json({ error: 'النموذج غير موجود' });
  res.json(t);
}));

router.get('/documents/requests', asyncH((req, res) => {
  const db = store.load();
  let list = db.documentRequests;
  if (req.user.role === 'student') list = list.filter((d) => d.studentId === req.user.id);
  else if (req.user.role !== 'admin') list = [];
  res.json(list.map((d) => ({
    ...d,
    studentName: (db.users.find((u) => u.id === d.studentId) || {}).name,
    templateName: (db.documentTemplates.find((t) => t.id === d.templateId) || {}).name,
  })));
}));

router.post('/documents/requests', requireRole('student'), asyncH((req, res) => {
  const { templateId, note } = req.body || {};
  const db = store.load();
  if (!db.documentTemplates.some((t) => t.id === templateId)) {
    return res.status(404).json({ error: 'النموذج غير موجود' });
  }
  const request = {
    id: id(), studentId: req.user.id, templateId,
    note: note || '', status: 'pending', certificationCode: null,
    createdAt: now(), validatedAt: null,
  };
  db.documentRequests.push(request);
  store.save();
  res.status(201).json(request);
}));

router.post('/documents/requests/:requestId/validate', requireRole('admin'), asyncH((req, res) => {
  const db = store.load();
  const request = db.documentRequests.find((d) => d.id === req.params.requestId);
  if (!request) return res.status(404).json({ error: 'الطلب غير موجود' });
  if (request.status === 'validated') return res.status(400).json({ error: 'الوثيقة مصدقة مسبقًا' });
  request.status = 'validated';
  request.certificationCode = `BOUSSALA-${request.id.slice(0, 8).toUpperCase()}`;
  request.validatedAt = now();
  store.save();
  res.json(request);
}));

router.get('/documents/certified/:requestId/download', asyncH((req, res) => {
  const db = store.load();
  const request = db.documentRequests.find((d) => d.id === req.params.requestId);
  if (!request) return res.status(404).json({ error: 'الطلب غير موجود' });
  const allowed = req.user.role === 'admin'
    || (req.user.role === 'student' && request.studentId === req.user.id);
  if (!allowed) return res.status(403).json({ error: 'صلاحية غير كافية' });
  if (request.status !== 'validated') return res.status(400).json({ error: 'الوثيقة غير مصدقة بعد' });
  const template = db.documentTemplates.find((t) => t.id === request.templateId);
  const student = db.users.find((u) => u.id === request.studentId);
  const content = `${template.body}\n\n${'—'.repeat(30)}\n`
    + `الطالب/ة: ${student.name}\n`
    + `رمز التصديق الرقمي: ${request.certificationCode}\n`
    + `تاريخ التصديق: ${request.validatedAt}\n`
    + 'المصادق: مصلحة الإشراف الأكاديمي — جامعة غرداية (تصديق رقمي)';
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="boussala-${request.certificationCode}.txt"`);
  res.send(content);
}));

router.get('/references', asyncH((req, res) => {
  const db = store.load();
  const q = (req.query.q || '').trim();
  let list = db.references;
  if (q) {
    const needle = q.toLowerCase();
    list = list.filter((r) =>
      (r.title + ' ' + r.authors + ' ' + (r.source || '')).toLowerCase().includes(needle));
  }
  res.json(list);
}));

router.post('/references', requireRole('library', 'admin'), asyncH((req, res) => {
  const { title, authors, year, source, type } = req.body || {};
  if (!title || !authors || !year) return res.status(400).json({ error: 'العنوان والمؤلف والسنة مطلوبة' });
  const db = store.load();
  const reference = { id: id(), title, authors, year: Number(year), source: source || '', type: type || 'مقال' };
  db.references.push(reference);
  store.save();
  res.status(201).json(reference);
}));

router.delete('/references/:referenceId', requireRole('library', 'admin'), asyncH((req, res) => {
  const db = store.load();
  const before = db.references.length;
  db.references = db.references.filter((r) => r.id !== req.params.referenceId);
  if (db.references.length === before) return res.status(404).json({ error: 'المرجع غير موجود' });
  store.save();
  res.json({ ok: true });
}));

router.get('/apa/guide', asyncH((req, res) => {
  res.json(store.load().apaGuide);
}));

function formatAuthors(authors) {
  return authors.split(';').map((a) => a.trim()).filter(Boolean).map((a) => {
    const parts = a.split(/[,،]/);
    const last = (parts[0] || '').trim();
    const firstNames = (parts.slice(1).join(',') || '').trim();
    const initials = firstNames.split(/\s+/).filter(Boolean).map((n) => `${n[0]}.`).join(' ');
    return initials ? `${last}، ${initials}` : last;
  }).join('؛ ');
}

router.post('/apa/format', asyncH((req, res) => {
  const { authors, year, title, source, type } = req.body || {};
  if (!authors || !year || !title) return res.status(400).json({ error: 'المؤلف والسنة والعنوان مطلوبة' });
  const auth = formatAuthors(authors);
  let citation;
  if (type === 'book') citation = `${auth} (${year}). ${title}. ${source || ''}`.trim();
  else if (type === 'thesis') citation = `${auth} (${year}). ${title} (مذكرة غير منشورة). ${source || ''}`.trim();
  else citation = `${auth} (${year}). ${title}. ${source || ''}`.trim();
  const inText = `(${authors.split(';')[0].split(/[,،]/)[0].trim()}، ${year})`;
  res.json({ citation, inText });
}));

function bmcOwner(db, user, studentId) {
  const sid = studentId || (user.role === 'student' ? user.id : null);
  if (!sid) return null;
  if (!canAccessStudent(db, user, sid)) return { forbidden: true };
  const student = db.users.find((u) => u.id === sid);
  const key = student.groupId ? { groupId: student.groupId } : { studentId: sid };
  let record = db.bmc.find((b) =>
    (key.groupId && b.groupId === key.groupId) || (key.studentId && b.studentId === key.studentId));
  if (!record) {
    record = { id: id(), ...key, blocks: {}, updatedAt: now() };
    db.bmc.push(record);
    store.save();
  }
  return { record, student };
}

router.get('/bmc/mine', asyncH((req, res) => {
  const db = store.load();
  const studentId = req.query.studentId || null;
  if (req.user.role !== 'student' && !studentId) {
    return res.status(400).json({ error: 'المعامل studentId مطلوب لغير الطالب' });
  }
  const owner = bmcOwner(db, req.user, studentId);
  if (!owner) return res.status(400).json({ error: 'غير مسموح' });
  if (owner.forbidden) return res.status(403).json({ error: 'صلاحية غير كافية' });
  res.json({ ...owner.record, studentName: owner.student.name });
}));

router.put('/bmc/mine', requireRole('student'), asyncH((req, res) => {
  const db = store.load();
  const owner = bmcOwner(db, req.user);
  const blocks = (req.body && req.body.blocks) || {};
  const allowedKeys = ['customerSegments', 'valuePropositions', 'channels', 'customerRelationships',
    'revenueStreams', 'keyResources', 'keyActivities', 'keyPartners', 'costStructure'];
  allowedKeys.forEach((k) => {
    if (typeof blocks[k] === 'string') owner.record.blocks[k] = blocks[k];
  });
  owner.record.updatedAt = now();
  store.save();
  res.json(owner.record);
}));

module.exports = router;
