/**
 * بناء DOM بلا innerHTML ولا style مضمّن (سياسة CSP تمنعهما).
 * كل النصوص تمر عبر textContent، فلا يوجد مسار لحقن HTML.
 */
const PROPS = new Set(['value', 'checked', 'disabled', 'selected', 'indeterminate']);

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  const deferred = [];
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'style' || key === 'html') throw new Error(`"${key}" غير مسموح: استعمل class أو textContent`);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (PROPS.has(key)) deferred.push([key, value]);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === 'object' && child.nodeType ? child : document.createTextNode(String(child)));
  }
  // value/selected بعد إلحاق الأبناء كي تعمل مع select.
  for (const [key, value] of deferred) el[key] = value;
  return el;
}

export const clear = (el) => { el.replaceChildren(); return el; };

let counter = 0;
export const uid = (prefix = 'id') => `${prefix}-${++counter}`;

/** نص للقارئات الشاشية فقط. */
export const srOnly = (text) => h('span', { class: 'sr-only', text });
