import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { ROLE_LABELS, fmtDateTime } from '../lib/format.js';
import { createRecorder, recordingSupported } from '../lib/recorder.js';
import { avatar, card, emptyState, onSubmit, pageHeader, reportError, srOnly, textarea } from '../lib/ui.js';

const POLL_MS = 7000;

export default async function messages({ root, user, params, signal, onCleanup, refreshBell }) {
  const [users, unread] = await Promise.all([api('/users', { signal }), api('/messages/unread', { signal })]);
  const rank = (u) => (user.role === 'student' ? (u.role === 'supervisor' ? 0 : 1) : (u.role === 'student' ? 0 : 1));
  const contacts = users.filter((u) => u.id !== user.id).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'ar'));

  if (!contacts.length) {
    root.replaceChildren(pageHeader('الرسائل', 'فضاء تواصل رسمي بين الطالب والمشرف'),
      card(emptyState(user.role === 'student' ? 'لم يُكلَّف لك مشرف بعد، فلا يوجد من تراسله.' : 'لا يوجد طلبة مكلَّفون بك بعد.')));
    return;
  }

  const requested = params.get('with');
  const selected = contacts.find((c) => c.id === requested) || (requested ? null : contacts[0]);

  const contactList = h('ul', { class: 'contact-list' }, contacts.map((c) => {
    const n = unread[c.id] || 0;
    return h('li', {}, h('a', { class: 'contact', href: `#/messages?with=${encodeURIComponent(c.id)}`, 'aria-current': selected && c.id === selected.id ? 'true' : null },
      avatar(c.name),
      h('span', { class: 'contact-text' }, h('strong', { text: c.name }), h('small', { text: c.title || ROLE_LABELS[c.role] })),
      n ? h('span', { class: 'count' }, h('span', { 'aria-hidden': 'true', text: String(n) }), srOnly(`${n} رسائل غير مقروءة`)) : null));
  }));

  if (!selected) {
    root.replaceChildren(pageHeader('الرسائل', 'فضاء تواصل رسمي بين الطالب والمشرف'),
      h('div', { class: 'chat-layout' }, card(h('h2', { class: 'sr-only', text: 'جهات الاتصال' }), contactList),
        card(emptyState('هذا المحاور غير متاح لك. اختر أحد المحاورين من القائمة.'))));
    return;
  }

  /* ----- المحادثة ----- */
  const log = h('div', { class: 'chat-log', role: 'log', 'aria-label': `رسائل المحادثة مع ${selected.name}`, tabindex: '0' });
  let signature = '';
  let seq = 0;

  function draw(list, forceScroll) {
    const sig = list.map((m) => m.id).join(',');
    if (sig === signature) return; // لا نعيد البناء إن لم يتغير شيء: يحفظ تشغيل الصوت الجاري
    signature = sig;
    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    log.replaceChildren(...(list.length ? list.map((m) => {
      const mine = m.fromId === user.id;
      return h('div', { class: `bubble ${mine ? 'mine' : 'theirs'}` },
        m.text ? h('p', { class: 'bubble-text', text: m.text, dir: 'auto' }) : null,
        m.audioUrl ? h('audio', { controls: true, preload: 'none', src: m.audioUrl, 'aria-label': 'ملاحظة صوتية' }) : null,
        h('span', { class: 'bubble-meta', text: `${mine ? 'أنت' : m.fromName} · ${fmtDateTime(m.createdAt)}` }));
    }) : [emptyState('لا توجد رسائل بعد. ابدأ المحادثة.')]));
    if (forceScroll || nearBottom) log.scrollTop = log.scrollHeight;
  }

  async function load(forceScroll = false) {
    const mine = ++seq; // رد قديم لا يطغى على رد أحدث
    const list = await api(`/messages?with=${encodeURIComponent(selected.id)}&limit=200`, { signal });
    if (mine !== seq) return;
    draw(list, forceScroll);
    if (list.some((m) => m.fromId === selected.id && !(m.readBy || []).includes(user.id))) {
      await api('/messages/read', { method: 'POST', body: { with: selected.id }, signal });
      refreshBell();
    }
  }

  const timer = setInterval(() => { if (!document.hidden) load(false).catch(() => {}); }, POLL_MS);
  const onVisible = () => { if (!document.hidden) load(false).catch(() => {}); };
  document.addEventListener('visibilitychange', onVisible);

  /* ----- الإرسال ----- */
  const text = textarea({ rows: 2, maxlength: '4000', 'aria-label': 'نص الرسالة', placeholder: 'اكتب رسالتك…', dir: 'auto' });
  const composer = h('form', { class: 'composer' }, text, h('button', { type: 'submit', class: 'btn btn-primary', text: 'إرسال' }));
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); composer.requestSubmit(); } });
  onSubmit(composer, async () => {
    const value = text.value.trim();
    if (!value) return;
    await api('/messages', { method: 'POST', body: { to: selected.id, text: value } });
    text.value = '';
    await load(true);
  });

  const recorder = recordingSupported()
    ? createRecorder({ send: (audio) => api('/messages', { method: 'POST', body: { to: selected.id, audio } }), onDone: () => load(true).catch(reportError) })
    : null;

  onCleanup(() => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
    if (recorder) recorder.dispose(); // يغلق الميكروفون عند مغادرة الصفحة
  });

  root.replaceChildren(
    pageHeader('الرسائل', 'فضاء تواصل رسمي بين الطالب والمشرف'),
    h('div', { class: 'chat-layout' },
      h('nav', { class: 'card contacts', 'aria-label': 'جهات الاتصال' }, contactList),
      h('section', { class: 'card chat' },
        h('h2', { class: 'chat-title', text: `${selected.name} · ${ROLE_LABELS[selected.role]}` }),
        log, composer,
        h('p', { class: 'hint', text: 'Enter للإرسال، وShift+Enter لسطر جديد.' }),
        recorder ? recorder.element : h('p', { class: 'hint', text: 'التسجيل الصوتي غير مدعوم في هذا المتصفح.' }))));

  await load(true);
}
