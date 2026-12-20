import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { fmtDateTime, fmtDay, fmtScore } from '../lib/format.js';
import { card, emptyState, pageHeader } from '../lib/ui.js';

const stat = (value, label, href) => h('a', { class: 'stat', href }, h('strong', { class: 'stat-value', text: String(value) }), h('span', { class: 'stat-label', text: label }));

export default async function dashboard({ root, user, signal }) {
  const data = await api('/dashboard', { signal });
  const stats = h('div', { class: 'stats' });

  if (data.role === 'student') {
    stats.append(
      stat(data.chapters.total, 'فصول المذكرة', '#/chapters'),
      stat(data.chapters.approved, 'فصول معتمدة', '#/chapters'),
      stat(data.chapters.corrections, 'تنتظر تصحيحك', '#/chapters'),
      stat(data.unreadMessages, 'رسائل غير مقروءة', '#/messages'));
  } else if (data.role === 'supervisor') {
    stats.append(
      stat(data.students, 'طلبة تحت إشرافك', '#/chapters'),
      stat(data.toReview, 'فصول بانتظار المراجعة', '#/chapters'),
      stat(data.meetingRequests, 'طلبات لقاء بانتظار تأكيدك', '#/meetings'),
      stat(data.unreadMessages, 'رسائل غير مقروءة', '#/messages'));
  } else if (data.role === 'admin') {
    stats.append(
      stat(data.users.students, 'طلبة', '#/admin'),
      stat(data.users.supervisors, 'أساتذة مشرفون', '#/admin'),
      stat(data.pendingDocuments, 'وثائق بانتظار التصديق', '#/documents'),
      stat(data.groups, 'أفواج عمل', '#/groups'));
  } else {
    stats.append(stat(data.references, 'مراجع في المكتبة', '#/library'));
  }

  const panels = [];
  if (data.upcomingMeetings) {
    panels.push(card(h('h2', { text: 'اللقاءات القادمة' }),
      data.upcomingMeetings.length
        ? h('ul', { class: 'plain-list' }, data.upcomingMeetings.map((m) => h('li', {}, h('strong', { text: m.title }), h('span', { class: 'muted', text: `${fmtDateTime(m.date)} · ${m.mode}` }))))
        : emptyState('لا توجد لقاءات قادمة.'),
      h('a', { class: 'link', href: '#/meetings', text: 'إدارة اللقاءات' })));
  }
  panels.push(card(h('h2', { text: 'الرزنامة الرسمية' }),
    data.nextEvents && data.nextEvents.length
      ? h('ul', { class: 'plain-list' }, data.nextEvents.map((e) => h('li', {}, h('strong', { text: e.title }), h('span', { class: 'muted', text: fmtDay(e.date) }))))
      : emptyState('لا توجد مواعيد قادمة.'),
    h('a', { class: 'link', href: '#/calendar', text: 'عرض الرزنامة كاملة' })));
  if (data.role === 'student' && data.groupTasks && data.groupTasks.total) {
    panels.push(card(h('h2', { text: 'مهام فوج العمل' }),
      h('p', { text: `أُنجزت ${data.groupTasks.done} من ${data.groupTasks.total} مهام` }),
      h('progress', { max: String(data.groupTasks.total), value: String(data.groupTasks.done), 'aria-label': 'نسبة إنجاز مهام الفوج' }),
      h('a', { class: 'link', href: '#/groups', text: 'فتح فضاء الفوج' })));
  }
  if (data.role === 'student' && data.evaluationsAvg !== null && data.evaluationsAvg !== undefined) {
    panels.push(card(h('h2', { text: 'متوسط تقييماتك' }), h('p', { class: 'big-number', text: fmtScore(data.evaluationsAvg) }),
      h('a', { class: 'link', href: '#/evaluations', text: 'عرض التقييمات' })));
  }

  root.replaceChildren(
    pageHeader(`مرحبًا ${user.name}`, 'ملخّص نشاطك داخل المنصة'),
    stats,
    h('div', { class: 'grid-2' }, panels));
}
