import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { ROLE_LABELS, fmtDateTime, localInputToIso, nowLocalInput, isPast } from '../lib/format.js';
import { action, badge, button, card, confirmDialog, emptyState, field, fieldGrid, input, onSubmit, pageHeader, select, toast } from '../lib/ui.js';

export default async function meetings({ root, user, signal, reload, refreshBell }) {
  const [list, users] = await Promise.all([api('/meetings', { signal }), api('/users', { signal })]);
  const contacts = users.filter((u) => (user.role === 'student' ? u.role === 'supervisor' : u.role === 'student'));

  const panel = h('div', { hidden: true });
  const toggle = button('جدولة لقاء جديد', { variant: 'primary', 'aria-expanded': 'false', 'aria-controls': 'meeting-form' });
  toggle.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) panel.querySelector('select, input')?.focus();
  });

  if (!contacts.length) {
    panel.append(card(emptyState(user.role === 'student' ? 'لم يُكلَّف لك مشرف بعد. تواصل مع الإدارة.' : 'لا يوجد طلبة مكلَّفون بك.')));
  } else {
    const contact = select(contacts.map((c) => ({ value: c.id, label: `${c.name} (${ROLE_LABELS[c.role]})` })));
    const title = input({ required: true, maxlength: '150' });
    const date = input({ type: 'datetime-local', required: true, min: nowLocalInput(), dir: 'ltr' });
    const mode = select([{ value: 'حضوري', label: 'حضوري' }, { value: 'عن بعد', label: 'عن بعد' }]);
    const place = input({ maxlength: '200', placeholder: 'القاعة أو رابط الجلسة' });
    const form = h('form', { id: 'meeting-form', class: 'card stack', novalidate: true }, h('h2', { text: 'لقاء إشرافي جديد' }),
      fieldGrid(field('المحاور', contact), field('عنوان اللقاء', title),
        field('التاريخ والوقت', date, { hint: 'بتوقيت الجزائر (UTC+1).' }), field('النمط', mode), field('المكان أو الرابط', place)),
      h('div', {}, h('button', { type: 'submit', class: 'btn btn-primary', text: 'إرسال الطلب' })));
    onSubmit(form, async () => {
      const iso = localInputToIso(date.value);
      if (!title.value.trim()) { toast('عنوان اللقاء مطلوب.', 'error'); title.focus(); return; }
      if (!iso) { toast('حدّد تاريخ اللقاء ووقته.', 'error'); date.focus(); return; }
      if (isPast(iso, Date.now() - 5 * 60000)) { toast('لا يمكن جدولة لقاء في وقت ماضٍ.', 'error'); date.focus(); return; }
      await api('/meetings', { method: 'POST', body: { with: contact.value, title: title.value.trim(), date: iso, mode: mode.value, location: place.value.trim() } });
      toast('تم إرسال طلب اللقاء.', 'success');
      refreshBell();
      reload();
    });
    panel.append(form);
  }

  const item = (m) => {
    const other = user.role === 'student' ? m.supervisorName : m.studentName;
    const awaitingMe = m.status === 'pending' && m.createdBy !== user.id;
    return card(
      h('div', { class: 'row' }, h('h3', { text: m.title, dir: 'auto' }), badge(m.status), h('span', { class: 'spacer' })),
      h('p', { class: 'muted', text: `مع ${other} · ${fmtDateTime(m.date)} · ${m.mode}` }),
      m.location ? h('p', { text: `المكان: ${m.location}`, dir: 'auto' }) : null,
      m.status === 'pending' && !awaitingMe ? h('p', { class: 'muted', text: 'بانتظار تأكيد الطرف الآخر.' }) : null,
      h('div', { class: 'row' },
        awaitingMe ? action(button('تأكيد اللقاء', { variant: 'success', small: true }), async () => {
          await api(`/meetings/${m.id}`, { method: 'PATCH', body: { action: 'confirm' } });
          toast('تم تأكيد اللقاء.', 'success'); refreshBell(); reload();
        }) : null,
        m.status !== 'cancelled' ? action(button('إلغاء اللقاء', { variant: 'danger', small: true, 'aria-label': `إلغاء اللقاء: ${m.title}` }), async () => {
          if (!(await confirmDialog(`إلغاء اللقاء «${m.title}»؟`, { confirmText: 'إلغاء اللقاء', danger: true }))) return;
          await api(`/meetings/${m.id}`, { method: 'PATCH', body: { action: 'cancel' } });
          toast('تم إلغاء اللقاء.', 'info'); refreshBell(); reload();
        }) : null));
  };

  const active = list.filter((m) => m.status !== 'cancelled' && !isPast(m.date));
  const rest = list.filter((m) => !active.includes(m)).reverse();

  root.replaceChildren(
    pageHeader('اللقاءات الإشرافية', 'جدولة اللقاءات وتأكيدها في إطار رسمي موحّد', toggle), panel,
    h('h2', { class: 'section-title', text: 'اللقاءات القادمة' }),
    active.length ? h('div', { class: 'stack' }, active.map(item)) : emptyState('لا توجد لقاءات قادمة.'),
    rest.length ? [h('h2', { class: 'section-title', text: 'اللقاءات السابقة والملغاة' }), h('div', { class: 'stack' }, rest.map(item))] : null);
}
