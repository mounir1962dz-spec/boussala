import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { ROLE_LABELS, TRACK_LABELS } from '../lib/format.js';
import { action, badge, button, card, confirmDialog, emptyState, field, fieldGrid, input, onSubmit, openDialog, pageHeader, roleBadge, select, toast } from '../lib/ui.js';

const ROLE_OPTIONS = Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }));
const TRACK_OPTIONS = Object.entries(TRACK_LABELS).map(([value, label]) => ({ value, label }));

/** كلمة مرور مؤقتة عشوائية بلا أحرف ملتبسة (0/O، 1/l/I). */
function generatePassword(length = 14) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint32Array(length));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

function passwordField(labelText) {
  const el = input({ required: true, maxlength: '128', autocomplete: 'new-password', dir: 'ltr', class: 'ltr' });
  const gen = button('توليد', { variant: 'secondary', small: true, onclick: () => { el.value = generatePassword(); el.focus(); } });
  const wrap = field(labelText, el, { hint: 'سلّمها للمستخدم بوسيلة آمنة؛ سيُلزَم بتغييرها عند أول دخول.' });
  wrap.append(gen);
  return { el, wrap };
}

export default async function admin({ root, user, signal, reload, refreshBell }) {
  const [users, requests] = await Promise.all([api('/users', { signal }), api('/documents/requests', { signal })]);
  const students = users.filter((u) => u.role === 'student' && !u.disabled);
  const supervisors = users.filter((u) => u.role === 'supervisor' && !u.disabled);

  /* ----- جدول المستخدمين ----- */
  const resetPassword = async (u) => {
    const pw = passwordField('كلمة المرور الجديدة');
    await openDialog({
      title: `إعادة تعيين كلمة مرور ${u.name}`, confirmText: 'إعادة التعيين', content: pw.wrap,
      onConfirm: async () => {
        if (!pw.el.value) throw new Error('أدخل كلمة المرور أو ولّدها.');
        await api(`/users/${encodeURIComponent(u.id)}/reset-password`, { method: 'POST', body: { password: pw.el.value } });
        toast('تمت إعادة التعيين، وأُنهيت جلسات المستخدم.', 'success');
        return true;
      },
    });
  };

  const editUser = async (u) => {
    const name = input({ required: true, maxlength: '100', value: u.name });
    const role = select(ROLE_OPTIONS, { value: u.role });
    const track = select(TRACK_OPTIONS, { value: u.track || 'licence' });
    await openDialog({
      title: `تعديل ${u.name}`, confirmText: 'حفظ',
      content: h('div', { class: 'stack' }, field('الاسم', name),
        field('الدور', role, { hint: 'لا يمكن تغيير دور مستخدم لديه بيانات مرتبطة (إشراف، فصول، لقاءات).' }),
        u.role === 'student' ? field('المسار', track) : null),
      onConfirm: async () => {
        const body = { name: name.value.trim() };
        if (role.value !== u.role) body.role = role.value;
        if (u.role === 'student') body.track = track.value;
        await api(`/users/${encodeURIComponent(u.id)}`, { method: 'PATCH', body });
        toast('تم حفظ التعديلات.', 'success');
        reload();
        return true;
      },
    });
  };

  const userRow = (u) => {
    const self = u.id === user.id;
    return h('tr', {},
      h('td', { 'data-label': 'الاسم' }, h('strong', { text: u.name, dir: 'auto' })),
      h('td', { 'data-label': 'اسم المستخدم' }, h('span', { class: 'ltr', dir: 'ltr', text: u.username })),
      h('td', { 'data-label': 'الدور' }, roleBadge(ROLE_LABELS[u.role])),
      h('td', { 'data-label': 'الحالة' }, u.disabled ? badge('cancelled', 'معطّل') : badge('confirmed', 'فعّال'), u.mustChangePassword ? badge('pending', 'كلمة مرور مؤقتة') : null),
      h('td', { 'data-label': 'إجراءات' }, h('div', { class: 'row' },
        button('تعديل', { variant: 'secondary', small: true, 'aria-label': `تعديل ${u.name}`, onclick: () => editUser(u) }),
        button('كلمة المرور', { variant: 'secondary', small: true, 'aria-label': `إعادة تعيين كلمة مرور ${u.name}`, onclick: () => resetPassword(u) }),
        self ? null : action(button(u.disabled ? 'تفعيل' : 'تعطيل', { variant: u.disabled ? 'success' : 'danger', small: true, 'aria-label': `${u.disabled ? 'تفعيل' : 'تعطيل'} ${u.name}` }), async () => {
          if (!u.disabled && !(await confirmDialog(`تعطيل حساب ${u.name}؟ ستُنهى جلساته فورًا ولن يستطيع الدخول.`, { confirmText: 'تعطيل', danger: true }))) return;
          await api(`/users/${encodeURIComponent(u.id)}`, { method: 'PATCH', body: { disabled: !u.disabled } });
          toast(u.disabled ? 'تم تفعيل الحساب.' : 'تم تعطيل الحساب.', 'success');
          reload();
        }))));
  };

  const usersTable = h('table', { class: 'table responsive' },
    h('caption', { class: 'sr-only', text: 'المستخدمون' }),
    h('thead', {}, h('tr', {}, ['الاسم', 'اسم المستخدم', 'الدور', 'الحالة', 'إجراءات'].map((t) => h('th', { scope: 'col', text: t })))),
    h('tbody', {}, users.map(userRow)));

  /* ----- إنشاء مستخدم ----- */
  const username = input({ required: true, minlength: '3', maxlength: '32', pattern: '[a-z0-9._\\-]+', dir: 'ltr', class: 'ltr', autocapitalize: 'none' });
  const fullName = input({ required: true, maxlength: '100' });
  const pw = passwordField('كلمة مرور مؤقتة');
  const role = select(ROLE_OPTIONS);
  const track = select(TRACK_OPTIONS);
  const trackField = field('المسار (للطلبة)', track);
  const syncTrack = () => { trackField.hidden = role.value !== 'student'; };
  role.addEventListener('change', syncTrack);
  syncTrack();
  const createForm = h('form', { class: 'stack', novalidate: true },
    fieldGrid(field('اسم المستخدم', username, { hint: 'أحرف لاتينية صغيرة وأرقام و . _ - فقط' }), field('الاسم الكامل', fullName), pw.wrap, field('الدور', role), trackField),
    h('div', {}, h('button', { type: 'submit', class: 'btn btn-primary', text: 'إنشاء المستخدم' })));
  onSubmit(createForm, async () => {
    if (!/^[a-z0-9._-]{3,32}$/.test(username.value.trim().toLowerCase())) { toast('اسم المستخدم غير صالح.', 'error'); username.focus(); return; }
    if (!fullName.value.trim() || !pw.el.value) { toast('الاسم وكلمة المرور مطلوبان.', 'error'); return; }
    await api('/users', { method: 'POST', body: { username: username.value.trim().toLowerCase(), password: pw.el.value, name: fullName.value.trim(), role: role.value, track: role.value === 'student' ? track.value : undefined } });
    toast('تم إنشاء المستخدم. سيُلزم بتغيير كلمة المرور عند أول دخول.', 'success');
    reload();
  });

  /* ----- تكليف مشرف ----- */
  let assignForm = card(h('h2', { text: 'تكليف مشرف بطالب' }), emptyState('أضف طالبًا ومشرفًا فعّالين أولًا.'));
  if (students.length && supervisors.length) {
    const st = select(students.map((s) => ({ value: s.id, label: s.name })));
    const su = select(supervisors.map((s) => ({ value: s.id, label: s.name })));
    assignForm = h('form', { class: 'card stack' }, h('h2', { text: 'تكليف مشرف بطالب' }),
      fieldGrid(field('الطالب', st), field('المشرف', su)),
      h('p', { class: 'hint', text: 'يستبدل التكليف الجديد أي مشرف سابق للطالب.' }),
      h('div', {}, h('button', { type: 'submit', class: 'btn btn-primary', text: 'تعيين الإشراف' })));
    onSubmit(assignForm, async () => {
      await api('/admin/assign', { method: 'POST', body: { studentId: st.value, supervisorId: su.value } });
      toast('تم تعيين المشرف.', 'success');
    });
  }

  /* ----- إنشاء فوج ----- */
  const free = students.filter((s) => !s.groupId);
  let groupForm = card(h('h2', { text: 'إنشاء فوج عمل' }), emptyState(free.length < 2 ? 'يلزم طالبان على الأقل غير منضمّين إلى فوج.' : 'أضف مشرفًا فعّالًا أولًا.'));
  if (free.length >= 2 && supervisors.length) {
    const gName = input({ required: true, maxlength: '100' });
    const gTopic = input({ maxlength: '300' });
    const gSup = select(supervisors.map((s) => ({ value: s.id, label: s.name })));
    const boxes = free.map((s) => ({ s, box: h('input', { type: 'checkbox', value: s.id, id: `gm-${s.id}` }) }));
    groupForm = h('form', { class: 'card stack', novalidate: true }, h('h2', { text: 'إنشاء فوج عمل' }),
      fieldGrid(field('اسم الفوج', gName), field('الموضوع', gTopic), field('المشرف', gSup)),
      h('fieldset', { class: 'fieldset' }, h('legend', { text: 'الأعضاء (اختر طالبين على الأقل)' }),
        h('div', { class: 'checks' }, boxes.map(({ s, box }) => h('label', { class: 'check', for: box.id }, box, h('span', { text: s.name }))))),
      h('div', {}, h('button', { type: 'submit', class: 'btn btn-primary', text: 'إنشاء الفوج' })));
    onSubmit(groupForm, async () => {
      const ids = boxes.filter(({ box }) => box.checked).map(({ box }) => box.value);
      if (!gName.value.trim()) { toast('اسم الفوج مطلوب.', 'error'); gName.focus(); return; }
      if (ids.length < 2) { toast('اختر طالبين على الأقل.', 'error'); return; }
      await api('/groups', { method: 'POST', body: { name: gName.value.trim(), topic: gTopic.value.trim(), studentIds: ids, supervisorId: gSup.value } });
      toast('تم إنشاء الفوج.', 'success');
      reload();
    });
  }

  /* ----- طلبات الوثائق ----- */
  const pending = requests.filter((r) => r.status === 'pending');
  const docsTable = requests.length ? h('table', { class: 'table responsive' },
    h('caption', { class: 'sr-only', text: 'طلبات الوثائق' }),
    h('thead', {}, h('tr', {}, ['الطالب', 'الوثيقة', 'الحالة', 'إجراء'].map((t) => h('th', { scope: 'col', text: t })))),
    h('tbody', {}, requests.map((r) => h('tr', {},
      h('td', { 'data-label': 'الطالب', text: r.studentName }), h('td', { 'data-label': 'الوثيقة', text: r.templateName }),
      h('td', { 'data-label': 'الحالة' }, badge(r.status)),
      h('td', { 'data-label': 'إجراء' }, r.status === 'pending'
        ? action(button('تصديق', { variant: 'primary', small: true, 'aria-label': `تصديق ${r.templateName} للطالب ${r.studentName}` }), async () => {
          if (!(await confirmDialog(`تصديق «${r.templateName}» للطالب ${r.studentName}؟`, { confirmText: 'تصديق' }))) return;
          await api(`/documents/requests/${r.id}/validate`, { method: 'POST' });
          toast('تم التصديق.', 'success'); refreshBell(); reload();
        }) : h('span', { class: 'ltr muted', dir: 'ltr', text: r.certificationCode || '' })))))) : emptyState('لا توجد طلبات وثائق.');

  root.replaceChildren(
    pageHeader('لوحة الإدارة', 'تسيير المستخدمين وتكليف المشرفين وتصديق الوثائق'),
    card(h('h2', { text: `المستخدمون (${users.length})` }), usersTable),
    h('div', { class: 'grid-2' }, card(h('h2', { text: 'إنشاء مستخدم' }), createForm), h('div', { class: 'stack' }, assignForm, groupForm)),
    card(h('h2', { text: `طلبات الوثائق (${pending.length} بانتظار التصديق)` }), docsTable));
}
