import { api, bus, isAbort } from './lib/api.js';
import { h } from './lib/dom.js';
import { ROLE_LABELS, fmtDateTime } from './lib/format.js';
import { toast, loadingBlock, button, action, srOnly } from './lib/ui.js';

/* ------------------------------ الخريطة: المسارات والتنقل ------------------------------ */

const ALL = ['student', 'supervisor', 'admin', 'library'];
const ACADEMIC = ['student', 'supervisor'];

const ROUTES = {
  '/dashboard': { title: 'الرئيسية', roles: ALL, load: () => import('./views/dashboard.js') },
  '/messages': { title: 'الرسائل', roles: ACADEMIC, load: () => import('./views/messages.js') },
  '/meetings': { title: 'اللقاءات', roles: ACADEMIC, load: () => import('./views/meetings.js') },
  '/chapters': { title: 'فصول المذكرة', roles: ACADEMIC, load: () => import('./views/chapters.js') },
  '/groups': { title: 'أفواج العمل', roles: ['student', 'supervisor', 'admin'], load: () => import('./views/groups.js') },
  '/bmc': { title: 'نموذج العمل BMC', roles: ACADEMIC, load: () => import('./views/bmc.js') },
  '/evaluations': { title: 'التقييمات', roles: ACADEMIC, load: () => import('./views/evaluations.js') },
  '/documents': { title: 'الوثائق', roles: ['student', 'admin'], load: () => import('./views/documents.js') },
  '/library': { title: 'المكتبة', roles: ALL, load: () => import('./views/library.js') },
  '/apa': { title: 'دليل APA', roles: ACADEMIC, load: () => import('./views/apa.js') },
  '/calendar': { title: 'الرزنامة', roles: ALL, load: () => import('./views/calendar.js') },
  '/admin': { title: 'لوحة الإدارة', roles: ['admin'], load: () => import('./views/admin.js') },
  '/account': { title: 'حسابي', roles: ALL, hidden: true, load: () => import('./views/account.js') },
  '/verify': { title: 'التحقق من وثيقة', roles: null, hidden: true, load: () => import('./views/verify.js') },
};

const state = { user: null, expired: false, ctl: null, cleanups: [], seq: 0, layout: null, rendered: false };

const parseHash = () => {
  const raw = location.hash.replace(/^#/, '') || '/dashboard';
  const [path, query = ''] = raw.split('?');
  return { path, params: new URLSearchParams(query) };
};

export const navigate = (hash) => { location.hash = hash; };

/* ------------------------------ جرس التنبيهات ------------------------------ */

function createBell() {
  const countEl = h('span', { class: 'bell-count', hidden: true });
  const toggle = h('button', {
    type: 'button', class: 'icon-btn bell', 'aria-expanded': 'false', 'aria-controls': 'notif-panel', 'aria-haspopup': 'true',
  }, h('span', { class: 'bell-icon', 'aria-hidden': 'true', text: '🔔' }), srOnly('التنبيهات'), countEl);
  const panel = h('div', { id: 'notif-panel', class: 'notif-panel', hidden: true });
  const wrap = h('div', { class: 'bell-wrap' }, toggle, panel);
  let items = [];

  const draw = () => {
    const pending = items.filter((n) => n.actionable).length;
    countEl.hidden = pending === 0;
    countEl.textContent = pending > 9 ? '9+' : String(pending);
    countEl.replaceChildren(h('span', { 'aria-hidden': 'true', text: pending > 9 ? '9+' : String(pending) }), srOnly(`${pending} تنبيهات تنتظر إجراءً`));
    panel.replaceChildren(
      h('h2', { class: 'notif-title', text: 'التنبيهات' }),
      items.length
        ? h('ul', { class: 'notif-list' }, items.map((n) => h('li', {},
          h('a', { class: `notif-item${n.actionable ? ' is-action' : ''}`, href: `#${n.link}`, onclick: () => close() },
            h('span', { text: n.text }), h('small', { text: fmtDateTime(n.date) })))))
        : h('p', { class: 'notif-empty', text: 'لا توجد تنبيهات.' }));
  };

  async function refresh() {
    try { items = await api('/notifications'); draw(); } catch (err) { if (!isAbort(err) && err.status !== 401) { /* الجرس لا يزعج المستخدم بفشل صامت */ } }
  }

  function open() {
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    refresh();
  }
  function close(restoreFocus = false) {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    if (restoreFocus) toggle.focus();
  }
  toggle.addEventListener('click', () => (panel.hidden ? open() : close()));
  const onDocClick = (e) => { if (!panel.hidden && !wrap.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === 'Escape' && !panel.hidden) close(true); };
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onKey);
  const timer = setInterval(() => { if (!document.hidden) refresh(); }, 60000);
  const onVisible = () => { if (!document.hidden) refresh(); };
  document.addEventListener('visibilitychange', onVisible);
  refresh();

  return {
    element: wrap,
    refresh,
    dispose: () => {
      clearInterval(timer);
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVisible);
    },
  };
}

/* ------------------------------ الإطار العام ------------------------------ */

function buildLayout(user) {
  const bell = createBell();
  const navLinks = Object.entries(ROUTES)
    .filter(([, r]) => !r.hidden && r.roles && r.roles.includes(user.role))
    .map(([path, r]) => h('a', { href: `#${path}`, class: 'nav-link', dataset: { path }, text: r.title }));
  const nav = h('nav', { id: 'main-nav', class: 'main-nav', 'aria-label': 'التنقل الرئيسي' }, h('div', { class: 'main-nav-inner' }, navLinks));
  const menuBtn = h('button', { type: 'button', class: 'icon-btn menu-btn', 'aria-expanded': 'false', 'aria-controls': 'main-nav' }, h('span', { 'aria-hidden': 'true', text: '☰' }), srOnly('القائمة'));
  menuBtn.addEventListener('click', () => {
    const open = nav.classList.toggle('is-open');
    menuBtn.setAttribute('aria-expanded', String(open));
  });
  nav.addEventListener('click', (e) => {
    if (e.target.closest('a')) { nav.classList.remove('is-open'); menuBtn.setAttribute('aria-expanded', 'false'); }
  });

  const logout = action(button('خروج', { variant: 'ghost', small: true }), async () => {
    try { await api('/auth/logout', { method: 'POST', anonymous: true }); } catch { /* الجلسة تنتهي محلياً في كل الأحوال */ }
    state.user = null;
    state.expired = false;
    navigate('#/');
    start();
  });

  const header = h('header', { class: 'topbar' }, h('div', { class: 'topbar-inner' },
    menuBtn,
    h('a', { class: 'brand', href: '#/dashboard' }, h('img', { src: '/favicon.svg', alt: '', width: '32', height: '32' }), h('span', { text: 'بوصلة' })),
    h('span', { class: 'spacer' }),
    bell.element,
    h('a', { class: 'user-chip', href: '#/account', 'aria-label': `حسابي: ${user.name}` },
      h('span', { class: 'user-name', text: user.name }), h('span', { class: 'badge badge-brand', text: ROLE_LABELS[user.role] })),
    logout));

  const main = h('main', { id: 'main', class: 'container', tabindex: '-1' });
  return { header, nav, main, bell, setActive: (path) => navLinks.forEach((a) => {
    if (a.dataset.path === path) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }) };
}

function disposeView() {
  if (state.ctl) state.ctl.abort();
  state.ctl = null;
  const fns = state.cleanups;
  state.cleanups = [];
  fns.forEach((fn) => { try { fn(); } catch { /* تنظيف لا يجب أن يكسر التنقل */ } });
}

function disposeLayout() {
  disposeView();
  if (state.layout) state.layout.bell.dispose();
  state.layout = null;
}

/* ------------------------------ العرض ------------------------------ */

async function renderRoute({ focus = true } = {}) {
  const user = state.user;
  const { path, params } = parseHash();
  let route = ROUTES[path];
  let routePath = path;

  if (!route || (route.roles && !user) || (route.roles && !route.roles.includes(user.role))) {
    if (!user) return renderLoginPage();
    routePath = '/dashboard';
    route = ROUTES[routePath];
    if (path !== routePath) history.replaceState(null, '', '#/dashboard');
  }

  if (!user) return renderPublicPage(route, params);
  if (user.mustChangePassword) { routePath = '/account'; route = ROUTES[routePath]; }

  if (!state.layout) {
    state.layout = buildLayout(user);
    document.getElementById('app').replaceChildren(
      state.layout.header, state.layout.nav, state.layout.main,
      h('footer', { class: 'footer', text: 'بوصلة — منصة الإشراف الأكاديمي · جامعة غرداية · التوقيت: الجزائر (UTC+1)' }));
  }
  const { main } = state.layout;
  if (user.mustChangePassword) state.layout.nav.hidden = true; else state.layout.nav.hidden = false;
  state.layout.setActive(routePath);

  disposeView();
  const seq = ++state.seq;
  const ctl = new AbortController();
  state.ctl = ctl;
  main.replaceChildren(loadingBlock());
  document.title = `${route.title} — بوصلة`;

  const ctx = {
    root: main, params, user, signal: ctl.signal, path: routePath,
    onCleanup: (fn) => state.cleanups.push(fn),
    reload: () => renderRoute({ focus: false }),
    refreshBell: () => state.layout && state.layout.bell.refresh(),
    setUser: (u) => { state.user = u; },
    navigate,
  };

  try {
    const mod = await route.load();
    if (seq !== state.seq) return;
    main.replaceChildren();
    await mod.default(ctx);
    if (seq !== state.seq) return;
    // التركيز على العنوان عند التنقل فقط؛ أول تحميل يترك أول Tab لرابط «انتقل إلى المحتوى».
    if (focus && state.rendered) {
      const heading = main.querySelector('h1');
      if (heading) heading.focus({ preventScroll: true }); else main.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
    state.rendered = true;
  } catch (err) {
    if (isAbort(err) || seq !== state.seq) return;
    if (err.status === 401 || err.code === 'PASSWORD_CHANGE_REQUIRED') return;
    main.replaceChildren(h('section', { class: 'card error-card', role: 'alert' },
      h('h1', { class: 'page-title', tabindex: '-1', text: 'تعذّر تحميل الصفحة' }),
      h('p', { text: err.status === 404 ? 'المورد المطلوب غير موجود أو لا تملك صلاحية الاطلاع عليه.' : err.message }),
      button('إعادة المحاولة', { variant: 'primary', onclick: () => renderRoute({ focus: false }) })));
  }
}

async function renderPublicPage(route, params) {
  disposeLayout();
  document.title = `${route.title} — بوصلة`;
  const main = h('main', { id: 'main', class: 'public', tabindex: '-1' }, loadingBlock());
  document.getElementById('app').replaceChildren(main);
  const ctl = new AbortController();
  state.ctl = ctl;
  const mod = await route.load();
  main.replaceChildren();
  await mod.default({ root: main, params, user: null, signal: ctl.signal, onCleanup: (fn) => state.cleanups.push(fn), navigate });
}

async function renderLoginPage() {
  disposeLayout();
  document.title = 'تسجيل الدخول — بوصلة';
  const main = h('main', { id: 'main', class: 'public', tabindex: '-1' });
  document.getElementById('app').replaceChildren(main);
  const mod = await import('./views/login.js');
  const notice = state.expired ? 'انتهت جلستك. سجّل الدخول من جديد لمتابعة عملك.' : '';
  state.expired = false;
  mod.default({
    root: main, notice,
    onSuccess: (user) => {
      state.user = user;
      if (!location.hash || location.hash === '#/' || location.hash === '#') navigate('#/dashboard');
      renderRoute();
    },
  });
}

/* ------------------------------ الإقلاع ------------------------------ */

async function start() {
  try {
    const data = await api('/auth/me', { anonymous: true });
    state.user = data.user;
  } catch {
    state.user = null;
  }
  await renderRoute();
}

bus.addEventListener('unauthorized', () => {
  if (!state.user) return;
  state.user = null;
  state.expired = true;
  renderRoute();
});

bus.addEventListener('password-change', () => {
  if (!state.user || state.user.mustChangePassword) return;
  state.user = { ...state.user, mustChangePassword: true };
  toast('يجب تغيير كلمة المرور أولاً قبل المتابعة.', 'info');
  renderRoute();
});

window.addEventListener('hashchange', () => { renderRoute(); });

// تنظيف بقايا النسخة السابقة التي كانت تخزّن الرمز وبيانات المستخدم في المتصفح.
try { localStorage.removeItem('boussala_token'); localStorage.removeItem('boussala_user'); } catch { /* التخزين غير متاح */ }

start();
