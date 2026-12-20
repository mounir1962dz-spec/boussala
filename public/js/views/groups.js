import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { dateInputToIso, fmtDateTime, fmtDay, isPast } from '../lib/format.js';
import { avatar, card, emptyState, field, fieldGrid, input, onSubmit, pageHeader, reportError, roleBadge, select, textarea, toast } from '../lib/ui.js';

export default async function groups(ctx) {
  const id = ctx.params.get('id');
  return id ? detail(ctx, id) : overview(ctx);
}

async function overview({ root, user, signal }) {
  const list = await api('/groups', { signal });
  root.replaceChildren(
    pageHeader('أفواج العمل', 'التنسيق الجماعي للمذكرات المشتركة ومشاريع المؤسسات الناشئة'),
    list.length
      ? h('div', { class: 'grid-2' }, list.map((g) => card(
        h('h2', { text: g.name, dir: 'auto' }), h('p', { class: 'muted', text: g.topic, dir: 'auto' }),
        h('p', { text: `المشرف: ${g.supervisorName} · الأعضاء: ${g.members.length}` }),
        h('a', { class: 'btn btn-secondary btn-sm', href: `#/groups?id=${encodeURIComponent(g.id)}`, text: 'فتح فضاء الفوج' }))))
      : emptyState(user.role === 'admin' ? 'لا توجد أفواج. يمكنك إنشاء فوج من لوحة الإدارة.' : 'لست عضوًا في أي فوج بعد.'));
}

async function detail({ root, user, signal, onCleanup, reload }, groupId) {
  const g = await api(`/groups/${encodeURIComponent(groupId)}`, { signal });
  const isLead = g.supervisorId === user.id || user.role === 'admin';

  /* المهام */
  const tasksEl = h('ul', { class: 'task-list' });
  for (const t of g.tasks) {
    const canToggle = isLead || t.assigneeId === user.id;
    const box = h('input', { type: 'checkbox', checked: t.done, disabled: !canToggle, id: `task-${t.id}` });
    box.addEventListener('change', async () => {
      box.disabled = true;
      try {
        await api(`/tasks/${encodeURIComponent(t.id)}`, { method: 'PATCH', body: { done: box.checked } });
        toast(box.checked ? 'تم إنجاز المهمة.' : 'أُعيد فتح المهمة.', 'success');
        reload();
      } catch (err) { box.checked = !box.checked; box.disabled = false; reportError(err); }
    });
    tasksEl.append(h('li', { class: 'task' },
      box, h('label', { for: box.id, class: t.done ? 'is-done' : '', text: t.title, dir: 'auto' }),
      h('span', { class: 'spacer' }), roleBadge(t.assigneeName),
      t.dueDate ? h('span', { class: `muted${!t.done && isPast(t.dueDate) ? ' is-late' : ''}`, text: `${fmtDay(t.dueDate)}${!t.done && isPast(t.dueDate) ? ' (متأخرة)' : ''}` }) : null,
      !canToggle ? h('span', { class: 'sr-only', text: 'لا تملك صلاحية تغيير هذه المهمة' }) : null));
  }

  const taskTitle = input({ required: true, maxlength: '200' });
  const assignee = select((isLead ? g.members : g.members.filter((m) => m.id === user.id)).map((m) => ({ value: m.id, label: m.name })));
  const due = input({ type: 'date', dir: 'ltr' });
  const taskForm = h('form', { class: 'stack', novalidate: true }, h('h3', { text: 'إضافة مهمة' }),
    fieldGrid(field('عنوان المهمة', taskTitle), field('المسؤول', assignee), field('تاريخ الاستحقاق (اختياري)', due)),
    h('div', {}, h('button', { type: 'submit', class: 'btn btn-primary btn-sm', text: 'إضافة المهمة' })));
  onSubmit(taskForm, async () => {
    if (!taskTitle.value.trim()) { toast('عنوان المهمة مطلوب.', 'error'); taskTitle.focus(); return; }
    await api(`/groups/${encodeURIComponent(g.id)}/tasks`, { method: 'POST', body: { title: taskTitle.value.trim(), assigneeId: assignee.value, dueDate: due.value ? dateInputToIso(due.value) : null } });
    toast('تمت إضافة المهمة.', 'success');
    reload();
  });

  /* الدردشة */
  const log = h('div', { class: 'chat-log', role: 'log', 'aria-label': 'رسائل الفوج', tabindex: '0' });
  let signature = '';
  let seq = 0;
  const drawMessages = (messages, forceScroll) => {
    const sig = messages.map((m) => m.id).join(',');
    if (sig === signature) return;
    signature = sig;
    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    log.replaceChildren(...(messages.length ? messages.map((m) => {
      const mine = m.fromId === user.id;
      return h('div', { class: `bubble ${mine ? 'mine' : 'theirs'}` },
        h('p', { class: 'bubble-text', text: m.text, dir: 'auto' }),
        h('span', { class: 'bubble-meta', text: `${mine ? 'أنت' : m.fromName} · ${fmtDateTime(m.createdAt)}` }));
    }) : [emptyState('لا رسائل في الفوج بعد.')]));
    if (forceScroll || nearBottom) log.scrollTop = log.scrollHeight;
  };
  drawMessages(g.messages, true);

  async function refreshMessages(force) {
    const mine = ++seq;
    const fresh = await api(`/groups/${encodeURIComponent(g.id)}`, { signal });
    if (mine === seq) drawMessages(fresh.messages, force);
  }
  const timer = setInterval(() => { if (!document.hidden) refreshMessages(false).catch(() => {}); }, 10000);
  onCleanup(() => clearInterval(timer));

  const text = textarea({ rows: 2, maxlength: '2000', required: true, 'aria-label': 'رسالة إلى الفوج', placeholder: 'اكتب رسالة للفوج…', dir: 'auto' });
  const composer = h('form', { class: 'composer' }, text, h('button', { type: 'submit', class: 'btn btn-primary', text: 'إرسال' }));
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); composer.requestSubmit(); } });
  onSubmit(composer, async () => {
    const value = text.value.trim();
    if (!value) return;
    await api(`/groups/${encodeURIComponent(g.id)}/messages`, { method: 'POST', body: { text: value } });
    text.value = '';
    await refreshMessages(true);
  });

  root.replaceChildren(
    h('p', { class: 'back-link' }, h('a', { href: '#/groups', text: '← العودة إلى الأفواج' })),
    pageHeader(g.name, g.topic),
    h('div', { class: 'grid-2' },
      card(h('h2', { text: 'الأعضاء' }), h('p', { text: `المشرف: ${g.supervisorName}` }),
        h('ul', { class: 'member-list' }, g.members.map((m) => h('li', {}, avatar(m.name), h('span', { text: m.name }))))),
      card(h('h2', { text: 'مهام الفوج' }), g.tasks.length ? tasksEl : emptyState('لا مهام بعد.'), taskForm)),
    card(h('h2', { text: 'دردشة الفوج' }), log, composer));
}
