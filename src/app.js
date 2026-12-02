// Point d'entrée : langue, thème, session, routeur, rendu.
import { h } from './dom.js';
import { initI18n, onLangChange, t } from './i18n.js';
import { getStored, applyTheme, getTheme } from './prefs.js';
import * as auth from './auth.js';
import { isConfigured, describeError } from './supabase.js';
import { loadSettings } from './data.js';
import { defineRoutes, resolveRoute, onRouteChange } from './router.js';
import { renderShell, renderTopbar, breadcrumb, NAV } from './components/shell.js';
import { applyDom, pull as pullPrefs, onPrefsChange, get as getPref } from './ui/store.js';
import { initShortcuts, setCommandHooks } from './ui/commands.js';
import { openPalette, invalidatePaletteIndex } from './ui/palette.js';
import { openQuickAdd, openShortcutHelp } from './ui/overlays.js';
import { undoLast, redoLast, resetHistory } from './ui/history.js';
import { initDrafts, clearAllDrafts, saveOpenDrafts } from './ui/drafts.js';
import { initPrivacy, blurNow, lockNow } from './ui/privacy.js';
import { initResilience, attachStatus, registerWorker, purgeOfflineCopy } from './ui/resilience.js';
import { togglePanel, closePanel, onRoute as panelOnRoute } from './ui/panel.js';
import { showToast } from './components/toast.js';
import { renderActivity } from './pages/activity.js';
import { currentQuery, currentPath } from './router.js';
import { ensureToastRegion } from './components/toast.js';
import { loadingState, errorState } from './components/states.js';
import { pageFrame } from './pages/frame.js';
import { sectionPage } from './pages/section.js';
import { renderLogin } from './pages/login.js';
import { renderSettings } from './pages/settings.js';
import { renderStyleguide } from './pages/styleguide.js';
import { renderOffers } from './pages/offers.js';
import { renderOfferDetail } from './pages/offer-detail.js';
import { renderOfferDuplicates } from './pages/offer-duplicates.js';
import { renderOfferAdd } from './pages/offer-add.js';
import { renderToday } from './pages/today.js';
import { renderPipeline } from './pages/pipeline.js';
import { renderApplicationDetail } from './pages/application-detail.js';
import { renderGoals } from './pages/goals.js';
import { renderContacts } from './pages/contacts.js';
import { renderContactDetail } from './pages/contact-detail.js';
import { renderMaster } from './pages/master.js';
import { renderMasterDetail } from './pages/master-detail.js';
import { renderDashboard } from './pages/dashboard.js';
import { renderAssistant } from './pages/assistant.js';
import { emptyState } from './components/states.js';

const root = document.getElementById('root');
const section = sectionPage();
const NOT_FOUND = { id: 'notfound', path: '*', titleKey: 'nav.not_found', render: (body) => body.append(emptyState({ title: t('nav.not_found'), text: null, action: h('a', { class: 'btn btn--secondary', href: '#/' }, t('state.go_home')) })) };
// « nav » : entrée du menu à mettre en évidence (les sous-pages restent sous leur section). « wide » : pleine largeur (kanban).
defineRoutes([
  { id: 'today', path: '/', titleKey: 'today.page_title', render: renderToday },
  { id: 'offers', path: '/offers', titleKey: 'nav.offers', render: renderOffers },
  { id: 'offer-detail', nav: 'offers', path: '/offers/detail', titleKey: 'offers.detail.title', render: renderOfferDetail },
  { id: 'offer-duplicates', nav: 'offers', path: '/offers/duplicates', titleKey: 'offers.dup.title', render: renderOfferDuplicates },
  { id: 'offer-add', nav: 'offers', path: '/offers/add', titleKey: 'offers.add.title', render: renderOfferAdd },
  { id: 'applications', path: '/applications', titleKey: 'nav.applications', render: renderPipeline, wide: true },
  { id: 'application-detail', nav: 'applications', path: '/applications/detail', titleKey: 'app.detail_title', render: renderApplicationDetail },
  { id: 'goals', path: '/goals', titleKey: 'goals.title', render: renderGoals },
  { id: 'contacts', path: '/contacts', titleKey: 'nav.contacts', render: renderContacts, wide: true },
  { id: 'contact-detail', nav: 'contacts', path: '/contacts/detail', titleKey: 'contacts.detail_title', render: renderContactDetail },
  { id: 'master', path: '/master', titleKey: 'nav.master_french', render: renderMaster },
  { id: 'master-detail', nav: 'master', path: '/master/detail', titleKey: 'master.detail_title', render: renderMasterDetail },
  { id: 'dashboard', path: '/dashboard', titleKey: 'nav.dashboard', render: renderDashboard },
  { id: 'assistant', path: '/assistant', titleKey: 'nav.assistant', render: renderAssistant },
  { id: 'settings', path: '/settings', titleKey: 'nav.settings', render: renderSettings },
  { id: 'styleguide', path: '/styleguide', titleKey: 'dev.title', render: renderStyleguide },
  { id: 'activity', path: '/activity', titleKey: 'ui.activity.title', render: renderActivity },
], NOT_FOUND);

let shell = null;
let seq = 0;

async function showRoute({ focus }) {
  if (!shell) return;
  const route = resolveRoute();
  const mine = ++seq;
  const frame = pageFrame(t(route.titleKey), crumbsFor(route));
  shell.main.classList.toggle('main--wide', !!route.wide);
  shell.main.replaceChildren(frame.root);
  shell.setActive(route.nav ?? route.id);
  document.title = `${t(route.titleKey)} · ${t('app.name')}`;
  if (focus) frame.heading.focus({ preventScroll: true });
  panelOnRoute();
  await route.render(frame.body, { isCurrent: () => mine === seq });
  if (mine === seq) openRequestedForm();
}

// Fil d'Ariane (étape 13) : Accueil › section › page. Aucun sur l'accueil et la page introuvable.
function crumbsFor(route) {
  if (route.id === 'today' || route.id === 'notfound') return null;
  const trail = [{ label: t('nav.home'), path: '/' }];
  const parent = route.nav && route.nav !== route.id ? NAV.find((n) => n.id === route.nav) : null;
  if (parent) trail.push({ label: t(parent.labelKey), path: parent.path });
  return breadcrumb(trail, t(route.titleKey));
}

// Ajout rapide (étape 13) : « ?new=<action> » ouvre le formulaire existant de la page, puis l'adresse est nettoyée.
const QUICK_ACTIONS = ['add-contact', 'add-program', 'add-french-test'];
function openRequestedForm() {
  const want = currentQuery().get('new');
  if (!QUICK_ACTIONS.includes(want)) return;
  const clean = () => { const q = currentQuery(); q.delete('new'); const rest = q.toString(); history.replaceState(null, '', `#${currentPath()}${rest ? `?${rest}` : ''}`); };
  const tryClick = () => { const b = shell?.main.querySelector(`[data-action="${want}"]`); if (b && !b.disabled) { b.click(); clean(); return true; } return false; };
  if (tryClick()) return;
  const mo = new MutationObserver(() => { if (tryClick()) mo.disconnect(); });
  mo.observe(shell.main, { childList: true, subtree: true });
  setTimeout(() => { mo.disconnect(); }, 5000);
}

function onTool(action) {
  if (action === 'open-palette') openPalette();
  else if (action === 'quick-add') openQuickAdd();
  else if (action === 'open-assistant-panel') togglePanel();
}

// Nettoyage local à chaque fin de session (bouton, verrou, session expirée, autre onglet, déconnexion globale).
// Étape 13b (D71) : après une déconnexion pour inactivité, les brouillons sont GARDÉS (rien de ce qui était en cours n'est
// perdu) ; ils sont proposés à la réouverture des formulaires. La copie hors ligne et le journal sont effacés comme avant.
let keepDrafts = false;
function cleanLocal() { if (!keepDrafts) clearAllDrafts(); keepDrafts = false; purgeOfflineCopy(); closePanel(); resetHistory(); invalidatePaletteIndex(); }
async function signOutClean() { cleanLocal(); await auth.signOut(); }
async function signOutIdle() { keepDrafts = true; await auth.signOut({ reason: 'idle' }); }

function render(state = auth.getState()) {
  document.title = t('app.name');
  if (!isConfigured()) {
    root.replaceChildren(h('div', { class: 'auth-wrap' }, renderTopbar(), h('main', { id: 'main', class: 'auth-main', tabindex: '-1' }, h('div', { class: 'auth-card' }, errorState({ info: { messageKey: 'error.config' } })))));
    return;
  }
  if (state.status === 'signed_in') {
    shell?.dispose?.();
    shell = renderShell({ onTool });
    root.replaceChildren(shell.root);
    attachStatus(shell.status);
    showRoute({ focus: false });
    return;
  }
  shell = null;
  if (state.status === 'loading') { root.replaceChildren(h('div', { class: 'auth-wrap' }, renderTopbar(), h('main', { id: 'main', class: 'auth-main', tabindex: '-1' }, h('div', { class: 'auth-card' }, loadingState())))); return; }
  if (state.status === 'error') {
    root.replaceChildren(h('div', { class: 'auth-wrap' }, renderTopbar(), h('main', { id: 'main', class: 'auth-main', tabindex: '-1' }, h('div', { class: 'auth-card' },
      errorState({ info: describeError(state.error), onRetry: () => auth.init() })))));
    return;
  }
  renderLogin(root, { notice: state.notice });
}

async function main() {
  applyTheme(getTheme());
  applyDom();
  await initI18n(getStored('lang') === 'fr' ? 'fr' : 'en');
  ensureToastRegion();
  auth.subscribe((state) => {
    const was = shell;
    // Déconnexion pour inactivité (cet onglet ou un autre) : la saisie de CET onglet est gardée avant que la page ne
    // disparaisse, et les brouillons ne sont pas effacés (D71, D81).
    if (was && state.status === 'signed_out' && auth.idleSignOutRecent()) { saveOpenDrafts(); keepDrafts = true; }
    render(state);
    // première connexion sans choix local : reprendre la langue enregistrée dans settings
    if (was && state.status !== 'signed_in' && state.status !== 'loading') cleanLocal();
    if (state.status === 'signed_in' && !was) pullPrefs().then(() => applyTheme(getPref('theme'))).catch(() => {});
    if (state.status === 'signed_in' && !was && !getStored('lang')) {
      loadSettings().then(async (s) => { if (s.ui_language === 'fr') { const { setLang } = await import('./i18n.js'); await setLang('fr'); } }).catch(() => {});
    }
  });
  onLangChange(() => render());
  onRouteChange(() => showRoute({ focus: true }));
  // Étape 13 : préférences synchronisées, raccourcis, brouillons, confidentialité, robustesse, appli installable.
  onPrefsChange((s, keys) => { if (keys.includes('theme')) applyTheme(s.theme); });
  const signedIn = () => auth.getState().status === 'signed_in';
  setCommandHooks({
    palette: () => { if (signedIn()) openPalette(); }, quickAdd: () => { if (signedIn()) openQuickAdd(); }, help: () => openShortcutHelp(),
    panel: () => { if (signedIn()) togglePanel(); },
    undo: async () => { try { if (!(await undoLast())) showToast(t('ui.history.nothing_undo'), { kind: 'info' }); } catch { showToast(t('ui.history.failed'), { kind: 'error' }); } },
    redo: async () => { try { if (!(await redoLast())) showToast(t('ui.history.nothing_redo'), { kind: 'info' }); } catch { showToast(t('ui.history.failed'), { kind: 'error' }); } },
    blur: () => blurNow(), lock: () => { if (signedIn()) lockNow({ onSignOut: signOutClean }); },
    copyLink: async () => { try { await navigator.clipboard.writeText(location.href); showToast(t('ui.cmd.link_copied'), { kind: 'info' }); } catch { showToast(location.href, { kind: 'info', timeout: 15000 }); } },
  });
  initShortcuts({ enabled: () => signedIn() && !document.documentElement.classList.contains('is-locked') });
  initDrafts();
  initPrivacy({ onSignOut: signOutClean, onIdleSignOut: signOutIdle, signedIn });
  initResilience();
  window.addEventListener('jw:data-changed', () => invalidatePaletteIndex());
  registerWorker();
  if (!isConfigured()) { render(); return; }
  render();
  await auth.init();
}

main().catch((err) => {
  console.error(err);
  root.replaceChildren(h('main', { class: 'auth-main' }, h('p', {}, t('error.generic'))));
});
