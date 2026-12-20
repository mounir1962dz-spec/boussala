import { api, ApiError } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { button, field, input, onSubmit } from '../lib/ui.js';

export default function login({ root, notice, onSuccess }) {
  const username = input({ required: true, autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', dir: 'ltr', class: 'ltr' });
  const password = input({ type: 'password', required: true, autocomplete: 'current-password', dir: 'ltr', class: 'ltr' });
  const errorBox = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: 'login-form', novalidate: true },
    field('اسم المستخدم', username), field('كلمة المرور', password), errorBox,
    h('button', { type: 'submit', class: 'btn btn-primary btn-block', text: 'تسجيل الدخول' }));

  onSubmit(form, async () => {
    errorBox.textContent = '';
    if (!username.value.trim() || !password.value) {
      errorBox.textContent = 'أدخل اسم المستخدم وكلمة المرور.';
      (username.value.trim() ? password : username).focus();
      return;
    }
    try {
      const data = await api('/auth/login', { method: 'POST', anonymous: true, body: { username: username.value.trim(), password: password.value } });
      password.value = '';
      onSuccess(data.user);
    } catch (err) {
      password.value = '';
      errorBox.textContent = err instanceof ApiError && err.status === 429
        ? `${err.message}${err.retryAfter ? ` (بعد ${Math.ceil(err.retryAfter / 60)} دقيقة تقريبًا)` : ''}`
        : err.message;
      password.focus();
    }
  });
  // handler يعالج أخطاءه بنفسه؛ onSubmit تضيف toast فقط للأخطاء غير المعالجة.

  const demo = h('div', { class: 'demo' });
  api('/auth/demo-accounts', { anonymous: true }).then((accounts) => {
    if (!accounts.length) return;
    demo.append(h('details', {},
      h('summary', { text: 'حسابات العرض التجريبي' }),
      h('p', { class: 'hint', text: 'كلمة مرور حسابات العرض تُعرض مرة واحدة في طرفية الخادم عند أول تشغيل، أو يحددها المشرف التقني عبر BOUSSALA_DEMO_PASSWORD.' }),
      h('ul', { class: 'demo-list' }, accounts.map((a) => h('li', {},
        h('span', { text: a.label }),
        button('اختيار', { variant: 'ghost', small: true, 'aria-label': `اختيار ${a.label}`, onclick: () => { username.value = a.username; password.focus(); } }))))));
  }).catch(() => { /* ليس وضع عرض */ });

  root.replaceChildren(h('div', { class: 'login-wrap' },
    h('section', { class: 'login-card' },
      h('div', { class: 'login-brand' },
        h('img', { src: '/favicon.svg', alt: '', width: '56', height: '56' }),
        h('h1', { text: 'بوصلة' }),
        h('p', { text: 'منصة رقمية موحدة للإشراف الأكاديمي' })),
      notice ? h('p', { class: 'notice', role: 'status', text: notice }) : null,
      form, demo,
      h('p', { class: 'login-foot' }, h('a', { href: '#/verify', text: 'التحقق من أصالة وثيقة مصدّقة' })))));
  username.focus();
}
