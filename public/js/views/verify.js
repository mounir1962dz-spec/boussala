import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { fmtDateTime } from '../lib/format.js';
import { field, input, onSubmit, pageHeader } from '../lib/ui.js';

export default function verify({ root, params, user, signal }) {
  const code = input({ required: true, dir: 'ltr', class: 'ltr', placeholder: 'BOUSSALA-XXXXXXXXXX', autocapitalize: 'characters', spellcheck: 'false', value: params.get('code') || '' });
  const result = h('div', { class: 'verify-result', 'aria-live': 'polite' });
  const form = h('form', { class: 'card' },
    field('رمز التصديق الرقمي', code, { hint: 'الرمز مطبوع في أسفل الوثيقة المصدّقة، ويبدأ بـ BOUSSALA.' }),
    h('button', { type: 'submit', class: 'btn btn-primary', text: 'تحقق' }));

  async function check() {
    const value = code.value.trim();
    if (!value) { result.replaceChildren(h('p', { class: 'form-error', text: 'أدخل رمز التصديق.' })); return; }
    try {
      const data = await api(`/documents/verify/${encodeURIComponent(value)}`, { anonymous: true, signal });
      result.replaceChildren(h('section', { class: 'card verify-ok' },
        h('h2', { text: 'وثيقة أصلية ومصدّقة' }),
        h('dl', { class: 'facts' },
          h('div', {}, h('dt', { text: 'الوثيقة' }), h('dd', { text: data.documentName })),
          h('div', {}, h('dt', { text: 'صاحب الوثيقة' }), h('dd', { text: data.studentName })),
          h('div', {}, h('dt', { text: 'تاريخ التصديق' }), h('dd', { text: fmtDateTime(data.validatedAt) })),
          h('div', {}, h('dt', { text: 'الجهة المصدِّرة' }), h('dd', { text: data.issuer })),
          h('div', {}, h('dt', { text: 'الرمز' }), h('dd', { class: 'ltr', dir: 'ltr', text: data.code })))));
    } catch (err) {
      result.replaceChildren(h('p', { class: 'form-error', role: 'alert', text: err.status === 404 ? 'الرمز غير صحيح أو لم يصدر عن المنصة.' : err.message }));
    }
  }
  onSubmit(form, check);

  root.replaceChildren(
    user ? null : h('p', { class: 'back-link' }, h('a', { href: '#/', text: '← العودة إلى تسجيل الدخول' })),
    h('div', { class: user ? '' : 'narrow' }, pageHeader('التحقق من وثيقة', 'أدخل رمز التصديق للتأكد من أصالة وثيقة صادرة عن المنصة.'), form, result));
  if (params.get('code')) check();
}
