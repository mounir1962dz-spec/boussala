'use strict';
/**
 * ترحيل بنية البيانات. كل ترحيل يرفع schemaVersion بمقدار واحد ويجب أن يكون
 * آمناً عند إعادة تشغيله. المخزن (store.js) يأخذ نسخة احتياطية كاملة قبل أي ترحيل،
 * فالرجوع للخلف = استعادة تلك النسخة (انظر docs/OPERATIONS.md).
 */
const { checkPasswordPolicy } = require('./passwords');

const COLLECTIONS = [
  'users', 'assignments', 'chapters', 'messages', 'meetings', 'documentTemplates', 'documentRequests',
  'references', 'calendarEvents', 'groups', 'groupTasks', 'groupMessages', 'bmc', 'evaluations', 'apaGuide',
];

const migrations = [
  {
    version: 1,
    name: 'baseline: ضمان وجود كل المجموعات',
    up(db) {
      COLLECTIONS.forEach((k) => { if (!Array.isArray(db[k])) db[k] = []; });
      if (!db.sessions || typeof db.sessions !== 'object' || Array.isArray(db.sessions)) db.sessions = {};
    },
  },
  {
    version: 2,
    name: 'أمان: تجزئة كلمات المرور، إسقاط الجلسات القديمة، createdBy للقاءات',
    up(db, ctx) {
      let hashed = 0;
      const seen = new Set();
      for (const u of db.users) {
        if (typeof u.password === 'string') {
          const weak = checkPasswordPolicy(u.password, { username: u.username });
          u.passwordHash = ctx.hashSync(u.password);
          delete u.password;
          hashed += 1;
          if (weak) {
            if (ctx.isProd) u.mustChangePassword = true;
            else ctx.warnings.push(`الحساب «${u.username}» ما زال بكلمة مرورٍ ضعيفة (${weak}). غيّرها قبل أي نشر.`);
          }
        }
        const lower = String(u.username || '').toLowerCase();
        if (lower && lower !== u.username && !db.users.some((x) => x !== u && x.username === lower) && !seen.has(lower)) {
          u.username = lower;
        }
        seen.add(u.username);
      }
      // رموز الجلسات القديمة كانت مخزنة بنصها الخام في الملف: تُعتبر مكشوفة وتُلغى.
      const dropped = Object.keys(db.sessions).length;
      db.sessions = {};
      let patched = 0;
      for (const m of db.meetings) {
        if (!m.createdBy) { m.createdBy = m.studentId; patched += 1; }
      }
      ctx.warnings.push(`تم تجزئة ${hashed} كلمة مرور، وإلغاء ${dropped} جلسة قديمة، وإصلاح ${patched} لقاء بلا createdBy.`);
    },
  },
];

const CURRENT_VERSION = migrations[migrations.length - 1].version;

function migrate(db, ctx) {
  const applied = [];
  for (const m of migrations) {
    if ((db.schemaVersion || 0) < m.version) {
      m.up(db, ctx);
      db.schemaVersion = m.version;
      applied.push(`v${m.version}: ${m.name}`);
    }
  }
  return applied;
}

/** فحص الاتساق المرجعي: يُرجع قائمة تحذيرات (لا يرمي ولا يعدّل). */
function checkIntegrity(db) {
  const warn = [];
  const ids = new Set(db.users.map((u) => u.id));
  const userOk = (id) => ids.has(id);
  for (const k of COLLECTIONS) {
    const seen = new Set();
    for (const row of db[k]) {
      if (row && row.id !== undefined) {
        if (seen.has(row.id)) warn.push(`${k}: معرّف مكرر ${row.id}`);
        seen.add(row.id);
      }
    }
  }
  db.assignments.forEach((a) => { if (!userOk(a.studentId) || !userOk(a.supervisorId)) warn.push(`assignment يشير إلى مستخدم غير موجود (${a.studentId}→${a.supervisorId})`); });
  db.chapters.forEach((c) => { if (!userOk(c.studentId)) warn.push(`chapter ${c.id}: طالب غير موجود`); });
  db.messages.forEach((m) => { if (!userOk(m.fromId) || !userOk(m.toId)) warn.push(`message ${m.id}: طرف غير موجود`); });
  db.meetings.forEach((m) => { if (!userOk(m.studentId) || !userOk(m.supervisorId)) warn.push(`meeting ${m.id}: طرف غير موجود`); });
  db.groups.forEach((g) => g.studentIds.forEach((s) => { if (!userOk(s)) warn.push(`group ${g.id}: عضو غير موجود ${s}`); }));
  db.users.forEach((u) => {
    if (u.groupId) {
      const g = db.groups.find((x) => x.id === u.groupId);
      if (!g || !g.studentIds.includes(u.id)) warn.push(`user ${u.username}: groupId لا يطابق عضوية الفوج`);
    }
  });
  db.groupTasks.forEach((t) => {
    const g = db.groups.find((x) => x.id === t.groupId);
    if (!g) warn.push(`task ${t.id}: فوج غير موجود`);
    else if (!g.studentIds.includes(t.assigneeId)) warn.push(`task ${t.id}: المسؤول ليس عضواً في الفوج`);
  });
  return warn;
}

module.exports = { migrate, checkIntegrity, CURRENT_VERSION, COLLECTIONS };
