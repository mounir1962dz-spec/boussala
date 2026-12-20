import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { ROLE_LABELS, TRACK_LABELS } from '../lib/format.js';
import { card, field, input, onSubmit, pageHeader, toast } from '../lib/ui.js';

export default function account({ root, user, setUser, navigate }) {
  const forced = Boolean(user.mustChangePassword);
  const current = input({ type: 'password', required: true, autocomplete: 'current-password', dir: 'ltr', class: 'ltr' });
  const next = input({ type: 'password', required: true, minlength: '8', maxlength: '128', autocomplete: 'new-password', dir: 'ltr', class: 'ltr' });
  const confirm = input({ type: 'password', required: true, autocomplete: 'new-password', dir: 'ltr', class: 'ltr' });
  const errorBox = h('p', { class: 'form-error', role: 'alert' });

  const form = h('form', { class: 'stack', novalidate: true },
    field('كلمة المرور الحالية', current),
    field('كلمة المرور الجديدة', next, { hint: '8 أحرف على الأقل، ولا تكون شائعة أو مشابهة لاسم المستخدم. تُنهي الجلسات الأخرى المفتوحة لحسابك.' }),
    field('تأكيد كلمة المرور الجديدة', confirm),
    errorBox,
    h('button', { type: 'submit', class: 'btn btn-primary', text: 'تغيير كلمة المرور' }));

  onSubmit(form, async () => {
    errorBox.textContent = '';
    if (!current.value || !next.value) { errorBox.textContent = 'املأ جميع الحقول.'; return; }
    if (next.value.length < 8) { errorBox.textContent = 'كلمة المرور الجديدة قصيرة: 8 أحرف على الأقل.'; next.focus(); return; }
    if (next.value !== confirm.value) { errorBox.textContent = 'تأكيد كلمة المرور لا يطابقها.'; confirm.focus(); return; }
    try {
      const data = await api('/auth/change-password', { method: 'POST', body: { currentPassword: current.value, newPassword: next.value } });
      setUser(data.user);
      toast('تم تغيير كلمة المرور.', 'success');
      navigate('#/dashboard');
      // التنقل قد لا يُطلق hashchange إن كان الهاش نفسه
      if (location.hash === '#/dashboard') window.dispatchEvent(new Event('hashchange'));
    } catch (err) {
      errorBox.textContent = err.message;
    }
  });

  root.replaceChildren(
    pageHeader(forced ? 'غيّر كلمة المرور للمتابعة' : 'حسابي', forced ? 'كلمتك الحالية مؤقتة أو أُعيد تعيينها من الإدارة. اختر كلمة مرور خاصة بك قبل استعمال المنصة.' : null),
    forced ? null : card(h('h2', { text: 'بيانات الحساب' }), h('dl', { class: 'facts' },
      h('div', {}, h('dt', { text: 'الاسم' }), h('dd', { text: user.name })),
      h('div', {}, h('dt', { text: 'اسم المستخدم' }), h('dd', { class: 'ltr', dir: 'ltr', text: user.username })),
      h('div', {}, h('dt', { text: 'الدور' }), h('dd', { text: ROLE_LABELS[user.role] })),
      user.track ? h('div', {}, h('dt', { text: 'المسار' }), h('dd', { text: TRACK_LABELS[user.track] || user.track })) : null)),
    card(h('h2', { text: 'تغيير كلمة المرور' }), form));
}
