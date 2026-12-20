import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { button, card, copyText, field, fieldGrid, input, onSubmit, pageHeader, select, toast } from '../lib/ui.js';

export default async function apa({ root, signal }) {
  const guide = await api('/apa/guide', { signal });
  const authors = input({ required: true, maxlength: '300', placeholder: 'أبو دف، محمود خليل' });
  const year = input({ type: 'number', required: true, min: '1000', max: String(new Date().getFullYear() + 1), dir: 'ltr' });
  const title = input({ required: true, maxlength: '300' });
  const source = input({ maxlength: '200', placeholder: 'المجلة أو الناشر أو الجامعة' });
  const type = select([{ value: 'article', label: 'مقال في مجلة' }, { value: 'book', label: 'كتاب' }, { value: 'thesis', label: 'مذكرة / أطروحة' }]);
  const output = h('div', { class: 'apa-output', hidden: true, 'aria-live': 'polite' });

  const form = h('form', { class: 'stack' },
    fieldGrid(field('المؤلفون', authors, { hint: 'افصل بين المؤلفين بفاصلة منقوطة (؛ أو ;)' }), field('السنة', year), field('العنوان', title), field('المصدر', source), field('نوع المرجع', type)),
    h('div', {}, h('button', { type: 'submit', class: 'btn btn-primary', text: 'توليد الاقتباس' })));

  onSubmit(form, async () => {
    const res = await api('/apa/format', { method: 'POST', body: { authors: authors.value.trim(), year: Number(year.value), title: title.value.trim(), source: source.value.trim(), type: type.value } });
    output.hidden = false;
    output.replaceChildren(
      h('p', {}, h('strong', { text: 'المرجع في القائمة: ' }), h('span', { text: res.citation, dir: 'auto' })),
      h('p', {}, h('strong', { text: 'الاقتباس داخل النص: ' }), h('span', { text: res.inText, dir: 'auto' })),
      h('div', { class: 'row' },
        button('نسخ المرجع', { variant: 'secondary', small: true, onclick: async () => toast((await copyText(res.citation)) ? 'تم نسخ المرجع.' : 'تعذّر النسخ، حدّد النص يدويًا.', 'info') }),
        button('نسخ الاقتباس', { variant: 'secondary', small: true, onclick: async () => toast((await copyText(res.inText)) ? 'تم نسخ الاقتباس.' : 'تعذّر النسخ، حدّد النص يدويًا.', 'info') })));
  });

  root.replaceChildren(
    pageHeader('دليل التوثيق APA 7', 'دليل موحّد ومولّد اقتباسات يخفف عبء التصحيح'),
    card(h('h2', { text: 'مولّد الاقتباس' }), form, output),
    card(h('h2', { text: 'أقسام الدليل' }), h('div', { class: 'stack-sm' }, guide.map((g) => h('details', { class: 'accordion' },
      h('summary', { text: g.title }), h('p', { text: g.content, dir: 'auto' }))))));
}
