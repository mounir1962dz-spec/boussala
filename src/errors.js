'use strict';

class HttpError extends Error {
  constructor(status, message, code, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (message, details) => new HttpError(400, message, 'BAD_REQUEST', details);
const unauthorized = (message = 'يجب تسجيل الدخول أولًا') => new HttpError(401, message, 'UNAUTHENTICATED');
const forbidden = (message = 'صلاحية غير كافية لهذه العملية') => new HttpError(403, message, 'FORBIDDEN');
const notFound = (message = 'العنصر غير موجود') => new HttpError(404, message, 'NOT_FOUND');
const conflict = (message) => new HttpError(409, message, 'CONFLICT');

/** يغلّف معالجاً غير متزامن بحيث تصل أخطاؤه إلى معالج الأخطاء المركزي. */
const asyncH = (fn) => (req, res, next) => {
  try {
    Promise.resolve(fn(req, res, next)).catch(next);
  } catch (err) {
    next(err);
  }
};

function notFoundApi(req, res) {
  res.status(404).json({ error: 'نقطة النهاية غير موجودة', code: 'NOT_FOUND' });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) return req.socket.destroy();

  if (err instanceof HttpError) {
    const body = { error: err.message, code: err.code };
    if (err.details) body.details = err.details;
    if (err.headers) Object.entries(err.headers).forEach(([k, v]) => res.setHeader(k, v));
    return res.status(err.status).json(body);
  }
  // أخطاء body-parser: JSON معطوب أو جسم أكبر من الحد.
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'صيغة JSON غير صالحة', code: 'BAD_JSON' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'حجم الطلب أكبر من المسموح به', code: 'PAYLOAD_TOO_LARGE' });
  }
  if (err && err.type === 'encoding.unsupported') {
    return res.status(415).json({ error: 'ترميز غير مدعوم', code: 'UNSUPPORTED_ENCODING' });
  }
  // أي خطأ آخر: تفاصيله في سجل الخادم فقط، ولا يُكشف منها شيء للعميل.
  console.error(`[error] ${req.method} ${req.path}:`, err);
  return res.status(500).json({ error: 'خطأ داخلي في الخادم', code: 'INTERNAL' });
}

module.exports = { HttpError, badRequest, unauthorized, forbidden, notFound, conflict, asyncH, notFoundApi, errorHandler };
