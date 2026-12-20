'use strict';
const { studentsOf, findUser } = require('../policy');
const { upcoming } = require('./dashboard');

/**
 * التنبيهات مشتقة من الحالة (لا تُخزَّن). كل عنصر له معرّف ثابت،
 * والحقل actionable يعني أنه ينتظر إجراءً من المستخدم (يُحتسب في شارة الجرس).
 */
function buildNotifications(db, me) {
  const items = [];
  const push = (id, type, text, date, link, actionable = false) => items.push({ id, type, text, date, link, actionable });

  // رسائل غير مقروءة مجمّعة حسب المرسل.
  const unreadBySender = new Map();
  db.messages.filter((m) => m.toId === me.id && !(m.readBy || []).includes(me.id)).forEach((m) => {
    const e = unreadBySender.get(m.fromId) || { n: 0, last: m.createdAt };
    e.n += 1;
    if (m.createdAt > e.last) e.last = m.createdAt;
    unreadBySender.set(m.fromId, e);
  });
  unreadBySender.forEach((e, fromId) => {
    const from = findUser(db, fromId);
    push(`msg:${fromId}`, 'message', e.n === 1 ? `رسالة جديدة من ${from ? from.name : 'مستخدم'}` : `${e.n} رسائل جديدة من ${from ? from.name : 'مستخدم'}`,
      e.last, `/messages?with=${fromId}`, true);
  });

  const myMeetings = db.meetings.filter((m) => (m.studentId === me.id || m.supervisorId === me.id) && m.status !== 'cancelled');
  myMeetings.filter((m) => m.status === 'pending' && m.createdBy !== me.id).forEach((m) => {
    push(`mreq:${m.id}`, 'meeting', `طلب لقاء بانتظار تأكيدك: ${m.title}`, m.createdAt, '/meetings', true);
  });
  upcoming(myMeetings.filter((m) => m.status === 'confirmed'), 'date', 2).forEach((m) => {
    push(`mup:${m.id}`, 'meeting', `لقاء قادم: ${m.title}`, m.date, '/meetings');
  });

  if (me.role === 'student') {
    db.chapters.filter((c) => c.studentId === me.id && ['approved', 'corrections'].includes(c.status)).forEach((c) => {
      push(`ch:${c.id}`, 'chapter', c.status === 'approved' ? `تم اعتماد: ${c.title}` : `تصحيحات مطلوبة: ${c.title}`,
        c.updatedAt, '/chapters', c.status === 'corrections');
    });
    db.documentRequests.filter((d) => d.studentId === me.id && d.status === 'validated').forEach((d) => {
      const t = db.documentTemplates.find((x) => x.id === d.templateId);
      push(`doc:${d.id}`, 'document', `تم تصديق وثيقة: ${t ? t.name : ''}`, d.validatedAt, '/documents');
    });
  }

  if (me.role === 'supervisor') {
    const studentIds = new Set(studentsOf(db, me.id).map((s) => s.id));
    db.chapters.filter((c) => studentIds.has(c.studentId) && c.status === 'submitted').forEach((c) => {
      const s = findUser(db, c.studentId);
      push(`rev:${c.id}`, 'chapter', `فصل بانتظار المراجعة من ${s ? s.name : 'طالب'}`, c.submittedAt, '/chapters', true);
    });
  }

  if (me.role === 'admin') {
    db.documentRequests.filter((d) => d.status === 'pending').forEach((d) => {
      const s = findUser(db, d.studentId);
      push(`pend:${d.id}`, 'document', `طلب وثيقة بانتظار التصديق من ${s ? s.name : 'طالب'}`, d.createdAt, '/admin', true);
    });
  }

  upcoming(db.calendarEvents, 'date', 3).forEach((e) => push(`ev:${e.id}`, 'event', `الرزنامة: ${e.title}`, e.date, '/calendar'));

  items.sort((a, b) => Number(b.actionable) - Number(a.actionable) || Date.parse(b.date) - Date.parse(a.date));
  return items.slice(0, 20);
}

module.exports = { buildNotifications };
