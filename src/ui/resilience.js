// Robustesse (étape 13) : bandeau hors ligne, erreurs inattendues signalées sans écran blanc, installation de l'appli
// (service worker) avec avis de mise à jour, et mode hors ligne en lecture seule (facultatif, désactivé par défaut).
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { showToast } from '../components/toast.js';
import { get as getPref, onPrefsChange } from './store.js';
import { APP_VERSION } from '../version.js';

let banner = null; let host = null;
const errors = [];
export const recentErrors = () => errors.slice();

function paintBanner() {
  if (!host) return;
  const off = navigator.onLine === false;
  if (!off) { banner?.remove(); banner = null; document.documentElement.classList.remove('is-offline'); return; }
  document.documentElement.classList.add('is-offline');
  if (banner?.isConnected) return;
  banner = h('div', { class: 'offline', role: 'status', 'data-testid': 'offline' },
    h('strong', {}, t('ui.offline.title')), ' ',
    h('span', {}, t(getPref('offline') ? 'ui.offline.readonly' : 'ui.offline.text')));
  host.append(banner);
}

/** `statusHost` : zone de la coque sous l'en-tête. Rappelé à chaque nouvelle coque (changement de langue…). */
export function attachStatus(statusHost) { host = statusHost; banner = null; paintBanner(); }

let started = false;
let deferred = null; // événement beforeinstallprompt (Chrome, Edge, Android)
export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const canInstall = () => !!deferred && !isInstalled();
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export async function promptInstall() {
  const d = deferred; if (!d) return false;
  deferred = null; d.prompt();
  const { outcome } = await d.userChoice; window.dispatchEvent(new Event('jw:install'));
  return outcome === 'accepted';
}
export function initResilience() {
  if (started) return; started = true;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; window.dispatchEvent(new Event('jw:install')); });
  window.addEventListener('appinstalled', () => { deferred = null; window.dispatchEvent(new Event('jw:install')); });
  window.addEventListener('online', () => { paintBanner(); showToast(t('ui.offline.back'), { kind: 'info' }); });
  window.addEventListener('offline', paintBanner);
  // erreurs non prévues : un message court, une seule fois par minute, détails gardés pour « À propos »
  let lastShown = 0;
  const onError = (msg) => {
    errors.unshift({ at: new Date().toISOString(), msg: String(msg).slice(0, 300) }); errors.length = Math.min(errors.length, 20);
    if (Date.now() - lastShown > 60_000) { lastShown = Date.now(); showToast(t('ui.errors.unexpected'), { kind: 'error' }); }
  };
  window.addEventListener('error', (e) => { if (e.message && !/ResizeObserver/.test(e.message)) onError(e.message); });
  window.addEventListener('unhandledrejection', (e) => { const r = e.reason; if (r && (r.name === 'AbortError')) return; onError(r?.message ?? r); });
  onPrefsChange((s, keys) => { if (keys.includes('offline')) { tellWorker(); paintBanner(); } });
}

// ---------- service worker ----------
let reg = null;
function tellWorker() {
  const on = !!getPref('offline');
  // le réglage est aussi écrit dans le cache : un service worker arrêté puis relancé le relit (il ne garde rien en mémoire)
  try { caches?.open('jw-config').then((c) => c.put('offline-flag', new Response(JSON.stringify({ offline: on })))).catch(() => {}); } catch { /* ignoré */ }
  navigator.serviceWorker?.controller?.postMessage({ type: 'config', offline: on });
  if (!on) purgeOfflineCopy();
}
export function purgeOfflineCopy() {
  navigator.serviceWorker?.controller?.postMessage({ type: 'purge-data' });
  // aussi depuis la page : sans service worker actif (premier chargement, rechargement forcé), la copie serait gardée
  try { caches?.delete('jw-data'); caches?.open('jw-config').then((c) => c.put('offline-flag', new Response('{"offline":false}'))).catch(() => {}); } catch { /* ignoré */ }
}

export async function registerWorker() {
  if (!('serviceWorker' in navigator) || location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return null;
  if (window.__NO_SW) return null;
  try {
    reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    const announce = (w) => {
      if (!w) return;
      w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(w); });
    };
    if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => announce(reg.installing));
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (window.__reloadOnUpdate) location.reload(); });
    navigator.serviceWorker.ready.then(() => tellWorker());
    return reg;
  } catch (err) { console.warn('[sw]', err); return null; }
}
function offerUpdate(worker) {
  showToast(t('ui.update.available'), { kind: 'info', timeout: 0, action: { label: t('ui.update.reload'), onClick: () => { window.__reloadOnUpdate = true; worker.postMessage({ type: 'skip-waiting' }); } } });
}
export async function checkForUpdate() { try { await reg?.update(); return true; } catch { return false; } }
export const appVersion = () => APP_VERSION;
