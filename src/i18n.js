// Internationalisation : anglais par défaut, français à la demande. Les textes viennent de i18n/*.json.
const LOCALES = { en: 'en-GB', fr: 'fr-FR' };
export const SUPPORTED = Object.keys(LOCALES);

const dicts = {};
let current = 'en';
const listeners = new Set();

function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') flatten(v, key, out);
    else out[key] = String(v);
  }
  return out;
}

async function load(lang) {
  if (dicts[lang]) return;
  // textes des étapes 03 à 12 (<lang>.json) + textes de l'interface de l'étape 13 (ui.<lang>.json, espace « ui »)
  const [res, ui] = await Promise.all([fetch(new URL(`../i18n/${lang}.json`, import.meta.url)), fetch(new URL(`../i18n/ui.${lang}.json`, import.meta.url))]);
  if (!res.ok) throw new Error(`i18n ${lang}: HTTP ${res.status}`);
  if (!ui.ok) throw new Error(`i18n ui.${lang}: HTTP ${ui.status}`);
  dicts[lang] = { ...flatten(await res.json()), ...flatten(await ui.json()) };
}

export async function initI18n(lang) {
  await load('en'); // repli permanent
  await setLang(lang, { silent: true });
}

export async function setLang(lang, { silent = false } = {}) {
  const next = SUPPORTED.includes(lang) ? lang : 'en';
  await load(next);
  current = next;
  document.documentElement.lang = next;
  if (!silent) listeners.forEach((fn) => fn(next));
}

export const getLang = () => current;
export function onLangChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function t(key, vars) {
  const s = dicts[current]?.[key] ?? dicts.en?.[key];
  if (s == null) { console.warn('[i18n] clé absente :', key); return key; }
  return vars ? s.replace(/\{(\w+)\}/g, (m, n) => (n in vars ? String(vars[n]) : m)) : s;
}

export const formatNumber = (n, opts) => new Intl.NumberFormat(LOCALES[current], opts).format(n);
export const formatDate = (d, opts = { dateStyle: 'medium' }) => new Intl.DateTimeFormat(LOCALES[current], opts).format(d instanceof Date ? d : new Date(d));
