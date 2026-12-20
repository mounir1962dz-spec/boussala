'use strict';
const express = require('express');
const crypto = require('crypto');
const store = require('./store');
const { requireAuth, requireRole } = require('./middleware');
const { asyncH, badRequest, conflict, notFound, forbidden } = require('./errors');
const { id, now, nameOf } = require('./helpers');
const { validate, str, num, oneOf, id: idRule, intParam } = require('./validate');
const { formatCitation } = require('./apa');
const { normalizeArabic } = require('./text');
const { audit, who } = require('./audit');
const policy = require('./policy');

const router = express.Router();
router.use(requireAuth);

/* ------------------------------ الوثائق ------------------------------ */

router.get('/documents/templates', asyncH((req, res) => {
  // eslint-disable-next-line no-unused-vars
  res.json(store.load().documentTemplates.map(({ body, ...t }) => t));
}));

router.get('/documents/templates/:templateId', asyncH((req, res) => {
  const t = store.load().documentTemplates.find((x) => x.id === req.params.templateId);
  if (!t) throw notFound('النموذج غير موجود');
  res.json(t);
}));

router.get('/documents/requests', asyncH((req, res) => {
  const db = store.load();
  let list = db.documentRequests;
  if (req.user.role === 'student') list = list.filter((d) => d.studentId === req.user.id);
  else if (req.user.role !== 'admin') list = [];
  list = [...list].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  res.json(list.map((d) => ({
    ...d,
    studentName: nameOf(db, d.studentId),
    templateName: (db.documentTemplates.find((t) => t.id === d.templateId) || {}).name,
  })));
}));

router.post('/documents/requests', requireRole('student'), asyncH((req, res) => {
  const body = validate(req.body, {
    templateId: idRule({ label: 'النموذج', required: true }),
    note: str({ label: 'الملاحظة', max: 500, multiline: true }),
  });
  const db = store.load();
  if (!db.documentTemplates.some((t) => t.id === body.templateId)) throw notFound('النموذج غير موجود');
  if (db.documentRequests.some((d) => d.studentId === req.user.id && d.templateId === body.templateId && d.status === 'pending')) {
    throw conflict('لديك طلب قيد الانتظار لهذه الوثيقة بالفعل');
  }
  const request = {
    id: id(), studentId: req.user.id, templateId: body.templateId,
    note: body.note || '', status: 'pending', certificationCode: null, createdAt: now(), validatedAt: null,
  };
  db.documentRequests.push(request);
  store.save();
  res.status(201).json(request);
}));

function newCertificationCode(db) {
  for (;;) {
    // 40 بتاً عشوائياً: لا يُشتق من أي معرّف ولا يمكن تخمينه؛ التحقق منه عبر /documents/verify.
    const code = `BOUSSALA-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    if (!db.documentRequests.some((d) => d.certificationCode === code)) return code;
  }
}

router.post('/documents/requests/:requestId/validate', requireRole('admin'), asyncH((req, res) => {
  const db = store.load();
  const request = db.documentRequests.find((d) => d.id === req.params.requestId);
  if (!request) throw notFound('الطلب غير موجود');
  if (request.status === 'validated') throw badRequest('الوثيقة مصدقة مسبقًا');
  request.status = 'validated';
  request.certificationCode = newCertificationCode(db);
  request.validatedAt = now();
  request.validatedBy = req.user.id;
  store.save();
  audit('document_validated', { ...who(req), requestId: request.id, code: request.certificationCode });
  res.json(request);
}));

router.get('/documents/certified/:requestId/download', asyncH((req, res) => {
  const db = store.load();
  const request = db.documentRequests.find((d) => d.id === req.params.requestId);
  const allowed = request && (req.user.role === 'admin' || (req.user.role === 'student' && request.studentId === req.user.id));
  if (!allowed) throw notFound('الطلب غير موجود');
  if (request.status !== 'validated') throw badRequest('الوثيقة غير مصدقة بعد');
  const template = db.documentTemplates.find((t) => t.id === request.templateId);
  const student = db.users.find((u) => u.id === request.studentId);
  const content = `${template.body}\n\n${'—'.repeat(30)}\n`
    + `الطالب/ة: ${student.name}\n`
    + `رمز التصديق الرقمي: ${request.certificationCode}\n`
    + `تاريخ التصديق: ${request.validatedAt}\n`
    + 'المصادق: مصلحة الإشراف الأكاديمي — جامعة غرداية (تصديق رقمي)\n'
    + `للتحقق من الأصالة: افتح المنصة ← «التحقق من وثيقة» وأدخل الرمز أعلاه.`;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="boussala-${request.certificationCode}.txt"`);
  res.send(content);
}));

/* ------------------------------ المكتبة ------------------------------ */

const REFERENCE_TYPES = ['مقال', 'دراسة', 'مذكرة', 'كتاب'];

router.get('/references', asyncH((req, res) => {
  const { q } = validate(req.query, { q: str({ label: 'عبارة البحث', max: 100 }) });
  const limit = intParam(req.query.limit, { label: 'limit', def: 50, min: 1, max: 100 });
  const offset = intParam(req.query.offset, { label: 'offset', def: 0, min: 0, max: 100000 });
  let list = store.load().references;
  if (q) {
    const needle = normalizeArabic(q);
    list = list.filter((r) => normalizeArabic(`${r.title} ${r.authors} ${r.source || ''}`).includes(needle));
  }
  list = [...list].sort((a, b) => b.year - a.year || a.title.localeCompare(b.title, 'ar'));
  res.setHeader('X-Total-Count', String(list.length));
  res.json(list.slice(offset, offset + limit));
}));

router.post('/references', requireRole('library', 'admin'), asyncH((req, res) => {
  const body = validate(req.body, {
    title: str({ label: 'العنوان', required: true, max: 300 }),
    authors: str({ label: 'المؤلفون', required: true, max: 300 }),
    year: num({ label: 'السنة', required: true, int: true, min: 1800, max: new Date().getFullYear() + 1 }),
    source: str({ label: 'المصدر', max: 200 }),
    type: oneOf(REFERENCE_TYPES, { label: 'النوع' }),
  });
  const db = store.load();
  const reference = { id: id(), title: body.title, authors: body.authors, year: body.year, source: body.source || '', type: body.type || 'مقال' };
  db.references.push(reference);
  store.save();
  res.status(201).json(reference);
}));

router.delete('/references/:referenceId', requireRole('library', 'admin'), asyncH((req, res) => {
  const db = store.load();
  const before = db.references.length;
  db.references = db.references.filter((r) => r.id !== req.params.referenceId);
  if (db.references.length === before) throw notFound('المرجع غير موجود');
  store.save();
  audit('reference_deleted', { ...who(req), referenceId: req.params.referenceId });
  res.json({ ok: true });
}));

/* ------------------------------ APA ------------------------------ */

router.get('/apa/guide', asyncH((req, res) => {
  res.json(store.load().apaGuide);
}));

router.post('/apa/format', asyncH((req, res) => {
  const body = validate(req.body, {
    authors: str({ label: 'المؤلفون', required: true, max: 300 }),
    year: num({ label: 'السنة', required: true, int: true, min: 1000, max: new Date().getFullYear() + 1 }),
    title: str({ label: 'العنوان', required: true, max: 300 }),
    source: str({ label: 'المصدر', max: 200 }),
    type: oneOf(['article', 'book', 'thesis'], { label: 'النوع' }),
  });
  res.json(formatCitation(body));
}));

/* ------------------------------ نموذج العمل BMC ------------------------------ */

const BMC_KEYS = ['customerSegments', 'valuePropositions', 'channels', 'customerRelationships',
  'revenueStreams', 'keyResources', 'keyActivities', 'keyPartners', 'costStructure'];

function bmcOwner(db, user, studentId) {
  const sid = studentId || (user.role === 'student' ? user.id : null);
  if (!sid) return null;
  const student = db.users.find((u) => u.id === sid && u.role === 'student');
  // نفس الرد لغير الموجود وغير المصرّح به.
  if (!student || !policy.canAccessStudent(db, user, sid)) throw notFound('نموذج العمل غير موجود');
  const group = student.groupId ? db.groups.find((g) => g.id === student.groupId) : null;
  let record = group ? db.bmc.find((b) => b.groupId === group.id) : db.bmc.find((b) => b.studentId === sid);
  if (!record) {
    record = { id: id(), ...(group ? { groupId: group.id } : { studentId: sid }), blocks: {}, updatedAt: now() };
    db.bmc.push(record);
    store.save();
  }
  return { record, student };
}

router.get('/bmc/mine', asyncH((req, res) => {
  const q = validate(req.query, { studentId: idRule({ label: 'الطالب' }) });
  if (req.user.role !== 'student' && !q.studentId) throw badRequest('المعامل studentId مطلوب لغير الطالب');
  const owner = bmcOwner(store.load(), req.user, q.studentId);
  if (!owner) throw forbidden();
  res.json({ ...owner.record, studentName: owner.student.name });
}));

router.put('/bmc/mine', requireRole('student'), asyncH((req, res) => {
  const fields = {};
  BMC_KEYS.forEach((k) => { fields[k] = str({ label: k, max: 4000, multiline: true, trim: false }); });
  const body = validate(req.body, {
    blocks: { label: 'الكتل', required: true, parse: (raw) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('الكتل يجب أن تكون كائناً');
      return validate(raw, fields);
    } },
    expectedUpdatedAt: str({ label: 'expectedUpdatedAt', max: 40 }),
  });
  const db = store.load();
  const owner = bmcOwner(db, req.user);
  // تحكم تفاؤلي بالتزامن: أعضاء الفوج يشتركون في نموذج واحد، فلا نسمح بدهس تعديل زميل دون علم.
  if (body.expectedUpdatedAt && body.expectedUpdatedAt !== owner.record.updatedAt) {
    throw conflict('عدّل زميل في الفوج هذا النموذج قبل قليل. حدّث الصفحة لرؤية آخر نسخة ثم أعد تعديلك.');
  }
  Object.assign(owner.record.blocks, body.blocks);
  owner.record.updatedAt = now();
  store.save();
  res.json(owner.record);
}));

module.exports = router;
