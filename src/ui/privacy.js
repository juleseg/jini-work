// Confidentialité (étapes 13 et 13b) : floutage de l'écran (à la demande, ou quand l'onglet perd le focus), masquage après
// inactivité et, en option distincte, déconnexion réelle après un délai plus long (D71).
// Le masquage est un rideau local : il cache l'écran sans déconnecter et un clic le lève. Ce n'est PAS une protection de
// sécurité (texte d'aide des réglages). La déconnexion réelle ferme la session Supabase ; elle est précédée d'un
// avertissement visible (60 s au moins, même après une mise en veille) et garde la saisie en cours en brouillon ; elle ne
// ferme que la session de ce navigateur. L'activité est partagée entre les onglets (localStorage) : un onglet oublié ne
// déconnecte pas pendant qu'on travaille dans un autre. La déconnexion de tous les appareils passe par Supabase (signOut
// global), seulement sur demande.
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { get as getPref, onPrefsChange } from './store.js';
import { saveOpenDrafts } from './drafts.js';
import { showToast } from '../components/toast.js';

export const WARN_MS = 60_000;      // avertissement affiché une minute avant la déconnexion
const TICK_MS = 5_000;
let curtain = null; let idleTimer = null; let lastActive = Date.now();
let warning = null; let warnTimer = null; let warnShownAt = 0;

// Activité partagée entre les onglets du même navigateur (heure seulement, aucune donnée).
const SHARED_KEY = 'jw.idle.last';
let lastShared = 0;
function shareActivity(now) {
  if (now - lastShared < 2_000) return;
  lastShared = now;
  try { localStorage.setItem(SHARED_KEY, String(now)); } catch { /* ignoré */ }
}
function sharedActive() { try { return Number(localStorage.getItem(SHARED_KEY)) || 0; } catch { return 0; } }
/** Dernière activité connue, tous onglets confondus. Un onglet masqué ne compte que sa propre action explicite. */
export function lastActivity() { return Math.max(lastActive, sharedActive()); }

const locked = () => document.documentElement.classList.contains('is-locked');

export function blurNow(on = !document.documentElement.classList.contains('is-blurred')) {
  document.documentElement.classList.toggle('is-blurred', on);
  if (on) showCurtain('blur'); else hideCurtain();
}

const BEHIND = ['.app', '.panel', '.toasts'];
function setInert(on) { BEHIND.forEach((s) => document.querySelectorAll(s).forEach((el) => { if (on) el.setAttribute('inert', ''); else el.removeAttribute('inert'); })); }
function showCurtain(kind, { onSignOut } = {}) {
  hideCurtain();
  // Les fenêtres ouvertes passent au-dessus de tout (couche supérieure) : on les ferme, après avoir gardé leur saisie en
  // brouillon (D71 : rien de ce qui est en cours n'est perdu ; il est proposé à la réouverture de la fenêtre).
  const open = [...document.querySelectorAll('dialog[open]')].filter((d) => d !== warning);
  const kept = open.length ? saveOpenDrafts() : 0;
  open.forEach((d) => d.close());
  setInert(true);
  const unlock = h('button', { type: 'button', class: 'btn btn--primary', 'data-action': 'unlock' }, t(kind === 'lock' ? 'ui.privacy.unlock' : 'ui.privacy.show'));
  unlock.addEventListener('click', () => {
    document.documentElement.classList.remove('is-blurred', 'is-locked'); hideCurtain(); resetIdle(true);
    if (kept) showToast(t('ui.privacy.drafts_kept', { count: kept }), { kind: 'info', timeout: 10000 });
  });
  const out = kind === 'lock' && onSignOut ? h('button', { type: 'button', class: 'btn btn--secondary', 'data-action': 'lock-sign-out' }, t('auth.sign_out')) : null;
  out?.addEventListener('click', () => { hideCurtain(); onSignOut(); });
  curtain = h('div', { class: `curtain curtain--${kind}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': t(kind === 'lock' ? 'ui.privacy.locked' : 'ui.privacy.blurred'), 'data-testid': `curtain-${kind}` },
    h('div', { class: 'curtain__box' }, h('p', { class: 'curtain__title' }, t(kind === 'lock' ? 'ui.privacy.locked' : 'ui.privacy.blurred')),
      h('p', { class: 'muted' }, t(kind === 'lock' ? 'ui.privacy.locked_text' : 'ui.privacy.blurred_text')), h('div', { class: 'row' }, unlock, out)));
  document.body.append(curtain);
  unlock.focus();
  warning?.querySelector('button')?.focus(); // l'avertissement de déconnexion (fenêtre en couche supérieure) reste prioritaire
}
function hideCurtain() { curtain?.remove(); curtain = null; setInert(false); }

export function lockNow({ onSignOut } = {}) {
  document.documentElement.classList.add('is-blurred', 'is-locked');
  showCurtain('lock', { onSignOut });
}

/** Activité : remet le compteur à zéro. Pendant le masquage, seule une action explicite (déverrouiller, « Rester
 *  connectée ») compte : bouger la souris devant un écran masqué ne prolonge pas la session. */
function resetIdle(explicit = false) {
  if (locked() && !explicit) return;
  lastActive = Date.now();
  shareActivity(lastActive);
  hideWarning();
}

function hideWarning() { clearInterval(warnTimer); warnTimer = null; warnShownAt = 0; if (warning?.open) warning.close(); warning?.remove(); warning = null; }
function showWarning(deadline, onStay) {
  const secs = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  if (warning) { warning.querySelector('[data-testid="idle-seconds"]').textContent = t('ui.privacy.idle_warning_text', { seconds: secs() }); return; }
  const text = h('p', { id: 'idle-warning-text', 'data-testid': 'idle-seconds' }, t('ui.privacy.idle_warning_text', { seconds: secs() }));
  const stay = h('button', { type: 'button', class: 'btn btn--primary', 'data-action': 'stay-signed-in' }, t('ui.privacy.stay_signed_in'));
  stay.addEventListener('click', () => {
    document.documentElement.classList.remove('is-blurred', 'is-locked'); hideCurtain(); resetIdle(true);
  });
  // Fenêtre modale : elle passe en couche supérieure, au-dessus d'une fenêtre ouverte (qui rend tout le reste inerte)
  // comme du rideau de masquage. Échap = activité (« Rester connectée »).
  warning = h('dialog', { class: 'idlewarn', role: 'alertdialog', 'aria-labelledby': 'idle-warning-title', 'aria-describedby': 'idle-warning-text', 'data-testid': 'idle-warning' },
    h('p', { class: 'idlewarn__title', id: 'idle-warning-title' }, t('ui.privacy.idle_warning_title')), text,
    h('p', { class: 'muted' }, t('ui.privacy.idle_warning_drafts')), h('div', { class: 'row' }, stay));
  warning.addEventListener('cancel', (e) => { e.preventDefault(); stay.click(); });
  document.body.append(warning);
  warnShownAt = Date.now();
  warning.showModal();
  stay.focus();
  warnTimer = setInterval(() => { text.textContent = t('ui.privacy.idle_warning_text', { seconds: secs() }); }, 1000);
}

/** Démarre l'écoute (une fois) : flou à la sortie de l'onglet, masquage après N minutes, déconnexion réelle après M > N
 *  minutes (si activée), avec avertissement une minute avant. */
export function initPrivacy({ onSignOut, onIdleSignOut, signedIn }) {
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => document.addEventListener(ev, (e) => {
    if (warning?.contains(e.target)) return; // le bouton « Rester connectée » décide lui-même
    resetIdle();
  }, { passive: true, capture: true }));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && getPref('privacy').blurOnLeave && signedIn() && !curtain) blurNow(true);
  });
  window.addEventListener('blur', () => { if (getPref('privacy').blurOnLeave && signedIn() && !curtain) blurNow(true); });
  let signingOut = false;
  const tick = () => {
    if (!signedIn()) { hideWarning(); return; }
    const { lockMinutes, signOutMinutes } = getPref('privacy');
    const now = Date.now();
    const last = lastActivity();
    const idle = now - last;
    if (lockMinutes > 0 && !locked() && idle > lockMinutes * 60_000) lockNow({ onSignOut });
    if (signOutMinutes > 0 && onIdleSignOut && !signingOut) {
      const limit = signOutMinutes * 60_000;
      if (idle < limit - WARN_MS) { hideWarning(); return; } // activité ailleurs (autre onglet) : plus d'avertissement
      // L'avertissement reste affiché WARN_MS au moins avant la déconnexion, même si l'onglet se réveille trop tard.
      const deadline = Math.max(last + limit, (warnShownAt || now) + WARN_MS);
      if (warnShownAt && now >= deadline) {
        signingOut = true; hideWarning(); saveOpenDrafts();
        document.documentElement.classList.remove('is-blurred', 'is-locked'); hideCurtain();
        Promise.resolve(onIdleSignOut()).finally(() => { signingOut = false; lastActive = Date.now(); });
      } else showWarning(deadline, () => resetIdle(true));
    } else if (!signOutMinutes) hideWarning();
  };
  clearInterval(idleTimer); idleTimer = setInterval(tick, TICK_MS);
  // Activité dans un autre onglet : l'avertissement de celui-ci disparaît aussitôt.
  window.addEventListener('storage', (e) => { if (e.key === SHARED_KEY && warning && Date.now() - lastActivity() < 10_000) hideWarning(); });
  onPrefsChange((s, keys) => { if (!keys.includes('__sync')) resetIdle(); });
  return { tick, setLastActive: (ms) => { lastActive = ms; } };
}
