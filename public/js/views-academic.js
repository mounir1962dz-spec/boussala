import { api, session, authHeader } from './api.js';
import { h, toast, badge, pageTitle, emptyState, field, input, textarea, select, avatar, fmtDate, fmtDay, blobToBase64, ROLE_LABELS } from './helpers.js';

const me = () => session.user;

export async function dashboard(container) {
  const data = await api('/dashboard');
  container.replaceChildren(pageTitle(`مرحبًا ${me().name} 👋`, 'لوحة المتابعة الخاصة بدورك داخل منصة بوصلة'));
  const stats = h('div', { class: 'grid grid-4' });
  const stat = (value, label) => h('div', { class: 'card stat-card' },
    h('div', { class: 'stat-value', text: String(value) }), h('div', { class: 'stat-label', text: label }));

  if (data.role === 'student') {
    stats.append(
      stat(data.chapters.total, 'فصول المذكرة'),
      stat(data.chapters.approved, 'فصول معتمدة'),
      stat(data.chapters.corrections, 'بانتظار تصحيحات'),
      stat(data.unreadMessages, 'رسائل غير مقروءة'));
  } else if (data.role === 'supervisor') {
    stats.append(
      stat(data.students, 'طلبة بالإشراف'),
      stat(data.toReview, 'فصول بانتظار المراجعة'),
      stat(data.meetingRequests, 'طلبات لقاءات'),
      stat(data.unreadMessages, 'رسائل غير مقروءة'));
  } else if (data.role === 'admin') {
    stats.append(
      stat(data.users.students, 'الطلبة'),
      stat(data.users.supervisors, 'الأساتذة المشرفون'),
      stat(data.pendingDocuments, 'وثائق بانتظار التصديق'),
      stat(data.groups, 'أفواج العمل'));
  } else {
    stats.append(stat(data.references, 'مراجع في المكتبة'));
  }
  container.append(stats);

  const columns = h('div', { class: 'grid grid-2' });
  if (data.upcomingMeetings && data.upcomingMeetings.length) {
    columns.append(h('div', { class: 'card' }, h('h3', { text: '🤝 اللقاءات القادمة' }),
      data.upcomingMeetings.map((m) => h('p', { class: 'small', style: 'margin-bottom:8px' },
        h('strong', { text: m.title }), h('br'),
        h('span', { class: 'muted', text: `${fmtDate(m.date)} · ${m.mode}` })))));
  }
  if (data.nextEvents && data.nextEvents.length) {
    columns.append(h('div', { class: 'card' }, h('h3', { text: '🗓️ الرزنامة الرسمية' }),
      data.nextEvents.map((e) => h('p', { class: 'small', style: 'margin-bottom:8px' },
        h('strong', { text: e.title }), h('br'),
        h('span', { class: 'muted', text: fmtDay(e.date) })))));
  }
  if (data.role === 'student' && data.groupTasks && data.groupTasks.total) {
    columns.append(h('div', { class: 'card' }, h('h3', { text: '👥 مهام فوج العمل' }),
      h('p', { text: `أنجزت ${data.groupTasks.done} من ${data.groupTasks.total} مهام` }),
      h('a', { class: 'btn btn-ghost btn-small', href: '#/groups', text: 'فتح فضاء الفوج' })));
  }
  if (data.role === 'student' && data.evaluationsAvg !== null) {
    columns.append(h('div', { class: 'card' }, h('h3', { text: '⭐ تقييمي المتوسط' }),
    h('div', { class: 'stat-value', style: 'font-size:2rem;font-weight:800;color:var(--primary)', text: `${data.evaluationsAvg} / 20` })));
  }
  if (columns.children.length) container.append(columns);
}

/* ------------------------------ Messages ------------------------------ */

export async function messages(container, params) {
  const [users, meUser] = await Promise.all([api('/users'), Promise.resolve(me())]);
  const contacts = users.filter((u) => u.id !== meUser.id).sort((a, b) => {
    const rank = (u) => meUser.role === 'student' ? (u.role === 'supervisor' ? 0 : 1) : (u.role === 'student' ? 0 : 1);
    return rank(a) - rank(b) || a.name.localeCompare(b.name, 'ar');
  });
  const selectedId = params.get('with') || (contacts[0] && contacts[0].id);
  const selected = contacts.find((c) => c.id === selectedId);

  const contactButtons = contacts.map((c) => h('button', {
    class: `contact ${c.id === selectedId ? 'active' : ''}`,
    onclick: () => { location.hash = `#/messages?with=${c.id}`; },
  }, avatar(c.name), h('span', {}, h('strong', { class: 'small', text: c.name }),
    h('small', { text: ROLE_LABELS[c.role] }))));

  const messagesBox = h('div', { class: 'chat-messages' });
  const composerInput = textarea({ placeholder: 'اكتب رسالتك الرسمية هنا...' });
  const recordBtn = h('button', { class: 'btn btn-ghost', type: 'button', title: 'تسجيل ملاحظة صوتية', text: '🎤' });
  const statusLabel = h('span', { class: 'small recording', style: 'display:none' });

  async function loadConversation() {
    if (!selected) { messagesBox.replaceChildren(emptyState('لا يوجد محاور')); return; }
    const list = await api(`/messages?with=${selected.id}`);
    await api('/messages/read', { method: 'POST', body: { with: selected.id } });
    messagesBox.replaceChildren(...(list.length ? list.map((m) => {
      const mine = m.fromId === meUser.id;
      return h('div', { class: `bubble ${mine ? 'mine' : 'theirs'}` },
        m.text ? h('div', { text: m.text }) : null,
        m.audioUrl ? h('audio', { controls: true, src: `${m.audioUrl}${authHeader()}`, style: 'max-width:240px' }) : null,
        h('div', { class: 'bubble-meta', text: `${mine ? 'أنت' : m.fromName} · ${fmtDate(m.createdAt)}` }));
    }) : [emptyState('لا توجد رسائل بعد — ابدأ المحادثة الرسمية')]));
    messagesBox.scrollTop = messagesBox.scrollHeight;
  }

  let recorder = null;
  let chunks = [];
  recordBtn.addEventListener('click', async () => {
    if (recorder && recorder.state === 'recording') { recorder.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        statusLabel.style.display = 'none';
        recordBtn.textContent = '🎤';
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        const data = await blobToBase64(blob);
        await api('/messages', { method: 'POST', body: { to: selected.id, audio: { data, mime: blob.type, duration: 0 } } });
        toast('تم إرسال الملاحظة الصوتية', 'success');
        loadConversation();
      };
      recorder.start();
      recordBtn.textContent = '⏹ إيقاف';
      statusLabel.style.display = '';
      statusLabel.textContent = 'جاري التسجيل...';
    } catch {
      toast('تعذر الوصول إلى الميكروفون', 'error');
    }
  });

  async function send() {
    const text = composerInput.value.trim();
    if (!text || !selected) return;
    await api('/messages', { method: 'POST', body: { to: selected.id, text } });
    composerInput.value = '';
    loadConversation();
  }

  container.replaceChildren(
    pageTitle('💬 الرسائل', 'فضاء تواصل رسمي بين الطالب والمشرف — بديل عن قنوات التواصل الشخصية'),
    h('div', { class: 'chat-layout' },
      h('div', { class: 'card contacts' }, contactButtons.length ? contactButtons : emptyState('لا يوجد مخاطبون')),
      h('div', { class: 'card chat-box' },
        selected ? h('h3', { text: `محادثة مع ${selected.name} (${ROLE_LABELS[selected.role]})` }) : null,
        messagesBox,
        selected ? h('div', {},
          h('div', { class: 'flex', style: 'margin-top:8px' }, recordBtn, statusLabel),
          h('div', { class: 'chat-composer' }, composerInput,
            h('button', { class: 'btn btn-primary', text: 'إرسال', onclick: send }))) : null)));
  loadConversation();
}

/* ------------------------------ Meetings ------------------------------ */

export async function meetings(container) {
  const [list, users] = await Promise.all([api('/meetings'), api('/users')]);
  const meUser = me();
  const contacts = users.filter((u) =>
    meUser.role === 'student' ? u.role === 'supervisor' : u.role === 'student');

  const form = h('div', { class: 'card', style: 'display:none' });
  const toggle = h('button', { class: 'btn btn-primary', text: '+ جدولة لقاء إشرافي', onclick: () => {
    form.style.display = form.style.display === 'none' ? '' : 'none';
  } });

  const title = input({ required: true });
  const date = input({ type: 'datetime-local', required: true });
  const mode = select([{ value: 'حضوري', label: 'حضوري' }, { value: 'عن بعد', label: 'عن بعد (فيزيو)' }]);
  const location = input({ placeholder: 'المكان أو رابط الجلسة' });
  const contact = select(contacts.map((c) => ({ value: c.id, label: `${c.name} (${ROLE_LABELS[c.role]})` })));
  form.append(
    h('h3', { text: 'لقاء جديد' }),
    h('div', { class: 'form-grid' },
      field('المحاور', contact), field('عنوان اللقاء', title),
      field('التاريخ والوقت', date), field('نمط اللقاء', mode), field('المكان / الرابط', location)),
    h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-primary', text: 'إرسال الطلب', onclick: async () => {
      if (!title.value.trim() || !date.value) return toast('العنوان والتاريخ مطلوبان', 'error');
      try {
        await api('/meetings', { method: 'POST', body: {
          with: contact.value, title: title.value.trim(), date: new Date(date.value).toISOString(),
          mode: mode.value, location: location.value.trim(),
        } });
        toast('تم إرسال طلب اللقاء', 'success');
        meetings(container);
      } catch (err) { toast(err.message, 'error'); }
    } })));

  const cards = list.length ? list.map((m) => {
    const otherParty = meUser.role === 'student' ? m.supervisorName : m.studentName;
    const canConfirm = m.status === 'pending' && m.createdBy !== meUser.id;
    return h('div', { class: 'card' },
      h('div', { class: 'flex' }, h('h3', { text: m.title, style: 'margin:0' }), badge(m.status), h('span', { class: 'spacer' })),
      h('p', { class: 'small muted', text: `مع ${otherParty} · ${fmtDate(m.date)} · ${m.mode}` }),
      m.location ? h('p', { class: 'small', text: `📍 ${m.location}` }) : null,
      h('div', {},
        canConfirm ? h('button', { class: 'btn btn-success btn-small', text: 'تأكيد اللقاء', onclick: async () => {
          await api(`/meetings/${m.id}`, { method: 'PATCH', body: { action: 'confirm' } });
          toast('تم تأكيد اللقاء', 'success'); meetings(container);
        } }) : null,
        m.status !== 'cancelled' ? h('button', { class: 'btn btn-danger btn-small', text: 'إلغاء', onclick: async () => {
          await api(`/meetings/${m.id}`, { method: 'PATCH', body: { action: 'cancel' } });
          toast('تم إلغاء اللقاء'); meetings(container);
        } }) : null));
  }) : [emptyState('لا توجد لقاءات مبرمجة')];

  container.replaceChildren(pageTitle('🤝 اللقاءات الإشرافية', 'جدولة اللقاءات وتأكيدها داخل إطار رسمي موحد'), toggle, form,
    h('div', {}, cards));
}

/* ------------------------------ Chapters ------------------------------ */

export async function chapters(container) {
  const list = await api('/chapters');
  const meUser = me();
  const isStudent = meUser.role === 'student';

  let newForm = null;
  if (isStudent) {
    const title = input({ required: true, placeholder: 'مثال: الفصل الثاني: صعوبات الإشراف' });
    const content = textarea({ placeholder: 'نص الفصل أو ملخصه...' });
    newForm = h('div', { class: 'card', style: 'display:none' },
      h('h3', { text: 'فصل جديد' }),
      field('عنوان الفصل', title), field('المحتوى', content),
      h('button', { class: 'btn btn-primary', text: 'حفظ كمسودة', onclick: async () => {
        try {
          await api('/chapters', { method: 'POST', body: { title: title.value.trim(), content: content.value } });
          toast('تم حفظ الفصل كمسودة', 'success'); chapters(container);
        } catch (err) { toast(err.message, 'error'); }
      } }));
  }

  const toggle = isStudent ? h('button', { class: 'btn btn-primary', text: '+ فصل جديد', onclick: () => {
    newForm.style.display = newForm.style.display === 'none' ? '' : 'none';
  } }) : null;

  const cards = list.length ? list.map((c) => {
    const reviewBox = !isStudent && c.status === 'submitted' ? h('div', { class: 'card', style: 'background:var(--bg);margin-top:10px' },
      h('h4', { class: 'small', text: 'مراجعة الفصل' }),
      (() => {
        const feedback = textarea({ placeholder: 'ملاحظاتك وتوجيهاتك للطالب...' });
        return h('div', {}, feedback, h('div', {},
          h('button', { class: 'btn btn-success btn-small', text: '✓ اعتماد الفصل', onclick: async () => {
            try {
              await api(`/chapters/${c.id}/review`, { method: 'POST', body: { status: 'approved', feedback: feedback.value } });
              toast('تم اعتماد الفصل', 'success'); chapters(container);
            } catch (err) { toast(err.message, 'error'); }
          } }),
          h('button', { class: 'btn btn-primary btn-small', text: '↩ طلب تصحيحات', onclick: async () => {
            try {
              await api(`/chapters/${c.id}/review`, { method: 'POST', body: { status: 'corrections', feedback: feedback.value } });
              toast('تم إرسال التصحيحات', 'success'); chapters(container);
            } catch (err) { toast(err.message, 'error'); }
          } })));
      })()) : null;
    return h('div', { class: 'card' },
      h('div', { class: 'flex' }, h('h3', { text: c.title, style: 'margin:0' }), badge(c.status),
        h('span', { class: 'badge badge-role', text: `إصدار ${c.version}` }), h('span', { class: 'spacer' }),
        !isStudent ? h('span', { class: 'small muted', text: c.studentName }) : null),
      h('p', { class: 'small muted', text: `آخر تحديث: ${fmtDate(c.updatedAt)}` }),
      c.content ? h('p', { class: 'small', style: 'white-space:pre-wrap', text: c.content }) : null,
      c.feedback ? h('div', { class: 'apa-output small' }, h('strong', { text: '💬 ملاحظات المشرف: ' }), h('span', { text: c.feedback })) : null,
      isStudent && ['draft', 'corrections'].includes(c.status) ? h('button', { class: 'btn btn-primary btn-small', text: c.status === 'corrections' ? '↩ إيداع النسخة المصححة' : '📤 إيداع للمراجعة', onclick: async () => {
        try {
          await api(`/chapters/${c.id}/submit`, { method: 'POST' });
          toast('تم إيداع الفصل للمراجعة', 'success'); chapters(container);
        } catch (err) { toast(err.message, 'error'); }
      } }) : null,
      reviewBox);
  }) : [emptyState('لا توجد فصول بعد')];

  container.replaceChildren(
    pageTitle('📄 فصول المذكرة', isStudent ? 'إيداع فصول مذكرتك ومتابعة تصحيحها واعتمادها' : 'مراجعة فصول طلبتك وتقديم التغذية الراجعة'),
    toggle, newForm, h('div', {}, cards));
}

/* ------------------------------ Groups ------------------------------ */

export async function groups(container, params) {
  const groupId = params.get('id');
  if (groupId) return groupDetail(container, groupId);
  const list = await api('/groups');
  const cards = list.map((g) => h('div', { class: 'card' },
    h('h3', { text: g.name }),
    h('p', { class: 'small muted', text: g.topic }),
    h('p', { class: 'small', text: `المشرف: ${g.supervisorName} · الأعضاء: ${g.members.length}` }),
    h('a', { class: 'btn btn-ghost btn-small', href: `#/groups?id=${g.id}`, text: 'فتح فضاء الفوج' })));
  container.replaceChildren(
    pageTitle('👥 أفواج العمل', 'التنسيق الجماعي للمذكرات المشتركة ومشاريع المؤسسات الناشئة'),
    list.length ? h('div', { class: 'grid grid-2' }, cards) : emptyState('لا يوجد أفواج بعد'));
}

async function groupDetail(container, groupId) {
  const g = await api(`/groups/${groupId}`);
  const meUser = me();
  const isSupervisor = g.supervisorId === meUser.id || meUser.role === 'admin';

  const taskTitle = input({ placeholder: 'عنوان المهمة' });
  const assignable = isSupervisor ? g.members : [meUser];
  const taskAssignee = select(assignable.map((m) => ({ value: m.id, label: m.name })));
  const taskDue = input({ type: 'date' });

  const messagesBox = h('div', { class: 'chat-messages', style: 'max-height:340px' });
  function renderMessages() {
    messagesBox.replaceChildren(...(g.messages.length ? g.messages.map((m) => {
      const mine = m.fromId === meUser.id;
      return h('div', { class: `bubble ${mine ? 'mine' : 'theirs'}` },
        h('div', { text: m.text }),
        h('div', { class: 'bubble-meta', text: `${m.fromName} · ${fmtDate(m.createdAt)}` }));
    }) : [emptyState('لا رسائل في الفوج')]));
    messagesBox.scrollTop = messagesBox.scrollHeight;
  }
  renderMessages();

  const chatInput = textarea({ placeholder: 'رسالة للفوج...' });
  container.replaceChildren(
    h('a', { class: 'btn btn-ghost btn-small', href: '#/groups', text: '→ عودة إلى الأفواج' }),
    pageTitle(`👥 ${g.name}`, g.topic),
    h('div', { class: 'grid grid-2' },
      h('div', { class: 'card' },
        h('h3', { text: 'الأعضاء' }),
        h('p', { class: 'small', text: `المشرف: ${g.supervisorName}` }),
        g.members.map((m) => h('span', { class: 'badge badge-role', style: 'margin:2px', text: m.name }))),
      h('div', { class: 'card' },
        h('h3', { text: '✅ مهام الفوج' }),
        g.tasks.length ? g.tasks.map((t) => h('div', { class: 'flex', style: 'margin-bottom:6px' },
          h('input', { type: 'checkbox', checked: t.done, style: 'width:auto', onchange: async (e) => {
            await api(`/tasks/${t.id}`, { method: 'PATCH', body: { done: e.target.checked } });
            toast(e.target.checked ? 'تم إنجاز المهمة' : 'تم إعادة فتح المهمة', 'success');
            groupDetail(container, groupId);
          } }),
          h('span', { class: t.done ? 'small muted' : 'small', style: t.done ? 'text-decoration:line-through' : '', text: t.title }),
          h('span', { class: 'spacer' }),
          h('span', { class: 'badge badge-role', text: t.assigneeName }),
          t.dueDate ? h('span', { class: 'small muted', text: fmtDay(t.dueDate) }) : null)) : emptyState('لا مهام بعد'),
        h('div', { class: 'mt' },
          h('h4', { class: 'small', text: 'إضافة مهمة' }),
          taskTitle, taskAssignee, taskDue,
          h('button', { class: 'btn btn-primary btn-small', text: 'إضافة', onclick: async () => {
            try {
              await api(`/groups/${g.id}/tasks`, { method: 'POST', body: {
                title: taskTitle.value.trim(), assigneeId: taskAssignee.value,
                dueDate: taskDue.value ? new Date(taskDue.value).toISOString() : null,
              } });
              toast('تمت إضافة المهمة', 'success'); groupDetail(container, groupId);
            } catch (err) { toast(err.message, 'error'); }
          } }))),
    h('div', { class: 'card' },
      h('h3', { text: '💬 دردشة الفوج' }),
      messagesBox,
      h('div', { class: 'chat-composer' }, chatInput,
        h('button', { class: 'btn btn-primary', text: 'إرسال', onclick: async () => {
          const text = chatInput.value.trim();
          if (!text) return;
          await api(`/groups/${g.id}/messages`, { method: 'POST', body: { text } });
          chatInput.value = '';
          const fresh = await api(`/groups/${g.id}`);
          g.messages = fresh.messages;
          renderMessages();
        } })))));
}

/* ------------------------------ Evaluations ------------------------------ */

export async function evaluations(container) {
  const list = await api('/evaluations');
  const meUser = me();
  const isSupervisor = meUser.role === 'supervisor';
  const avg = list.length ? Math.round((list.reduce((s, e) => s + e.score, 0) / list.length) * 10) / 10 : null;

  let form = null;
  if (isSupervisor) {
    const mine = await api('/users?role=student&mine=1');
    const studentSelect = select(mine.map((s) => ({ value: s.id, label: s.name })));
    const score = input({ type: 'number', min: '0', max: '20', value: '15' });
    const period = input({ placeholder: 'مثال: السداسي الأول' });
    const comment = textarea({ placeholder: 'ملاحظات التقييم...' });
    form = h('div', { class: 'card' },
      h('h3', { text: '＋ تقييم دوري لطالب' }),
      h('div', { class: 'form-grid' }, field('الطالب', studentSelect), field('النقاط (/20)', score), field('الفترة', period)),
      field('التعليق', comment),
      h('button', { class: 'btn btn-primary', text: 'حفظ التقييم', onclick: async () => {
        try {
          await api('/evaluations', { method: 'POST', body: {
            studentId: studentSelect.value, score: Number(score.value),
            period: period.value.trim(), comment: comment.value.trim(),
          } });
          toast('تم حفظ التقييم', 'success'); evaluations(container);
        } catch (err) { toast(err.message, 'error'); }
      } }));
  }

  container.replaceChildren(
    pageTitle('⭐ التقييمات الدورية', isSupervisor ? 'تقييم تقدم طلبتك وتحفيزهم على الإنجاز' : 'تقييمات مشرفك لمتابعة تقدمك'),
    !isSupervisor && avg !== null ? h('div', { class: 'card stat-card' },
      h('div', { class: 'stat-value', text: `${avg} / 20` }), h('div', { class: 'stat-label', text: 'متوسط تقييمك' })) : null,
    form,
    list.length ? h('div', {}, list.map((e) => h('div', { class: 'card' },
      h('div', { class: 'flex' }, h('h3', { text: e.period || 'تقييم', style: 'margin:0' }),
        h('span', { class: 'badge badge-approved', text: `${e.score} / 20` }), h('span', { class: 'spacer' }),
        h('span', { class: 'small muted', text: isSupervisor ? e.studentName : `المشرف: ${e.supervisorName}` })),
      e.comment ? h('p', { class: 'small', text: e.comment }) : null,
      h('p', { class: 'small muted', text: fmtDate(e.createdAt) })))) : emptyState('لا توجد تقييمات بعد'));
}
