// Préférences locales (langue, thème, filtres des offres) : mémorisées dans le navigateur, jamais de secret.
// Depuis l'étape 13, le thème est aussi une préférence d'interface synchronisée (src/ui/store.js).
import { set as setUi } from './ui/store.js';
const KEYS = { lang: 'jw.lang', theme: 'jw.theme', offerFilters: 'jw.offers.filters' };
export const THEMES = ['light', 'dark', 'system'];

export function getStored(name) {
  try { return localStorage.getItem(KEYS[name]); } catch { return null; }
}
export function setStored(name, value) {
  try { localStorage.setItem(KEYS[name], value); } catch { /* stockage indisponible : on ignore */ }
}

export const getTheme = () => (THEMES.includes(getStored('theme')) ? getStored('theme') : 'light');

let mql;
function resolve(theme) {
  if (theme !== 'system') return theme;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
export function applyTheme(theme) {
  document.documentElement.dataset.theme = resolve(theme);
  if (!mql) {
    mql = window.matchMedia('(prefers-color-scheme: dark)');
    mql.addEventListener('change', () => { if (getTheme() === 'system') applyTheme('system'); });
  }
}
export function saveTheme(theme) {
  const next = THEMES.includes(theme) ? theme : 'light';
  setStored('theme', next);
  applyTheme(next);
  setUi({ theme: next });
}
