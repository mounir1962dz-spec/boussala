import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { STATUS_LABELS, fmtDateTime } from '../lib/format.js';
import { action, badge, button, card, confirmDialog, emptyState, field, input, onSubmit, pageHeader, select, textarea, toast } from '../lib/ui.js';

export default async function chapters({ root, user, signal, reload, refreshBell }) {
  const isStudent = user.role === 'student';
  const list = await api('/chapters', { signal });

  const newPanel = h('div', { hidden: true });
  const toggle = isStudent ? button('فصل جديد', { variant: 'primary', 'aria-expanded': 'false', 'aria-controls': 'chapter-new' }) : null;
  if (isStudent) {
    const title = input({ required: true, maxlength: '200' });
    const content = textarea({ rows: 8, maxlength: '100000', dir: 'auto' });
    const form = h('form', { id: 'chapter-new', class: 'card stack', novalidate: true }, h('h2', { text: 'فصل جديد' }),
      field('عنوان الفصل', title), field('المحتوى', content, { hint: 'يمكنك حفظه مسودةً ثم إتمامه لاحقًا قبل الإيداع.' }),
      h('div', {}, h('button', { type: 'submit', class: 'btn btn-primary', text: 'حفظ كمسودة' })));
    onSubmit(form, async () => {
      if (!title.value.trim()) { toast('عنوان الفصل مطلوب.', 'error'); title.focus(); return; }
      await api('/chapters', { method: 'POST', body: { title: title.value.trim(), content: content.value } });
      toast('تم حفظ الفصل كمسودة.', 'success');
      reload();
    });
    newPanel.append(form);
    toggle.addEventListener('click', () => {
      newPanel.hidden = !newPanel.hidden;
      toggle.setAttribute('aria-expanded', String(!newPanel.hidden));
      if (!newPanel.hidden) title.focus();
    });
  }

  const filter = select([{ value: '', label: 'كل الحالات' }, ...Object.keys(STATUS_LABELS).filter((s) => ['draft', 'submitted', 'corrections', 'approved'].includes(s)).map((s) => ({ value: s, label: STATUS_LABELS[s] }))]);
  const listEl = h('div', { class: 'stack' });

  function editForm(c, onDone) {
    const title = input({ required: true, maxlength: '200', value: c.title });
    const content = textarea({ rows: 10, maxlength: '100000', value: c.content, dir: 'auto' });
    const form = h('form', { class: 'stack edit-box', novalidate: true },
      field('عنوان الفصل', title), field('النص', content),
      h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn btn-primary btn-sm', text: 'حفظ التعديلات' }), button('إغلاق', { variant: 'ghost', small: true, onclick: onDone })));
    onSubmit(form, async () => {
      if (!title.value.trim()) { toast('عنوان الفصل مطلوب.', 'error'); return; }
      await api(`/chapters/${c.id}`, { method: 'PUT', body: { title: title.value.trim(), content: content.value } });
      toast('تم حفظ التعديلات.', 'success');
      reload();
    });
    return form;
  }

  function reviewForm(c) {
    const feedback = textarea({ rows: 3, maxlength: '5000', dir: 'auto' });
    const send = async (status) => {
      if (status === 'corrections' && !feedback.value.trim()) { toast('اكتب ملاحظاتك: الطالب يحتاجها ليعرف ما يصحّحه.', 'error'); feedback.focus(); return; }
      if (status === 'approved' && !(await confirmDialog(`اعتماد «${c.title}» نهائيًا؟`, { confirmText: 'اعتماد' }))) return;
      await api(`/chapters/${c.id}/review`, { method: 'POST', body: { status, feedback: feedback.value.trim() } });
      toast(status === 'approved' ? 'تم اعتماد الفصل.' : 'أُرسلت التصحيحات إلى الطالب.', 'success');
      refreshBell(); reload();
    };
    return h('div', { class: 'edit-box stack' }, h('h4', { text: 'مراجعة الفصل' }), field('ملاحظاتك للطالب', feedback),
      h('div', { class: 'row' },
        action(button('اعتماد الفصل', { variant: 'success', small: true }), () => send('approved')),
        action(button('طلب تصحيحات', { variant: 'primary', small: true }), () => send('corrections'))));
  }

  function chapterCard(c) {
    const canEdit = isStudent && ['draft', 'corrections'].includes(c.status);
    const editSlot = h('div', {});
    const editBtn = canEdit ? button('تعديل النص', { variant: 'secondary', small: true, 'aria-expanded': 'false' }) : null;
    if (editBtn) {
      const close = () => { editSlot.replaceChildren(); editBtn.setAttribute('aria-expanded', 'false'); editBtn.focus(); };
      editBtn.addEventListener('click', () => {
        if (editSlot.childElementCount) { close(); return; }
        editSlot.append(editForm(c, close));
        editBtn.setAttribute('aria-expanded', 'true');
        editSlot.querySelector('input').focus();
      });
    }
    return card(
      h('div', { class: 'row' }, h('h3', { text: c.title, dir: 'auto' }), badge(c.status), h('span', { class: 'badge badge-neutral', text: `الإصدار ${c.version}` }), h('span', { class: 'spacer' }),
        !isStudent ? h('span', { class: 'muted', text: c.studentName }) : null),
      h('p', { class: 'muted', text: `آخر تحديث: ${fmtDateTime(c.updatedAt)}` }),
      c.content ? h('details', { class: 'accordion' }, h('summary', { text: 'عرض نص الفصل' }), h('p', { class: 'pre', text: c.content, dir: 'auto' })) : h('p', { class: 'muted', text: 'لم يُكتب محتوى بعد.' }),
      c.feedback ? h('div', { class: 'alert alert-info' }, h('strong', { text: 'ملاحظات المشرف: ' }), h('span', { text: c.feedback, dir: 'auto' })) : null,
      h('div', { class: 'row' },
        editBtn,
        canEdit ? action(button(c.status === 'corrections' ? 'إيداع النسخة المصحّحة' : 'إيداع للمراجعة', { variant: 'primary', small: true }), async () => {
          if (!(await confirmDialog(`إيداع «${c.title}» للمراجعة؟ لن تتمكن من تعديله حتى يراجعه المشرف.`, { confirmText: 'إيداع' }))) return;
          await api(`/chapters/${c.id}/submit`, { method: 'POST' });
          toast('تم إيداع الفصل للمراجعة.', 'success'); refreshBell(); reload();
        }) : null),
      editSlot,
      !isStudent && c.status === 'submitted' ? reviewForm(c) : null);
  }

  function draw() {
    const shown = list.filter((c) => !filter.value || c.status === filter.value);
    listEl.replaceChildren(...(shown.length ? shown.map(chapterCard) : [emptyState(list.length ? 'لا توجد فصول بهذه الحالة.' : isStudent ? 'لم تُنشئ أي فصل بعد.' : 'لا توجد فصول لطلبتك بعد.')]));
  }
  filter.addEventListener('change', draw);
  draw();

  root.replaceChildren(
    pageHeader('فصول المذكرة', isStudent ? 'إيداع فصول مذكرتك ومتابعة تصحيحها واعتمادها' : 'مراجعة فصول طلبتك وتقديم الملاحظات', toggle),
    newPanel,
    list.length ? h('div', { class: 'toolbar' }, field('تصفية حسب الحالة', filter)) : null,
    listEl);
}
