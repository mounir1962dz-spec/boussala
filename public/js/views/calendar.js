import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { dateInputToIso, fmtDay, isPast } from '../lib/format.js';
import { action, button, card, confirmDialog, emptyState, field, fieldGrid, input, onSubmit, pageHeader, textarea, toast } from '../lib/ui.js';

export default async function calendar({ root, user, signal, reload }) {
  const isAdmin = user.role === 'admin';
  const events = await api('/calendar/events', { signal });
  const upcoming = events.filter((e) => !isPast(e.date) || fmtDay(e.date) === fmtDay(new Date().toISOString()));
  const past = events.filter((e) => !upcoming.includes(e)).reverse();

  const eventItem = (e) => h('li', { class: 'event' },
    h('div', {}, h('h3', { text: e.title }), h('p', { class: 'muted', text: fmtDay(e.date) }), e.description ? h('p', { text: e.description }) : null),
    isAdmin ? action(button('حذف', { variant: 'danger', small: true, 'aria-label': `حذف الحدث: ${e.title}` }), async () => {
      if (!(await confirmDialog(`حذف «${e.title}» من الرزنامة؟`, { confirmText: 'حذف', danger: true }))) return;
      await api(`/calendar/events/${e.id}`, { method: 'DELETE' });
      toast('تم حذف الحدث.', 'success');
      reload();
    }) : null);

  let form = null;
  if (isAdmin) {
    const title = input({ required: true, maxlength: '150' });
    const date = input({ type: 'date', required: true });
    const description = textarea({ maxlength: '1000', rows: 2 });
    form = h('form', { class: 'card stack' }, h('h2', { text: 'إضافة حدث إلى الرزنامة الرسمية' }),
      fieldGrid(field('العنوان', title), field('التاريخ', date)),
      field('الوصف (اختياري)', description),
      h('div', {}, h('button', { type: 'submit', class: 'btn btn-primary', text: 'إضافة الحدث' })));
    onSubmit(form, async () => {
      const iso = dateInputToIso(date.value);
      if (!title.value.trim() || !iso) { toast('العنوان والتاريخ الصحيح مطلوبان.', 'error'); return; }
      await api('/calendar/events', { method: 'POST', body: { title: title.value.trim(), date: iso, description: description.value.trim() } });
      toast('تمت إضافة الحدث.', 'success');
      reload();
    });
  }

  root.replaceChildren(
    pageHeader('الرزنامة الرسمية', 'الآجال والمواعيد الرسمية للإشراف الأكاديمي ومناقشات المذكرات'),
    form,
    card(h('h2', { text: 'المواعيد القادمة' }), upcoming.length ? h('ul', { class: 'timeline' }, upcoming.map(eventItem)) : emptyState('لا توجد مواعيد قادمة.')),
    past.length ? card(h('h2', { text: 'مواعيد سابقة' }), h('ul', { class: 'timeline is-past' }, past.map(eventItem))) : null);
}
