export const ROLE_LABELS = { student: 'طالب', supervisor: 'مشرف', admin: 'إدارة', library: 'مكتبة' };

export const STATUS_LABELS = {
  draft: 'مسودة', submitted: 'مودع', corrections: 'تصحيحات مطلوبة', approved: 'معتمد',
  pending: 'قيد الانتظار', validated: 'مصدق', confirmed: 'مؤكد', cancelled: 'ملغى',
};

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([key, value]) => {
    if (value === undefined || value === null || value === false) return;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key === 'html') el.innerHTML = value;
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key === 'value') el.value = value;
    else if (key === 'checked' || key === 'disabled') el[key] = Boolean(value);
    else el.setAttribute(key, value);
  });
  children.flat().forEach((child) => {
    if (child === null || child === undefined || child === false) return;
    el.append(child.nodeType ? child : document.createTextNode(String(child)));
  });
  return el;
}

export function fmtDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('ar-DZ', { dateStyle: 'medium', timeStyle: 'short' });
}

export function fmtDay(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('ar-DZ', { dateStyle: 'full' });
}

export function toast(message, type = '') {
  const container = document.getElementById('toast-container');
  const el = h('div', { class: `toast ${type}`, text: message });
  container.append(el);
  setTimeout(() => el.remove(), 3500);
}

export function badge(status) {
  return h('span', { class: `badge badge-${status}`, text: STATUS_LABELS[status] || status });
}

export function pageTitle(title, sub) {
  return h('div', {}, h('h2', { class: 'page-title', text: title }), sub ? h('p', { class: 'page-sub', text: sub }) : null);
}

export function emptyState(text) {
  return h('div', { class: 'empty', text });
}

export function field(labelText, input) {
  return h('div', {}, h('label', { text: labelText }), input);
}

export function input(attrs = {}) {
  return h('input', { type: 'text', ...attrs });
}

export function textarea(attrs = {}) {
  return h('textarea', attrs);
}

export function select(options, attrs = {}) {
  const el = h('select', attrs);
  options.forEach((o) => {
    const opt = h('option', { value: o.value, text: o.label });
    if (o.selected) opt.selected = true;
    el.append(opt);
  });
  return el;
}

export function avatar(name) {
  return h('div', { class: 'avatar', text: (name || '?').trim().charAt(0) });
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
