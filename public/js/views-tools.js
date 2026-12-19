import { api, session, authHeader } from './api.js';
import { h, toast, badge, pageTitle, emptyState, field, input, textarea, select, fmtDate, fmtDay, ROLE_LABELS } from './helpers.js';

const me = () => session.user;

/* ------------------------------ Documents ------------------------------ */

export async function documents(container) {
  const isAdmin = me().role === 'admin';
  const [templates, requests] = await Promise.all([api('/documents/templates'), api('/documents/requests')]);

  const templateCards = h('div', { class: 'grid grid-2' }, templates.map((t) => h('div', { class: 'card' },
    h('h3', { text: `📑 ${t.name}` }),
    h('p', { class: 'small muted', text: t.description }),
    !isAdmin ? h('button', { class: 'btn btn-primary btn-small', text: 'طلب هذه الوثيقة', onclick: async () => {
      try {
        await api('/documents/requests', { method: 'POST', body: { templateId: t.id } });
        toast('تم إرسال الطلب إلى الإدارة', 'success');
        documents(container);
      } catch (err) { toast(err.message, 'error'); }
    } }) : null)));

  const requestCards = requests.length ? requests.map((r) => h('div', { class: 'card' },
    h('div', { class: 'flex' }, h('h3', { text: r.templateName, style: 'margin:0' }), badge(r.status), h('span', { class: 'spacer' }),
      isAdmin ? h('span', { class: 'small muted', text: r.studentName }) : null),
    r.note ? h('p', { class: 'small muted', text: `ملاحظة الطالب: ${r.note}` }) : null,
    h('p', { class: 'small muted', text: `تاريخ الطلب: ${fmtDate(r.createdAt)}` }),
    r.status === 'validated' ? h('div', {},
      h('p', { class: 'small', text: `🔖 رمز التصديق الرقمي: ${r.certificationCode}` }),
      h('a', { class: 'btn btn-success btn-small', href: `/api/documents/certified/${r.id}/download${authHeader()}`, text: '⬇ تحميل الوثيقة المصدقة' })) : null,
    isAdmin && r.status === 'pending' ? h('button', { class: 'btn btn-primary btn-small', text: '✓ تصديق الوثيقة', onclick: async () => {
      try {
        await api(`/documents/requests/${r.id}/validate`, { method: 'POST' });
        toast('تم تصديق الوثيقة وإصدار رمز التصديق', 'success');
        documents(container);
      } catch (err) { toast(err.message, 'error'); }
    } }) : null)) : emptyState('لا توجد طلبات وثائق');

  container.replaceChildren(
    pageTitle('📑 الوثائق الإدارية', isAdmin ? 'تصديق طلبات الوثائق إصدار النسخ المصدقة رقميًا' : 'نماذج جاهزة وطلبات وثائق مصدقة رقميًا — اختصار للبيروقراطية'),
    h('h3', { text: isAdmin ? 'طلبات الوثائق' : 'طلباتي' }), h('div', {}, requestCards),
    h('h3', { class: 'mt', text: 'نماذج الوثائق المتاحة' }), templateCards);
}

/* ------------------------------ Library ------------------------------ */

export async function library(container) {
  const canManage = ['library', 'admin'].includes(me().role);
  const q = input({ placeholder: 'ابحث بعنوان أو مؤلف أو مصدر...' });
  const results = h('div', {});

  async function load() {
    const list = await api(`/references${q.value ? `?q=${encodeURIComponent(q.value)}` : ''}`);
    const cards = list.map((r) => h('div', { class: 'card' },
      h('h3', { class: 'small', text: r.title }),
      h('p', { class: 'small', text: `✍️ ${r.authors} (${r.year})` }),
      h('p', { class: 'small muted', text: `${r.source || ''} · ${r.type}` }),
      canManage ? h('button', { class: 'btn btn-danger btn-small', text: 'حذف', onclick: async () => {
        await api(`/references/${r.id}`, { method: 'DELETE' });
        toast('تم حذف المرجع'); load();
      } }) : null));
    results.replaceChildren(list.length ? h('div', { class: 'grid grid-2' }, cards) : emptyState('لا نتائج'));
  }
  load();

  let form = null;
  if (canManage) {
    const title = input({});
    const authors = input({ placeholder: 'المؤلف، الاسم — يمكن فصل عدة مؤلفين بـ ;' });
    const year = input({ type: 'number', placeholder: '2024' });
    const source = input({ placeholder: 'المجلة / المؤسسة / الناشر' });
    const type = select([{ value: 'مقال', label: 'مقال' }, { value: 'دراسة', label: 'دراسة' }, { value: 'مذكرة', label: 'مذكرة/أطروحة' }, { value: 'كتاب', label: 'كتاب' }]);
    form = h('div', { class: 'card' },
      h('h3', { text: '＋ إضافة مرجع إلى المكتبة' }),
      h('div', { class: 'form-grid' }, field('العنوان', title), field('المؤلفون', authors), field('السنة', year), field('المصدر', source), field('النوع', type)),
      h('button', { class: 'btn btn-primary', text: 'إضافة المرجع', onclick: async () => {
        try {
          await api('/references', { method: 'POST', body: {
            title: title.value.trim(), authors: authors.value.trim(), year: Number(year.value),
            source: source.value.trim(), type: type.value,
          } });
          toast('تمت إضافة المرجع', 'success'); library(container);
        } catch (err) { toast(err.message, 'error'); }
      } }));
  }

  container.replaceChildren(
    pageTitle('📚 مكتبة المراجع والدراسات السابقة', 'مرجع موحد يسهل على الطالب الحصول على المراجع الحديثة'),
    h('div', { class: 'card' }, h('label', { text: 'بحث في المكتبة' }), q,
      h('button', { class: 'btn btn-ghost btn-small', text: 'بحث', onclick: load })),
    form, results);
}

/* ------------------------------ APA ------------------------------ */

export async function apa(container) {
  const [guide] = await Promise.all([api('/apa/guide')]);

  const authors = input({ placeholder: 'أبو دف، محمود خليل' });
  const year = input({ type: 'number', placeholder: '2002' });
  const title = input({ placeholder: 'عنوان المرجع' });
  const source = input({ placeholder: 'المجلة أو الناشر أو المؤسسة' });
  const type = select([
    { value: 'article', label: 'مقال في مجلة' },
    { value: 'book', label: 'كتاب' },
    { value: 'thesis', label: 'مذكرة / أطروحة' },
  ]);
  const output = h('div', { class: 'apa-output', style: 'display:none' });

  container.replaceChildren(
    pageTitle('📝 دليل التوثيق الموحد APA 7', 'دليل موحد يمنع اختلاف إصدارات التوثيق ويخفف عبء التصحيح'),
    h('div', { class: 'card' }, h('h3', { text: '📖 أقسام الدليل' }),
      guide.map((g) => h('details', { class: 'mt', style: 'border:1px solid var(--border);border-radius:10px;padding:8px 12px' },
        h('summary', { style: 'font-weight:700;cursor:pointer', text: g.title }),
        h('p', { class: 'small', style: 'margin-top:8px', text: g.content })))),
    h('div', { class: 'card' },
      h('h3', { text: '🛠️ مولّد الاقتباس APA 7' }),
      h('div', { class: 'form-grid' }, field('المؤلفون', authors), field('السنة', year), field('العنوان', title), field('المصدر', source), field('النوع', type)),
      h('button', { class: 'btn btn-primary', text: 'توليد الاقتباس', onclick: async () => {
        try {
          const res = await api('/apa/format', { method: 'POST', body: {
            authors: authors.value.trim(), year: Number(year.value), title: title.value.trim(),
            source: source.value.trim(), type: type.value,
          } });
          output.style.display = '';
          output.replaceChildren(
            h('p', {}, h('strong', { text: 'المرجع: ' }), h('span', { text: res.citation })),
            h('p', {}, h('strong', { text: 'الاقتباس داخل النص: ' }), h('span', { text: res.inText })),
            h('button', { class: 'btn btn-ghost btn-small', text: 'نسخ المرجع', onclick: () => {
              navigator.clipboard.writeText(res.citation);
              toast('تم النسخ', 'success');
            } }));
        } catch (err) { toast(err.message, 'error'); }
      } }),
      output));
}

/* ------------------------------ BMC ------------------------------ */

const BMC_BLOCKS = [
  { key: 'customerSegments', label: '🎯 الشرائح المستهدفة', hint: 'من هم عملاؤك؟' },
  { key: 'valuePropositions', label: '💎 عروض القيمة', hint: 'ما القيمة التي تقدمها؟' },
  { key: 'channels', label: '📡 قنوات التوزيع', hint: 'كيف تصل إلى العملاء؟' },
  { key: 'customerRelationships', label: '🤝 علاقات العملاء', hint: 'كيف تتعامل معهم؟' },
  { key: 'revenueStreams', label: '💰 مصادر الإيرادات', hint: 'كيف تكسب المال؟' },
  { key: 'keyResources', label: '🧰 الموارد الأساسية', hint: 'ما الذي تحتاجه؟' },
  { key: 'keyActivities', label: '⚙️ الأنشطة الأساسية', hint: 'ماذا تفعل؟' },
  { key: 'keyPartners', label: '🤝 الشركاء الأساسيون', hint: 'من يساعدك؟' },
  { key: 'costStructure', label: '💸 هيكل التكاليف', hint: 'ما تكاليفك؟' },
];

export async function bmc(container, params) {
  const isSupervisor = me().role === 'supervisor';
  const studentId = params.get('studentId');
  if (isSupervisor && !studentId) {
    const mine = await api('/users?role=student&mine=1');
    const picker = select(mine.map((s) => ({ value: s.id, label: s.name })));
    container.replaceChildren(
      pageTitle('📊 نموذج العمل التجاري BMC', 'استعراض نماذج أعمال طلبتك (مسار المؤسسة الناشئة — القرار 1275)'),
      h('div', { class: 'card' }, field('اختر الطالب', picker),
        h('button', { class: 'btn btn-primary', text: 'عرض النموذج', onclick: () => { location.hash = `#/bmc?studentId=${picker.value}`; } })));
    return;
  }

  const query = studentId ? `?studentId=${studentId}` : '';
  const data = await api(`/bmc/mine${query}`);
  const editable = me().role === 'student';

  container.replaceChildren(
    pageTitle('📊 نموذج العمل التجاري (BMC)', `${data.studentName} — مسار المؤسسة الناشئة / المؤسسة المصغرة`),
    h('div', { class: 'bmc-grid' }, BMC_BLOCKS.map((b) => h('div', { class: 'bmc-block' },
      h('h4', { text: b.label }),
      editable ? textarea({ placeholder: b.hint, value: data.blocks[b.key] || '' , id: `bmc-${b.key}` })
        : h('p', { text: data.blocks[b.key] || '—' })))),
    editable ? h('button', { class: 'btn btn-primary', text: '💾 حفظ النموذج', onclick: async () => {
      const blocks = {};
      BMC_BLOCKS.forEach((b) => { blocks[b.key] = document.getElementById(`bmc-${b.key}`).value; });
      try {
        await api('/bmc/mine', { method: 'PUT', body: { blocks } });
        toast('تم حفظ نموذج العمل', 'success');
      } catch (err) { toast(err.message, 'error'); }
    } }) : null,
    h('p', { class: 'small muted mt', text: `آخر تحديث: ${fmtDate(data.updatedAt)}` }));
}

/* ------------------------------ Calendar ------------------------------ */

export async function calendar(container) {
  const isAdmin = me().role === 'admin';
  const events = await api('/calendar/events');

  let form = null;
  if (isAdmin) {
    const title = input({});
    const date = input({ type: 'date' });
    const description = textarea({});
    form = h('div', { class: 'card' },
      h('h3', { text: '＋ إضافة حدث إلى الرزنامة الرسمية' }),
      h('div', { class: 'form-grid' }, field('العنوان', title), field('التاريخ', date)),
      field('الوصف', description),
      h('button', { class: 'btn btn-primary', text: 'إضافة', onclick: async () => {
        if (!title.value.trim() || !date.value) return toast('العنوان والتاريخ مطلوبان', 'error');
        try {
          await api('/calendar/events', { method: 'POST', body: {
            title: title.value.trim(), date: new Date(date.value).toISOString(), description: description.value.trim(),
          } });
          toast('تمت إضافة الحدث', 'success'); calendar(container);
        } catch (err) { toast(err.message, 'error'); }
      } }));
  }

  container.replaceChildren(
    pageTitle('🗓️ الرزنامة الرسمية', 'الأجال والمواعيد الرسمية للإشراف الأكاديمي ومناقصات المذكرات'),
    form,
    h('div', { class: 'card' }, h('div', { class: 'timeline' },
      events.map((e) => h('div', { class: 'event' },
        h('h3', { class: 'small', text: e.title }),
        h('p', { class: 'small muted', text: fmtDay(e.date) }),
        e.description ? h('p', { class: 'small', text: e.description }) : null)))));
}

/* ------------------------------ Admin ------------------------------ */

export async function admin(container) {
  const [users, requests] = await Promise.all([api('/users'), api('/documents/requests')]);
  const students = users.filter((u) => u.role === 'student');
  const supervisors = users.filter((u) => u.role === 'supervisor');

  const username = input({});
  const password = input({ type: 'password', value: '123456' });
  const name = input({});
  const role = select([
    { value: 'student', label: 'طالب' }, { value: 'supervisor', label: 'مشرف' },
    { value: 'library', label: 'مكتبة' }, { value: 'admin', label: 'إدارة' },
  ]);
  const track = select([{ value: 'licence', label: 'ليسانس عادي' }, { value: 'startup', label: 'مؤسسة ناشئة (1275)' }]);

  const assignStudent = select(students.map((s) => ({ value: s.id, label: s.name })));
  const assignSupervisor = select(supervisors.map((s) => ({ value: s.id, label: s.name })));

  container.replaceChildren(
    pageTitle('⚙️ لوحة الإدارة', 'تسيير المستخدمين وتكليف المشرفين ومتابعة التصديقات'),
    h('div', { class: 'grid grid-2' },
      h('div', { class: 'card' },
        h('h3', { text: '👤 المستخدمون' }),
        h('table', { class: 'table' },
          h('thead', {}, h('tr', {}, h('th', { text: 'الاسم' }), h('th', { text: 'الدور' }), h('th', { text: 'اسم المستخدم' }))),
          h('tbody', {}, users.map((u) => h('tr', {},
            h('td', { text: u.name }), h('td', { text: ROLE_LABELS[u.role] }), h('td', { class: 'muted small', text: u.username })))))),
      h('div', {},
        h('div', { class: 'card' },
          h('h3', { text: '＋ إضافة مستخدم' }),
          h('div', { class: 'form-grid' }, field('اسم المستخدم', username), field('كلمة المرور', password), field('الاسم الكامل', name), field('الدور', role), field('المسار (للطلبة)', track)),
          h('button', { class: 'btn btn-primary', text: 'إضافة', onclick: async () => {
            try {
              await api('/users', { method: 'POST', body: {
                username: username.value.trim(), password: password.value, name: name.value.trim(),
                role: role.value, track: track.value,
              } });
              toast('تمت إضافة المستخدم', 'success'); admin(container);
            } catch (err) { toast(err.message, 'error'); }
          } })),
        h('div', { class: 'card' },
          h('h3', { text: '🔗 تكليف مشرف لطالب' }),
          field('الطالب', assignStudent), field('المشرف', assignSupervisor),
          h('button', { class: 'btn btn-primary', text: 'تعيين الإشراف', onclick: async () => {
            try {
              await api('/admin/assign', { method: 'POST', body: { studentId: assignStudent.value, supervisorId: assignSupervisor.value } });
              toast('تم تعيين المشرف', 'success');
            } catch (err) { toast(err.message, 'error'); }
          } })))),
    h('div', { class: 'card mt' },
      h('h3', { text: `📑 طلبات الوثائق (${requests.filter((r) => r.status === 'pending').length} بانتظار التصديق)` }),
      requests.length ? h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, h('th', { text: 'الطالب' }), h('th', { text: 'الوثيقة' }), h('th', { text: 'الحالة' }), h('th', { text: 'إجراء' }))),
        h('tbody', {}, requests.map((r) => h('tr', {},
          h('td', { text: r.studentName }), h('td', { text: r.templateName }), h('td', {}, badge(r.status)),
          h('td', {}, r.status === 'pending' ? h('button', { class: 'btn btn-primary btn-small', text: '✓ تصديق', onclick: async () => {
            await api(`/documents/requests/${r.id}/validate`, { method: 'POST' });
            toast('تم التصديق', 'success'); admin(container);
          } }) : null))))) : emptyState('لا طلبات')));
}
