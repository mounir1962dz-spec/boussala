import { request } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { action, button, card, confirmDialog, emptyState, field, fieldGrid, input, onSubmit, pageHeader, reportError, select, toast } from '../lib/ui.js';

const PAGE = 24;
const TYPES = [{ value: 'مقال', label: 'مقال' }, { value: 'دراسة', label: 'دراسة' }, { value: 'مذكرة', label: 'مذكرة / أطروحة' }, { value: 'كتاب', label: 'كتاب' }];

export default async function library({ root, user, signal, onCleanup }) {
  const canManage = ['library', 'admin'].includes(user.role);
  const q = input({ type: 'search', maxlength: '100', placeholder: 'عنوان، مؤلف أو مصدر…', autocomplete: 'off' });
  const list = h('div', { class: 'grid-2' });
  const summary = h('p', { class: 'muted', role: 'status' });
  const more = button('عرض المزيد', { variant: 'secondary', hidden: true });
  let items = [];
  let total = 0;
  let seq = 0;
  let timer = null;
  onCleanup(() => clearTimeout(timer));

  const refItem = (r) => card(
    h('h3', { text: r.title, dir: 'auto' }),
    h('p', { text: `${r.authors} (${r.year})`, dir: 'auto' }),
    h('p', { class: 'muted', text: [r.source, r.type].filter(Boolean).join(' · '), dir: 'auto' }),
    canManage ? action(button('حذف', { variant: 'danger', small: true, 'aria-label': `حذف المرجع: ${r.title}` }), async () => {
      if (!(await confirmDialog(`حذف المرجع «${r.title}» نهائيًا؟`, { confirmText: 'حذف', danger: true }))) return;
      await request(`/references/${r.id}`, { method: 'DELETE' });
      toast('تم حذف المرجع.', 'success');
      load(true);
    }) : null);

  async function load(reset) {
    const mine = ++seq; // يتجاهل رد بحث قديم وصل بعد بحث أحدث
    const offset = reset ? 0 : items.length;
    const query = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
    if (q.value.trim()) query.set('q', q.value.trim());
    try {
      const res = await request(`/references?${query}`, { signal });
      if (mine !== seq) return;
      items = reset ? res.data : items.concat(res.data);
      total = Number(res.headers.get('x-total-count')) || items.length;
      list.replaceChildren(...items.map(refItem));
      if (!items.length) list.replaceChildren(emptyState(q.value.trim() ? 'لا توجد نتائج مطابقة.' : 'المكتبة فارغة.'));
      summary.textContent = items.length ? `عرض ${items.length} من ${total} مرجعًا` : '';
      more.hidden = items.length >= total;
    } catch (err) { if (mine === seq) reportError(err); }
  }

  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => load(true), 300); });
  more.addEventListener('click', () => load(false));
  const searchForm = h('form', { class: 'card', role: 'search' }, field('بحث في المكتبة', q, { hint: 'البحث يتجاهل التشكيل والهمزات وفروق التاء المربوطة.' }));
  searchForm.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(timer); load(true); });

  let form = null;
  if (canManage) {
    const title = input({ required: true, maxlength: '300' });
    const authors = input({ required: true, maxlength: '300' });
    const year = input({ type: 'number', required: true, min: '1800', max: String(new Date().getFullYear() + 1), dir: 'ltr' });
    const source = input({ maxlength: '200' });
    const type = select(TYPES);
    form = h('form', { class: 'card stack' }, h('h2', { text: 'إضافة مرجع إلى المكتبة' }),
      fieldGrid(field('العنوان', title), field('المؤلفون', authors, { hint: 'بصيغة «اللقب، الاسم». افصل بين المؤلفين بفاصلة منقوطة.' }), field('السنة', year), field('المصدر (مجلة، ناشر…)', source), field('النوع', type)),
      h('div', {}, h('button', { type: 'submit', class: 'btn btn-primary', text: 'إضافة المرجع' })));
    onSubmit(form, async () => {
      await request('/references', { method: 'POST', body: { title: title.value.trim(), authors: authors.value.trim(), year: Number(year.value), source: source.value.trim(), type: type.value } });
      toast('تمت إضافة المرجع.', 'success');
      form.reset();
      load(true);
    });
  }

  root.replaceChildren(
    pageHeader('مكتبة المراجع والدراسات السابقة', canManage ? 'إدارة المراجع المتاحة للطلبة والمشرفين' : 'ابحث في المراجع المعتمدة من المكتبة الجامعية'),
    searchForm, form, summary, list, h('div', { class: 'center' }, more));
  await load(true);
}
