'use strict';
/**
 * تحقق مركزي صغير من المدخلات (بلا اعتماديات).
 * validate(body, { field: rule }) يُرجع كائناً نظيفاً يحوي الحقول المعرّفة فقط،
 * ويرمي HttpError(400) برسالة عربية عند أول خطأ مع تفاصيل كل الحقول.
 */
const { HttpError } = require('./errors');

const CONTROL_SINGLE = /[\u0000-\u001F\u007F]/;
const CONTROL_MULTI = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

const optionalDefaults = (opts) => ({ required: false, ...opts });

function str(opts = {}) {
  const o = optionalDefaults(opts);
  const { label = 'الحقل', min = 0, max = 500, multiline = false, trim = true, pattern, patternMessage, lower = false } = o;
  return {
    label,
    required: o.required,
    parse(raw) {
      if (typeof raw !== 'string') throw new Error(`${label} يجب أن يكون نصًا`);
      let value = trim ? raw.trim() : raw;
      if (lower) value = value.toLowerCase();
      if ((multiline ? CONTROL_MULTI : CONTROL_SINGLE).test(value)) throw new Error(`${label} يحتوي على أحرف غير مسموحة`);
      if (value.length === 0 && o.required) throw new Error(`${label} مطلوب`);
      if (value.length > 0 && value.length < min) throw new Error(`${label} قصير جدًا (الحد الأدنى ${min})`);
      if (value.length > max) throw new Error(`${label} طويل جدًا (الحد الأقصى ${max})`);
      if (pattern && value.length > 0 && !pattern.test(value)) throw new Error(patternMessage || `${label} بصيغة غير صالحة`);
      return value;
    },
  };
}

function num(opts = {}) {
  const o = optionalDefaults(opts);
  const { label = 'الحقل', int = false, min = -Infinity, max = Infinity } = o;
  return {
    label,
    required: o.required,
    parse(raw) {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) throw new Error(`${label} يجب أن يكون رقمًا`);
      if (int && !Number.isInteger(raw)) throw new Error(`${label} يجب أن يكون عددًا صحيحًا`);
      if (raw < min || raw > max) throw new Error(`${label} يجب أن يكون بين ${min} و${max}`);
      return raw;
    },
  };
}

function bool(opts = {}) {
  const o = optionalDefaults(opts);
  return {
    label: o.label || 'الحقل',
    required: o.required,
    parse(raw) {
      if (typeof raw !== 'boolean') throw new Error(`${o.label || 'الحقل'} يجب أن يكون صحيحًا أو خطأ`);
      return raw;
    },
  };
}

function oneOf(values, opts = {}) {
  const o = optionalDefaults(opts);
  return {
    label: o.label || 'الحقل',
    required: o.required,
    parse(raw) {
      if (typeof raw !== 'string' || !values.includes(raw)) throw new Error(`${o.label || 'الحقل'} قيمته غير مسموحة`);
      return raw;
    },
  };
}

/** تاريخ ISO 8601؛ يُطبَّع إلى UTC ISO. */
function isoDate(opts = {}) {
  const o = optionalDefaults(opts);
  const { label = 'التاريخ', minYear = 2000, maxYear = 2100 } = o;
  return {
    label,
    required: o.required,
    parse(raw) {
      if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(raw)) throw new Error(`${label} بصيغة غير صالحة`);
      const t = Date.parse(raw);
      if (Number.isNaN(t)) throw new Error(`${label} بصيغة غير صالحة`);
      const d = new Date(t);
      if (d.getUTCFullYear() < minYear || d.getUTCFullYear() > maxYear) throw new Error(`${label} خارج النطاق المقبول`);
      return d.toISOString();
    },
  };
}

function id(opts = {}) {
  return str({ label: 'المعرّف', max: 64, pattern: /^[A-Za-z0-9_-]+$/, ...opts });
}

function list(itemRule, opts = {}) {
  const o = optionalDefaults(opts);
  const { label = 'القائمة', min = 0, max = 100 } = o;
  return {
    label,
    required: o.required,
    parse(raw) {
      if (!Array.isArray(raw)) throw new Error(`${label} يجب أن تكون قائمة`);
      if (raw.length > max) throw new Error(`${label}: الحد الأقصى ${max} عنصرًا`);
      // التكرار يُحذف قبل فحص الحد الأدنى حتى لا يُحتسب العنصر مرتين.
      const out = [...new Set(raw.map((item) => itemRule.parse(item)))];
      if (out.length < min) throw new Error(`${label}: يلزم ${min} عنصرين مختلفين على الأقل`);
      return out;
    },
  };
}

function validate(body, fields) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'صيغة الطلب غير صالحة', 'BAD_REQUEST');
  }
  const out = {};
  const errors = {};
  for (const [key, rule] of Object.entries(fields)) {
    const raw = body[key];
    if (raw === undefined || raw === null) {
      if (rule.required) errors[key] = `${labelOf(rule, key)} مطلوب`;
      continue;
    }
    try {
      out[key] = rule.parse(raw);
    } catch (err) {
      errors[key] = err.message;
    }
  }
  const keys = Object.keys(errors);
  if (keys.length) throw new HttpError(400, errors[keys[0]], 'VALIDATION_ERROR', { fields: errors });
  return out;
}

function labelOf(rule, key) {
  return rule.label || key;
}

/** معامل استعلام صحيح اختياري (لـ limit/offset...). يُرجع الافتراضي إن غاب. */
function intParam(value, { label = 'المعامل', def, min = 0, max = 1000 } = {}) {
  if (value === undefined || value === '') return def;
  if (typeof value !== 'string' || !/^\d{1,9}$/.test(value)) throw new HttpError(400, `${label} يجب أن يكون عددًا صحيحًا`, 'VALIDATION_ERROR');
  const n = Number(value);
  if (n < min || n > max) throw new HttpError(400, `${label} يجب أن يكون بين ${min} و${max}`, 'VALIDATION_ERROR');
  return n;
}

module.exports = { validate, str, num, bool, oneOf, isoDate, id, list, intParam };
