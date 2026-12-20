import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { fmtDate, fmtScore } from '../lib/format.js';
import { badge, card, emptyState, field, fieldGrid, input, onSubmit, pageHeader, select, textarea, toast } from '../lib/ui.js';

export default async function evaluations({ root, user, signal, reload }) {
  const isSupervisor = user.role === 'supervisor';
  const [list, students] = await Promise.all([
    api('/evaluations', { signal }),
    isSupervisor ? api('/users?role=student&mine=1', { signal }) : Promise.resolve([]),
  ]);
  const avg = list.length ? Math.round((list.reduce((s, e) => s + e.score, 0) / list.length) * 10) / 10 : null;

  let form = null;
  if (isSupervisor) {
    if (!students.length) {
      form = card(emptyState('لا يوجد طلبة مكلَّفون بك بعد، فلا يمكن إنشاء تقييم.'));
    } else {
      const student = select(students.map((s) => ({ value: s.id, label: s.name })));
      const score = input({ type: 'number', min: '0', max: '20', step: '0.25', required: true, inputmode: 'decimal', dir: 'ltr' });
      const period = input({ maxlength: '60', placeholder: 'مثال: السداسي الأول' });
      const comment = textarea({ maxlength: '2000', rows: 3 });
      form = h('form', { class: 'card stack', novalidate: true }, h('h2', { text: 'تقييم دوري لطالب' }),
        fieldGrid(field('الطالب', student), field('العلامة (من 20)', score), field('الفترة', period)),
        field('التعليق', comment),
        h('div', {}, h('button', { type: 'submit', class: 'btn btn-primary', text: 'حفظ التقييم' })));
      onSubmit(form, async () => {
        const value = Number(score.value);
        if (score.value === '' || Number.isNaN(value) || value < 0 || value > 20) { toast('العلامة يجب أن تكون بين 0 و20.', 'error'); score.focus(); return; }
        await api('/evaluations', { method: 'POST', body: { studentId: student.value, score: value, period: period.value.trim(), comment: comment.value.trim() } });
        toast('تم حفظ التقييم.', 'success');
        reload();
      });
    }
  }

  root.replaceChildren(
    pageHeader('التقييمات الدورية', isSupervisor ? 'تقييم تقدم طلبتك' : user.role === 'admin' ? 'جميع تقييمات المشرفين' : 'تقييمات مشرفك لمتابعة تقدمك'),
    !isSupervisor && user.role === 'student' && avg !== null ? card(h('p', { class: 'big-number', text: fmtScore(avg) }), h('p', { class: 'muted', text: 'متوسط تقييماتك' })) : null,
    form,
    list.length
      ? h('div', { class: 'stack' }, list.map((e) => card(
        h('div', { class: 'row' }, h('h2', { text: e.period || 'تقييم' }), badge('approved', fmtScore(e.score)), h('span', { class: 'spacer' }),
          h('span', { class: 'muted', text: isSupervisor ? e.studentName : user.role === 'admin' ? `${e.studentName} · ${e.supervisorName}` : `المشرف: ${e.supervisorName}` })),
        e.comment ? h('p', { text: e.comment, dir: 'auto' }) : null,
        h('p', { class: 'muted', text: fmtDate(e.createdAt) }))))
      : emptyState('لا توجد تقييمات بعد.'));
}
