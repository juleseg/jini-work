import { h } from '../dom.js';
import { t, getLang, setLang } from '../i18n.js';
import { setStored } from '../prefs.js';
import { href } from '../router.js';
import { icon } from './icons.js';
import { button } from './button.js';
import { openModal } from './modal.js';
import { saveSettings } from '../data.js';
import { reportError } from '../supabase.js';
import { get as getPref, set as setPref, onPrefsChange } from '../ui/store.js';

// Sections de l'application ; « Aujourd'hui » est l'accueil. Clés littérales pour le contrôle i18n.
export const NAV = [
  { id: 'today', path: '/', labelKey: 'nav.today', icon: 'home' },
  { id: 'offers', path: '/offers', labelKey: 'nav.offers', icon: 'briefcase' },
  { id: 'applications', path: '/applications', labelKey: 'nav.applications', icon: 'file' },
  { id: 'goals', path: '/goals', labelKey: 'nav.goals', icon: 'target' },
  { id: 'contacts', path: '/contacts', labelKey: 'nav.contacts', icon: 'users' },
  { id: 'master', path: '/master', labelKey: 'nav.master_french', icon: 'cap' },
  { id: 'dashboard', path: '/dashboard', labelKey: 'nav.dashboard', icon: 'chart' },
  { id: 'assistant', path: '/assistant', labelKey: 'nav.assistant', icon: 'chat' },
  { id: 'settings', path: '/settings', labelKey: 'nav.settings', icon: 'gear' },
];
const BOTTOM_IDS = ['today', 'offers', 'applications', 'goals'];

/** Bouton FR/EN, visible en permanence (écran de connexion compris). */
export function langToggle({ persist = false } = {}) {
  const other = getLang() === 'en' ? 'fr' : 'en';
  const el = button({ label: t('app.lang_toggle'), variant: 'secondary', ariaLabel: t('app.lang_toggle_label'), extra: { lang: other } });
  el.classList.add('btn--lang');
  el.addEventListener('click', async () => {
    try { await setLang(other); } catch (err) { reportError(err); return; }
    setStored('lang', other);
    if (persist) saveSettings({ ui_language: other }).catch(() => {});
  });
  return el;
}

/** Lien d'évitement : déplace le focus sur le contenu (sans toucher au hash, réservé au routeur). */
function skipLink() {
  const a = h('a', { class: 'skip-link', href: '#main' }, t('a11y.skip_to_content'));
  a.addEventListener('click', (e) => { e.preventDefault(); document.getElementById('main')?.focus(); });
  return a;
}

export function brand() { return h('a', { class: 'brand', href: href('/') }, t('app.name')); }

/** En-tête. `tools` : boutons de la session connectée (recherche, ajout rapide, assistant), placés avant la langue. */
export function renderTopbar({ persistLang = false, tools = [], lead = null } = {}) {
  return h('header', { class: 'topbar' }, skipLink(), h('div', { class: 'topbar__lead' }, lead, brand()),
    h('div', { class: 'topbar__actions' }, ...tools, langToggle({ persist: persistLang })));
}

function navLink(item, activeId) {
  return h('a', { class: 'nav-link', href: href(item.path), 'aria-current': item.id === activeId ? 'page' : null, 'data-nav': item.id, title: null },
    icon(item.icon), h('span', { class: 'nav-link__label' }, t(item.labelKey)));
}

function toolButton(action, iconName, labelKey, extraClass = '') {
  const b = h('button', { type: 'button', class: `btn btn--ghost btn--icon topbar__tool ${extraClass}`.trim(), 'data-action': action, 'aria-label': t(labelKey), title: t(labelKey) }, icon(iconName, 22));
  return b;
}

/** Coque connectée : en-tête, menu latéral repliable (≥ 960 px), barre du bas (téléphone/tablette), contenu.
 *  `onTool(action, button)` reçoit les clics des outils de l'en-tête (palette, ajout rapide, assistant, menu). */
export function renderShell({ onTool } = {}) {
  const main = h('main', { id: 'main', class: 'main', tabindex: '-1' });
  const collapseBtn = h('button', { type: 'button', class: 'nav-link sidebar__toggle', 'data-action': 'toggle-sidebar', 'aria-controls': 'sidebar' },
    icon('chevrons'), h('span', { class: 'nav-link__label' }));
  const sidebar = h('nav', { class: 'sidebar', id: 'sidebar', 'aria-label': t('a11y.main_nav') },
    h('ul', { class: 'sidebar__list' }, NAV.map((n) => h('li', {}, navLink(n)))), collapseBtn);
  const moreBtn = h('button', { type: 'button', class: 'nav-link', 'aria-haspopup': 'dialog', 'data-nav': 'more' }, icon('more'), h('span', {}, t('nav.more')));
  const bottom = h('nav', { class: 'bottombar', 'aria-label': t('a11y.main_nav') },
    h('ul', { class: 'bottombar__list' }, [
      ...NAV.filter((n) => BOTTOM_IDS.includes(n.id)).map((n) => h('li', { class: 'bottombar__item' }, navLink(n))),
      h('li', { class: 'bottombar__item' }, moreBtn),
    ]));
  moreBtn.addEventListener('click', () => {
    const { close } = openModal({
      title: t('nav.more'), sheet: true,
      body: h('ul', { class: 'modal__list' }, NAV.filter((n) => !BOTTOM_IDS.includes(n.id)).map((n) => {
        const a = navLink(n, currentId);
        a.addEventListener('click', () => close());
        return h('li', {}, a);
      }), h('li', {}, (() => { const a = h('a', { class: 'nav-link', href: href('/activity'), 'data-nav': 'activity' }, icon('clock'), h('span', {}, t('ui.activity.title'))); a.addEventListener('click', () => close()); return a; })())),
    });
  });
  const tools = [
    toolButton('open-palette', 'search', 'ui.palette.open'),
    toolButton('quick-add', 'plus', 'ui.quick_add.open'),
    toolButton('open-assistant-panel', 'chat', 'ui.panel.open', 'topbar__tool--wide'),
  ];
  tools.forEach((b) => b.addEventListener('click', () => onTool?.(b.dataset.action, b)));
  const status = h('div', { class: 'statusbar', 'data-testid': 'statusbar' });
  let currentId = 'today';
  const root = h('div', { class: 'app' }, renderTopbar({ persistLang: true, tools }), status, sidebar, main, bottom);

  function paintCollapse() {
    const collapsed = getPref('sidebar') === 'collapsed';
    collapseBtn.setAttribute('aria-expanded', String(!collapsed));
    collapseBtn.querySelector('.nav-link__label').textContent = t(collapsed ? 'ui.sidebar.expand' : 'ui.sidebar.collapse');
    collapseBtn.title = collapsed ? t('ui.sidebar.expand') : '';
    // menu replié : le nom de chaque section reste annoncé (texte masqué visuellement) et apparaît au survol
    sidebar.querySelectorAll('a.nav-link').forEach((a) => { a.title = collapsed ? a.textContent : ''; });
  }
  collapseBtn.addEventListener('click', () => setPref({ sidebar: getPref('sidebar') === 'collapsed' ? 'expanded' : 'collapsed' }));
  const off = onPrefsChange((s, keys) => { if (keys.includes('sidebar') || keys.includes('__all')) paintCollapse(); });
  paintCollapse();

  function setActive(id) {
    currentId = id;
    root.querySelectorAll('[data-nav]').forEach((el) => {
      const on = el.dataset.nav === id || (el.dataset.nav === 'more' && !BOTTOM_IDS.includes(id) && id !== 'notfound' && id !== 'styleguide');
      if (el.tagName === 'A') { if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current'); }
      else el.classList.toggle('is-active', on);
    });
  }
  return { root, main, status, setActive, dispose: off };
}

/** Fil d'Ariane : Accueil › section › page. `trail` : [{ label, path }] sans la page courante. */
export function breadcrumb(trail, current) {
  if (!trail.length) return null;
  return h('nav', { class: 'breadcrumb', 'aria-label': t('ui.breadcrumb') },
    h('ol', {}, ...trail.map((c) => h('li', {}, h('a', { href: href(c.path) }, c.label))), h('li', {}, h('span', { 'aria-current': 'page' }, current))));
}
