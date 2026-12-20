import { h, uid, srOnly } from './dom.js';
import { STATUS_LABELS, STATUS_TONE, initial } from './format.js';
import { isAbort } from './api.js';

/* ------------------------------ إشعارات منبثقة ------------------------------ */

export function toast(message, type = 'info') {
  const isError = type === 'error';
  const host = document.getElementById(isError ? 'toasts-alert' : 'toasts');
  if (!host) return;
  const el = h('div', { class: `toast toast-${type}` },
    h('span', { text: message }),
    h('button', { type: 'button', class: 'toast-close', 'aria-label': 'إغلاق الإشعار', text: '×', onclick: () => el.remove() }));
  host.append(el);
  setTimeout(() => el.remove(), isError ? 10000 : 5000);
}

export const reportError = (err) => {
  if (isAbort(err)) return;
  toast(err && err.message ? err.message : 'حدث خطأ غير متوقع', 'error');
};

/* ------------------------------ عناصر عامة ------------------------------ */

export const pageHeader = (title, sub, actions) => h('header', { class: 'page-header' },
  h('div', {},
    h('h1', { class: 'page-title', tabindex: '-1', text: title }),
    sub ? h('p', { class: 'page-sub', text: sub }) : null),
  actions ? h('div', { class: 'page-actions' }, actions) : null);

export const emptyState = (text, action) => h('div', { class: 'empty' }, h('p', { text }), action || null);

export const badge = (status, label) => h('span', {
  class: `badge badge-${STATUS_TONE[status] || 'neutral'}`, text: label || STATUS_LABELS[status] || status,
});

export const roleBadge = (text) => h('span', { class: 'badge badge-brand', text });

export const avatar = (name) => h('span', { class: 'avatar', 'aria-hidden': 'true', text: initial(name) });

export const loadingBlock = (text = 'جارٍ التحميل…') => h('div', { class: 'loading', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('span', { text }));

export const card = (...children) => h('section', { class: 'card' }, ...children);

/* ------------------------------ حقول النماذج ------------------------------ */

export function field(labelText, control, { hint } = {}) {
  if (!control.id) control.id = uid('f');
  const hintEl = hint ? h('p', { class: 'hint', id: `${control.id}-hint`, text: hint }) : null;
  if (hintEl) control.setAttribute('aria-describedby', hintEl.id);
  return h('div', { class: 'field' }, h('label', { for: control.id, text: labelText }), control, hintEl);
}

export const input = (attrs = {}) => h('input', { type: 'text', autocomplete: 'off', ...attrs });
export const textarea = (attrs = {}) => h('textarea', { rows: 4, ...attrs });

export function select(options, attrs = {}) {
  const el = h('select', attrs);
  for (const o of options) el.append(h('option', { value: o.value, text: o.label }));
  if (attrs.value !== undefined) el.value = attrs.value;
  return el;
}

export const fieldGrid = (...fields) => h('div', { class: 'field-grid' }, ...fields);

/* ------------------------------ أزرار وإرسال النماذج ------------------------------ */

export const button = (text, { variant = 'secondary', small = false, ...attrs } = {}) =>
  h('button', { type: 'button', class: `btn btn-${variant}${small ? ' btn-sm' : ''}`, text, ...attrs });

/** يعطّل الزر أثناء العملية لمنع الإرسال المزدوج. */
export async function busy(btn, fn) {
  if (btn.getAttribute('aria-busy') === 'true') return undefined;
  btn.setAttribute('aria-busy', 'true');
  btn.disabled = true;
  try { return await fn(); } finally {
    if (btn.isConnected) { btn.disabled = false; btn.removeAttribute('aria-busy'); }
  }
}

/** ربط نموذج: يمنع التكرار، يعرض الخطأ، ويمرّر الحدث إلى المعالج. */
export function onSubmit(form, handler) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = event.submitter || form.querySelector('button[type=submit]');
    const run = async () => {
      try { await handler(event); } catch (err) { reportError(err); }
    };
    if (submit) await busy(submit, run); else await run();
  });
}

/** زر إجراء منفرد (خارج نموذج) يعالج الخطأ ويمنع التكرار. */
export function action(btn, handler) {
  btn.addEventListener('click', () => busy(btn, async () => {
    try { await handler(); } catch (err) { reportError(err); }
  }));
  return btn;
}

/* ------------------------------ النوافذ الحوارية ------------------------------ */

/**
 * نافذة <dialog> أصلية (تحبس التركيز وتُغلق بـ Esc).
 * onConfirm قد تكون غير متزامنة؛ إن رمت خطأً يبقى الحوار مفتوحاً ويعرضه.
 * يعيد قيمة onConfirm، أو null عند الإلغاء.
 */
export function openDialog({ title, content, confirmText = 'تأكيد', cancelText = 'إلغاء', danger = false, onConfirm }) {
  return new Promise((resolve) => {
    const previous = document.activeElement;
    const errorBox = h('p', { class: 'form-error', role: 'alert' });
    const titleId = uid('dlg');
    const confirmBtn = h('button', { type: 'submit', class: `btn btn-${danger ? 'danger' : 'primary'}`, text: confirmText });
    const cancelBtn = h('button', { type: 'button', class: 'btn btn-secondary', text: cancelText });
    const form = h('form', { method: 'dialog', class: 'dialog-form' },
      h('h2', { id: titleId, class: 'dialog-title', text: title }),
      content || null, errorBox,
      h('div', { class: 'dialog-actions' }, confirmBtn, cancelBtn));
    const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': titleId }, form);
    let result = null;
    const finish = () => { dialog.close(); };
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (previous && previous.isConnected && previous.focus) previous.focus();
      resolve(result);
    });
    cancelBtn.addEventListener('click', finish);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      errorBox.textContent = '';
      await busy(confirmBtn, async () => {
        try {
          result = onConfirm ? await onConfirm() : true;
          if (result === undefined || result === null) result = true;
          finish();
        } catch (err) {
          if (!isAbort(err)) errorBox.textContent = err.message || 'تعذّر تنفيذ الإجراء';
        }
      });
    });
    document.body.append(dialog);
    dialog.showModal();
    const first = dialog.querySelector('input, select, textarea');
    (first || cancelBtn).focus();
  });
}

export const confirmDialog = (message, { title = 'تأكيد الإجراء', confirmText = 'تأكيد', danger = false } = {}) =>
  openDialog({ title, confirmText, danger, content: h('p', { class: 'dialog-text', text: message }) }).then(Boolean);

/* ------------------------------ نسخ إلى الحافظة ------------------------------ */

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = h('textarea', { class: 'offscreen', 'aria-hidden': 'true', readonly: true });
    area.value = text;
    document.body.append(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
    return ok;
  }
}

export { srOnly };
