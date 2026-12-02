/* Service worker de Jini Work (étape 13).
   - Coque de l'appli (HTML, JS, CSS, textes, icônes du même site) : mise en cache pour démarrer hors ligne.
   - Bibliothèque supabase-js (CDN public, aucun contenu personnel) : mise en cache, sauf sur le serveur de test local.
   - Données personnelles (lectures /rest/v1 de Supabase) : JAMAIS mises en cache par défaut. Seulement si la
     propriétaire active « Mode hors ligne (lecture seule) » ; la copie est effacée dès qu'elle le désactive ou se déconnecte.
   - Les écritures (POST, PATCH, fonctions) ne passent jamais par le cache. */
const CACHE_VERSION = '0.14.0';
const SHELL = `jw-shell-${CACHE_VERSION}`;
const DATA = 'jw-data';
let offlineData = null; // null = à relire dans le cache « jw-config » (le service worker peut être arrêté et relancé)
async function offlineOn() {
  if (offlineData !== null) return offlineData;
  try { const r = await (await caches.open('jw-config')).match('offline-flag'); offlineData = r ? !!(await r.json()).offline : false; } catch { offlineData = false; }
  return offlineData;
}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['./', './index.html', './manifest.webmanifest', './offline.html', './icons/icon-192.png'])).catch(() => {}));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('jw-shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('message', (e) => {
  const m = e.data || {};
  if (m.type === 'skip-waiting') self.skipWaiting();
  if (m.type === 'config') offlineData = !!m.offline;
  if (m.type === 'purge-data') { offlineData = false; e.waitUntil?.(caches.delete(DATA)); caches.delete(DATA); }
});

const local = ['127.0.0.1', 'localhost'].includes(self.location.hostname);
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    // navigation et fichiers de l'appli : réseau d'abord (mises à jour immédiates), cache si hors ligne
    e.respondWith(fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); } return res; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || (req.mode === 'navigate' ? caches.match('./index.html').then((s) => s || caches.match('./offline.html')) : Response.error()))));
    return;
  }
  if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('@supabase') && !local) {
    e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); } return res; })));
    return;
  }
  if (url.hostname.endsWith('.supabase.co') && url.pathname.startsWith('/rest/v1/')) {
    // mode hors ligne seulement (réglage relu au besoin) ; sinon la requête passe telle quelle et rien n'est gardé
    e.respondWith(offlineOn().then((on) => (!on ? fetch(req) : fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(DATA).then((c) => c.put(req, copy)); } return res; })
      .catch(() => caches.match(req).then((r) => r || Response.error())))));
  }
  // tout le reste (authentification, fonctions, autres sites) : réseau direct, rien n'est gardé
});
