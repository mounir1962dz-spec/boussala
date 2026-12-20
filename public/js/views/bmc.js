import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { fmtDateTime } from '../lib/format.js';
import { button, card, emptyState, field, onSubmit, pageHeader, select, textarea, toast } from '../lib/ui.js';

const BLOCKS = [
  { key: 'customerSegments', label: 'الشرائح المستهدفة', hint: 'من هم عملاؤك؟' },
  { key: 'valuePropositions', label: 'عروض القيمة', hint: 'ما القيمة التي تقدمها لهم؟' },
  { key: 'channels', label: 'قنوات التوزيع', hint: 'كيف تصل إليهم؟' },
  { key: 'customerRelationships', label: 'علاقات العملاء', hint: 'كيف تتعامل معهم؟' },
  { key: 'revenueStreams', label: 'مصادر الإيرادات', hint: 'كيف يتحقق الدخل؟' },
  { key: 'keyResources', label: 'الموارد الأساسية', hint: 'ما الذي يلزمك؟' },
  { key: 'keyActivities', label: 'الأنشطة الأساسية', hint: 'ما الذي ستفعله؟' },
  { key: 'keyPartners', label: 'الشركاء الأساسيون', hint: 'من يساعدك؟' },
  { key: 'costStructure', label: 'هيكل التكاليف', hint: 'ما أهم تكاليفك؟' },
];

export default async function bmc({ root, user, params, signal, reload }) {
  const studentId = params.get('studentId');

  if (user.role === 'supervisor' && !studentId) {
    const students = await api('/users?role=student&mine=1', { signal });
    if (!students.length) { root.replaceChildren(pageHeader('نموذج العمل التجاري BMC'), card(emptyState('لا يوجد طلبة مكلَّفون بك.'))); return; }
    const picker = select(students.map((s) => ({ value: s.id, label: s.name })));
    const form = h('form', { class: 'card stack' }, field('اختر الطالب', picker), h('div', {}, h('button', { type: 'submit', class: 'btn btn-primary', text: 'عرض النموذج' })));
    onSubmit(form, () => { location.hash = `#/bmc?studentId=${encodeURIComponent(picker.value)}`; });
    root.replaceChildren(pageHeader('نموذج العمل التجاري BMC', 'استعراض نماذج أعمال طلبتك (مسار المؤسسة الناشئة)'), form);
    return;
  }

  const data = await api(`/bmc/mine${studentId ? `?studentId=${encodeURIComponent(studentId)}` : ''}`, { signal });
  const editable = user.role === 'student';
  let version = data.updatedAt;
  const conflict = h('div', { class: 'alert alert-warn', role: 'alert', hidden: true });
  const areas = {};
  const blocks = BLOCKS.map((b) => {
    if (!editable) return h('section', { class: 'bmc-block' }, h('h2', { text: b.label }), h('p', { class: 'pre', text: data.blocks[b.key] || '—', dir: 'auto' }));
    areas[b.key] = textarea({ rows: 6, maxlength: '4000', value: data.blocks[b.key] || '', dir: 'auto' });
    return h('section', { class: 'bmc-block' }, field(b.label, areas[b.key], { hint: b.hint }));
  });
  const stamp = h('p', { class: 'muted', text: `آخر تحديث: ${fmtDateTime(data.updatedAt)}` });

  let form = h('div', {}, h('div', { class: 'bmc-grid' }, blocks));
  if (editable) {
    form = h('form', { class: 'stack' }, conflict, h('div', { class: 'bmc-grid' }, blocks),
      h('div', {}, h('button', { type: 'submit', class: 'btn btn-primary', text: 'حفظ النموذج' })));
    onSubmit(form, async () => {
      const payload = {};
      BLOCKS.forEach((b) => { payload[b.key] = areas[b.key].value; });
      try {
        const saved = await api('/bmc/mine', { method: 'PUT', body: { blocks: payload, expectedUpdatedAt: version } });
        version = saved.updatedAt;
        conflict.hidden = true;
        stamp.textContent = `آخر تحديث: ${fmtDateTime(saved.updatedAt)}`;
        toast('تم حفظ نموذج العمل.', 'success');
      } catch (err) {
        if (err.status !== 409) throw err;
        conflict.hidden = false;
        conflict.replaceChildren(h('p', { text: err.message }),
          button('تحميل آخر نسخة', { variant: 'secondary', small: true, onclick: () => reload() }),
          h('p', { class: 'hint', text: 'تنبيه: التحميل يستبدل ما كتبتَه هنا بنسخة زميلك. انسخ تعديلاتك قبل ذلك إن أردت الاحتفاظ بها.' }));
        conflict.focus?.();
      }
    });
  }

  root.replaceChildren(
    pageHeader('نموذج العمل التجاري (BMC)', `${data.studentName} — مسار المؤسسة الناشئة`),
    studentId ? h('p', { class: 'back-link' }, h('a', { href: '#/bmc', text: '← اختيار طالب آخر' })) : null,
    form, stamp);
}
