import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { fmtDateTime } from '../lib/format.js';
import { action, badge, button, card, confirmDialog, emptyState, pageHeader, toast } from '../lib/ui.js';

export default async function documents({ root, user, signal, reload, refreshBell }) {
  const isAdmin = user.role === 'admin';
  const [templates, requests] = await Promise.all([api('/documents/templates', { signal }), api('/documents/requests', { signal })]);
  const pendingTemplates = new Set(requests.filter((r) => r.status === 'pending').map((r) => r.templateId));

  const templateCards = templates.map((t) => card(
    h('h3', { text: t.name }), h('p', { class: 'muted', text: t.description }),
    isAdmin ? null : pendingTemplates.has(t.id)
      ? h('p', {}, badge('pending', 'طلبك قيد الدراسة'))
      : action(button('طلب هذه الوثيقة', { variant: 'primary', small: true }), async () => {
        await api('/documents/requests', { method: 'POST', body: { templateId: t.id } });
        toast('تم إرسال طلبك إلى الإدارة.', 'success');
        reload();
      })));

  const requestCards = requests.map((r) => card(
    h('div', { class: 'row' }, h('h3', { text: r.templateName }), badge(r.status), h('span', { class: 'spacer' }), isAdmin ? h('span', { class: 'muted', text: r.studentName }) : null),
    r.note ? h('p', { class: 'muted', text: `ملاحظة الطالب: ${r.note}` }) : null,
    h('p', { class: 'muted', text: `تاريخ الطلب: ${fmtDateTime(r.createdAt)}` }),
    r.status === 'validated' ? h('div', { class: 'stack-sm' },
      h('p', {}, 'رمز التصديق: ', h('bdi', { class: 'code', dir: 'ltr', text: r.certificationCode })),
      h('div', { class: 'row' },
        h('a', { class: 'btn btn-success btn-sm', href: `/api/documents/certified/${r.id}/download`, download: '', text: 'تنزيل الوثيقة المصدّقة' }),
        h('a', { class: 'btn btn-ghost btn-sm', href: `#/verify?code=${encodeURIComponent(r.certificationCode)}`, text: 'صفحة التحقق' }))) : null,
    isAdmin && r.status === 'pending'
      ? action(button('تصديق الوثيقة', { variant: 'primary', small: true }), async () => {
        if (!(await confirmDialog(`تصديق «${r.templateName}» للطالب ${r.studentName}؟ سيُصدر رمز تصديق رقمي.`, { confirmText: 'تصديق' }))) return;
        await api(`/documents/requests/${r.id}/validate`, { method: 'POST' });
        toast('تم التصديق وإصدار الرمز.', 'success');
        refreshBell();
        reload();
      }) : null));

  root.replaceChildren(
    pageHeader('الوثائق الإدارية', isAdmin ? 'تصديق طلبات الوثائق وإصدار النسخ المصدّقة رقميًا' : 'نماذج جاهزة وطلبات وثائق مصدّقة رقميًا'),
    h('h2', { class: 'section-title', text: isAdmin ? 'طلبات الوثائق' : 'طلباتي' }),
    requestCards.length ? h('div', { class: 'stack' }, requestCards) : emptyState('لا توجد طلبات.'),
    h('h2', { class: 'section-title', text: 'نماذج الوثائق المتاحة' }),
    h('div', { class: 'grid-2' }, templateCards),
    h('p', { class: 'muted' }, 'للتحقق من وثيقة وصلتك من جهة أخرى: ', h('a', { href: '#/verify', text: 'صفحة التحقق' })));
}
