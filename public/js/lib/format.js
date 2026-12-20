/**
 * التواريخ والتسميات. الخادم يخزّن كل شيء بصيغة ISO/UTC، والواجهة تعرضه دائماً بتوقيت الجزائر
 * وتفسّر مدخلات المستخدم (datetime-local وdate) بتوقيت الجزائر أيضاً، لا بتوقيت جهازه ولا UTC،
 * فلا يتحرك لقاء الساعة 09:00 إلى 08:00 أو يوم أمس. لا يعتمد هذا الملف على DOM فيُختبر في Node.
 */
export const TIME_ZONE = 'Africa/Algiers';
const LOCALE = 'ar-DZ-u-nu-latn';

export const ROLE_LABELS = { student: 'طالب', supervisor: 'مشرف', admin: 'إدارة', library: 'مكتبة' };
export const TRACK_LABELS = { licence: 'ليسانس عادي', startup: 'مؤسسة ناشئة (القرار 1275)' };
export const STATUS_LABELS = {
  draft: 'مسودة', submitted: 'مودع', corrections: 'تصحيحات مطلوبة', approved: 'معتمد',
  pending: 'قيد الانتظار', validated: 'مصدق', confirmed: 'مؤكد', cancelled: 'ملغى',
};
export const STATUS_TONE = {
  draft: 'neutral', submitted: 'info', corrections: 'warn', approved: 'ok',
  pending: 'warn', validated: 'ok', confirmed: 'ok', cancelled: 'bad',
};

const make = (options) => new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, ...options });
const formatters = {
  // 24 ساعة: أوضح مؤسسياً ولا يحتاج إلى «ص/م».
  dateTime: make({ dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' }),
  date: make({ dateStyle: 'medium' }),
  day: make({ dateStyle: 'full' }),
  time: make({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
  parts: new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }),
};

const toDate = (iso) => {
  if (iso === null || iso === undefined || iso === '') return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};
const wrap = (kind) => (iso) => { const d = toDate(iso); return d ? formatters[kind].format(d) : ''; };

export const fmtDateTime = wrap('dateTime');
export const fmtDate = wrap('date');
export const fmtDay = wrap('day');
export const fmtTime = wrap('time');

/** مكوّنات الوقت الجداري في الجزائر لِلحظة معيّنة. */
function wallParts(ms) {
  const out = {};
  for (const p of formatters.parts.formatToParts(new Date(ms))) if (p.type !== 'literal') out[p.type] = Number(p.value);
  return out;
}

/** فرق التوقيت (بالمللي ثانية) بين الجزائر وUTC عند اللحظة المعطاة. */
function offsetAt(ms) {
  const p = wallParts(ms);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

const pad = (n) => String(n).padStart(2, '0');
const RE_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const RE_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function wallToIso(y, mo, d, h, mi) {
  // التحقق من صلاحية التاريخ (لا 31 فبراير).
  const probe = new Date(Date.UTC(y, mo - 1, d, h, mi));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d || h > 23 || mi > 59) return null;
  const guess = probe.getTime();
  return new Date(guess - offsetAt(guess - offsetAt(guess))).toISOString();
}

/** قيمة حقل datetime-local (بتوقيت الجزائر) → ISO/UTC، أو null إن لم تصلح. */
export function localInputToIso(value) {
  const m = RE_DATETIME.exec(String(value || ''));
  return m ? wallToIso(+m[1], +m[2], +m[3], +m[4], +m[5]) : null;
}

/** قيمة حقل date → ISO عند منتصف نهار الجزائر، كي لا ينزلق اليوم عند أي تحويل. */
export function dateInputToIso(value) {
  const m = RE_DATE.exec(String(value || ''));
  return m ? wallToIso(+m[1], +m[2], +m[3], 12, 0) : null;
}

/** ISO → قيمة لحقل datetime-local بتوقيت الجزائر. */
export function isoToLocalInput(iso) {
  const d = toDate(iso);
  if (!d) return '';
  const p = wallParts(d.getTime());
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

export function isoToDateInput(iso) {
  return isoToLocalInput(iso).slice(0, 10);
}

/** الحد الأدنى لحقل datetime-local: الآن بتوقيت الجزائر. */
export const nowLocalInput = (ms = Date.now()) => isoToLocalInput(new Date(ms).toISOString());

export const isPast = (iso, ms = Date.now()) => { const d = toDate(iso); return d ? d.getTime() < ms : false; };

/** الحرف الأول من الاسم للصورة الرمزية. */
export const initial = (name) => Array.from(String(name || '').trim())[0] || '؟';

/** 125 → "02:05" */
export function fmtDuration(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds || 0));
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

/** «15 من 20»: كلمة «من» تمنع انقلاب الأرقام (20 / 15) الذي يسببه المائل في نص RTL. */
export const fmtScore = (n) => `${n} من 20`;
