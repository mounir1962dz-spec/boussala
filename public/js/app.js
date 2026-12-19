import { api, session } from './api.js';
import { h, toast, ROLE_LABELS, fmtDate } from './helpers.js';
import * as academic from './views-academic.js';
import * as tools from './views-tools.js';

const NAV_ITEMS = [
  { path: '/dashboard', label: 'الرئيسية', icon: '🏠', roles: ['student', 'supervisor', 'admin', 'library'] },
  { path: '/messages', label: 'الرسائل', icon: '💬', roles: ['student', 'supervisor'] },
  { path: '/meetings', label: 'اللقاءات', icon: '🤝', roles: ['student', 'supervisor'] },
  { path: '/chapters', label: 'فصول المذكرة', icon: '📄', roles: ['student', 'supervisor'] },
  { path: '/documents', label: 'الوثائق', icon: '📑', roles: ['student', 'admin'] },
  { path: '/groups', label: 'فوج العمل', icon: '👥', roles: ['student', 'supervisor'] },
  { path: '/bmc', label: 'نموذج العمل BMC', icon: '📊', roles: ['student', 'supervisor'] },
  { path: '/evaluations', label: 'التقييمات', icon: '⭐', roles: ['student', 'supervisor'] },
  { path: '/library', label: 'المكتبة', icon: '📚', roles: ['admin', 'library'] },
  { path: '/apa', label: 'دليل APA', icon: '📝', roles: ['student', 'supervisor'] },
  { path: '/calendar', label: 'الرزنامة', icon: '🗓️', roles: ['student', 'supervisor', 'admin', 'library'] },
  { path: '/admin', label: 'لوحة الإدارة', icon: '⚙️', roles: ['admin'] },
];

const ROUTES = {
  '/dashboard': academic.dashboard,
  '/messages': academic.messages,
  '/meetings': academic.meetings,
  '/chapters': academic.chapters,
  '/groups': academic.groups,
  '/evaluations': academic.evaluations,
  '/documents': tools.documents,
  '/library': tools.library,
  '/apa': tools.apa,
  '/bmc': tools.bmc,
  '/calendar': tools.calendar,
  '/admin': tools.admin,
};

const DEMO_ACCOUNTS = [
  { username: 'nour', label: 'ستي نور الهدى — طالبة (مسار مؤسسة ناشئة)' },
  { username: 'ahmed', label: 'أحمد بنعلي — طالب' },
  { username: 'sara', label: 'سارة ماحي — طالبة' },
  { username: 'boussanan', label: 'بوسنان بكير — مشرف' },
  { username: 'bichi', label: 'بيشي اسماعيل — مشرف' },
  { username: 'admin', label: 'مصلحة الإشراف الأكاديمي — إدارة' },
  { username: 'library', label: 'مكتبة الجامعة' },
];

let currentUser = null;

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/dashboard';
  const [path, query = ''] = raw.split('?');
  return { path, params: new URLSearchParams(query) };
}

function renderLogin(root) {
  const username = h('input', { type: 'text', placeholder: 'اسم المستخدم', required: true, autocomplete: 'username' });
  const password = h('input', { type: 'password', placeholder: 'كلمة المرور', required: true, autocomplete: 'current-password' });
  const errorBox = h('p', { class: 'small', style: 'color:var(--danger);min-height:1.4em' });
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      errorBox.textContent = '';
      try {
        const data = await api('/auth/login', { method: 'POST', body: { username: username.value.trim(), password: password.value } });
        session.save(data.token, data.user);
        currentUser = data.user;
        location.hash = '#/dashboard';
        render();
      } catch (err) {
        errorBox.textContent = err.message;
      }
    },
  },
    h('div', { class: 'brand' },
      h('div', { class: 'logo-big', text: '🧭' }),
      h('h1', { text: 'بوصلة BOUSSALA' }),
      h('p', { text: 'منصة رقمية موحدة للإشراف الأكاديمي — طالب · مشرف · إدارة · مكتبة' })),
    h('label', { text: 'اسم المستخدم' }), username,
    h('label', { text: 'كلمة المرور' }), password,
    errorBox,
    h('button', { class: 'btn btn-primary', type: 'submit', style: 'width:100%;margin-top:10px', text: 'تسجيل الدخول' }),
    h('details', { class: 'demo-accounts' },
      h('summary', { text: 'حسابات تجريبية (كلمة المرور: 123456)' }),
      DEMO_ACCOUNTS.map((acc) => h('div', { class: 'account' },
        h('span', { text: acc.label }),
        h('button', {
          class: 'btn btn-ghost btn-small', type: 'button', text: 'تعبئة',
          onclick: () => { username.value = acc.username; password.value = '123456'; },
        })))));
  root.replaceChildren(h('div', { class: 'login-wrap' }, h('div', { class: 'login-card' }, form)));
}

async function toggleNotifications(anchor) {
  const existing = document.querySelector('.notif-panel');
  if (existing) { existing.remove(); return; }
  let items = [];
  try { items = await api('/notifications'); } catch (err) { toast(err.message, 'error'); }
  const panel = h('div', { class: 'notif-panel' },
    h('h3', { class: 'small', text: '🔔 التنبيهات', style: 'padding:4px 8px' }),
    items.length === 0 ? h('p', { class: 'empty small', text: 'لا توجد تنبيهات' }) : null,
    items.map((n) => h('a', { class: 'notif-item', href: `#${n.link}` },
      h('div', { text: n.text }), h('small', { text: fmtDate(n.date) }))));
  anchor.append(panel);
}

function renderLayout(root, path) {
  const user = currentUser;
  const bell = h('button', { class: 'icon-btn', title: 'التنبيهات', text: '🔔', onclick: (e) => toggleNotifications(e.currentTarget) });
  const topbar = h('header', { class: 'topbar' }, h('div', { class: 'topbar-row' },
    h('div', { class: 'brand-mini' }, h('span', { text: '🧭' }), h('span', { text: 'بوصلة BOUSSALA' })),
    bell,
    h('div', { class: 'user-chip' },
      h('span', { class: 'chip-name', text: user.name }),
      h('span', { class: 'role-badge', text: ROLE_LABELS[user.role] }),
      h('button', {
        class: 'icon-btn', title: 'تسجيل الخروج', text: '⏻',
        onclick: async () => {
          try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
          session.clear(); currentUser = null; location.hash = '#/'; render();
        },
      }))));

  const links = NAV_ITEMS.filter((item) => item.roles.includes(user.role)).map((item) =>
    h('a', { href: `#${item.path}`, class: path === item.path ? 'active' : '', text: `${item.icon} ${item.label}` }));
  const nav = h('nav', { class: 'mainnav' }, h('div', { class: 'mainnav-row' }, links));

  const container = h('main', { class: 'container', id: 'view' });
  root.replaceChildren(topbar, nav, container);
  return container;
}

async function render() {
  const root = document.getElementById('app');
  if (!currentUser) { renderLogin(root); return; }
  const { path, params } = parseHash();
  const view = ROUTES[path] || ROUTES['/dashboard'];
  const container = renderLayout(root, path in ROUTES ? path : '/dashboard');
  try {
    await view(container, params);
  } catch (err) {
    container.replaceChildren(h('div', { class: 'card' }, h('p', { class: 'muted', text: err.message })));
  }
  window.scrollTo(0, 0);
}

async function boot() {
  if (session.token) {
    try {
      const data = await api('/auth/me');
      currentUser = data.user;
      session.save(session.token, currentUser);
    } catch { currentUser = null; }
  }
  window.addEventListener('hashchange', render);
  await render();
}

boot();
