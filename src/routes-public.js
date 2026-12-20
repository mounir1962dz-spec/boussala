'use strict';
/** نقاط نهاية عامة (بلا مصادقة) — أقل ما يمكن، ومحدّدة المعدل. */
const express = require('express');
const store = require('./store');
const config = require('./config');
const { asyncH, notFound } = require('./errors');
const { rateLimit } = require('./security');

const router = express.Router();

router.get('/health', (req, res) => res.json({ ok: true, service: 'BOUSSALA API' }));

const CODE_PATTERN = /^BOUSSALA-[A-Z0-9]{6,16}$/;

/** التحقق من أصالة وثيقة مصدقة عبر رمزها: يُرجع ما يكفي للمطابقة فقط. */
router.get('/documents/verify/:code',
  rateLimit({ windowMs: 60 * 1000, max: config.limits.verifyPerMinute, message: 'محاولات تحقق كثيرة. حاول بعد قليل.' }),
  asyncH((req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    if (!CODE_PATTERN.test(code)) throw notFound('رمز التصديق غير موجود');
    const db = store.load();
    const request = db.documentRequests.find((d) => d.status === 'validated' && d.certificationCode === code);
    if (!request) throw notFound('رمز التصديق غير موجود');
    const template = db.documentTemplates.find((t) => t.id === request.templateId);
    const student = db.users.find((u) => u.id === request.studentId);
    return res.json({
      valid: true,
      code,
      documentName: template ? template.name : '',
      studentName: student ? student.name : '',
      validatedAt: request.validatedAt,
      issuer: 'مصلحة الإشراف الأكاديمي — جامعة غرداية',
    });
  }));

module.exports = router;
