// Routeur par hash (#/offers) : compatible GitHub Pages, sans configuration serveur.
const routes = new Map();
let notFound;

export function defineRoutes(list, fallback) {
  routes.clear();
  list.forEach((r) => routes.set(r.path, r));
  notFound = fallback;
}

export function currentPath() {
  const hash = window.location.hash;
  if (!hash.startsWith('#/')) return '/'; // inclut les retours d'authentification (#access_token=…)
  return hash.slice(1).split('?')[0].replace(/\/+$/, '') || '/';
}
/** Paramètres de la partie « ?… » du hash (ex. #/offers/detail?id=…). */
export function currentQuery() {
  const hash = window.location.hash;
  const i = hash.indexOf('?');
  return new URLSearchParams(i < 0 ? '' : hash.slice(i + 1));
}
export const resolveRoute = () => routes.get(currentPath()) ?? notFound;
export const href = (path) => `#${path}`;
export const navigate = (path) => { window.location.hash = `#${path}`; };
export function onRouteChange(fn) {
  window.addEventListener('hashchange', fn);
  return () => window.removeEventListener('hashchange', fn);
}
