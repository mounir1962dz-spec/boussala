'use strict';
/**
 * التحقق من التسجيلات الصوتية الواردة بصيغة Base64.
 * لا نثق بنوع MIME القادم من العميل: نتحقق من البصمة الفعلية للملف (magic bytes)
 * ونخزن/نخدم النوع المشتق منها وحدها، فلا يمكن تمرير HTML أو سكربت كـ«صوت».
 */
const { badRequest } = require('./errors');
const config = require('./config');

const FORMATS = {
  webm: { mime: 'audio/webm', ext: 'webm' },
  ogg: { mime: 'audio/ogg', ext: 'ogg' },
  mp3: { mime: 'audio/mpeg', ext: 'mp3' },
  mp4: { mime: 'audio/mp4', ext: 'm4a' },
  wav: { mime: 'audio/wav', ext: 'wav' },
};

const DECLARED = {
  'audio/webm': 'webm', 'video/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3',
  'audio/mp4': 'mp4', 'audio/x-m4a': 'mp4', 'audio/aac': 'mp4', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav',
};

function sniff(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'webm'; // EBML
  if (buf.toString('latin1', 0, 4) === 'OggS') return 'ogg';
  if (buf.toString('latin1', 0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'mp3';
  if (buf.toString('latin1', 4, 8) === 'ftyp') return 'mp4';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WAVE') return 'wav';
  return null;
}

/** @returns {{buffer:Buffer, format:{mime:string, ext:string}}} */
function parseAudio(audio) {
  if (!audio || typeof audio !== 'object' || typeof audio.data !== 'string' || audio.data.length === 0) {
    throw badRequest('بيانات التسجيل الصوتي غير صالحة');
  }
  // الحدّ قبل فك الترميز لتجنب تخصيص ذاكرة كبيرة.
  if (audio.data.length > Math.ceil((config.limits.audioMaxBytes * 4) / 3) + 8) {
    throw badRequest('التسجيل الصوتي أكبر من الحد المسموح (3 ميغابايت)');
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(audio.data)) throw badRequest('ترميز التسجيل الصوتي غير صالح');
  const buffer = Buffer.from(audio.data, 'base64');
  if (buffer.length === 0 || buffer.length > config.limits.audioMaxBytes) {
    throw badRequest('التسجيل الصوتي أكبر من الحد المسموح (3 ميغابايت)');
  }
  const detected = sniff(buffer);
  if (!detected) throw badRequest('الملف ليس تسجيلاً صوتياً مدعوماً (webm، ogg، mp3، m4a، wav)');
  if (typeof audio.mime === 'string' && audio.mime) {
    const declared = DECLARED[audio.mime.split(';')[0].trim().toLowerCase()];
    // الأنواع المعلنة المعروفة يجب أن تطابق المحتوى؛ المجهولة تُتجاهل (المحتوى هو المرجع).
    if (declared && declared !== detected) throw badRequest('نوع الملف المعلن لا يطابق محتواه');
  }
  return { buffer, format: FORMATS[detected] };
}

const MIME_BY_EXT = Object.fromEntries(Object.values(FORMATS).map((f) => [f.ext, f.mime]));

module.exports = { parseAudio, sniff, FORMATS, MIME_BY_EXT };
