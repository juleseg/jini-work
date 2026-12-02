// Préférences d'interface (étape 13) : un seul objet, mémorisé dans le navigateur (repli immédiat, hors ligne compris)
// et synchronisé dans settings.ui_prefs (migration 0022) : lecture par la table, écriture par set_ui_prefs.
// Rien d'autre qu'un affichage ici : aucune règle métier, aucun calcul de score, de date ou de statistique.
import { getClient } from '../supabase.js';

const KEY = 'jw.ui';
export const ACCENTS = ['navy', 'teal', 'plum', 'forest', 'graphite', 'rust'];
export const DENSITIES = ['comfortable', 'compact', 'very_compact'];
export const TEXT_SCALES = [100, 112, 125, 137, 150];
export const MOTIONS = ['system', 'reduce'];
export const LOCK_MINUTES = [0, 5, 15, 30, 60];
export const SIGN_OUT_MINUTES = [0, 60, 120, 240, 480]; // étape 13b (D71) : déconnexion réelle, désactivée par défaut

export const DEFAULTS = Object.freeze({
  v: 1,
  theme: 'light', accent: 'navy', density: 'comfortable', textScale: 100, motion: 'system', sidebar: 'expanded',
  shortcuts: {},                  // { actionId: 'g o' } : remplace le raccourci par défaut
  home: null,                     // { order: [...], hidden: [...] } ; null = accueil d'origine
  offersList: null,               // { sort: [[clé, sens]], group, columns, pageSize, mode }
  offersViews: [],                // vues enregistrées : [{ name, filters, list }]
  tags: {},                       // ancien rangement de l'étape 13 ; repris en base par tags/api.js (D64, 0023) puis vidé
  pipelineMode: 'kanban',         // kanban | list | calendar
  dashboardWeeks: 12,
  profiles: [],                   // profils d'affichage : [{ name, appearance: {...} }]
  privacy: { blurOnLeave: false, lockMinutes: 0, signOutMinutes: 0 },
  drafts: true,                   // brouillons des formulaires (dans ce navigateur uniquement)
  offline: false,                 // mode hors ligne en lecture seule (copie locale des lectures)
  verifyHideStale: true,          // étape 11c : liste des offres, « cacher les non vérifiées depuis plus de 14 jours » par défaut
});
export const APPEARANCE_KEYS = ['theme', 'accent', 'density', 'textScale', 'motion', 'sidebar'];

const listeners = new Set();
let state = null;
let meta = { at: 0, dirty: false };
let rev = 0;           // révision locale : un envoi ne marque « à jour » que s'il porte la dernière version
let chain = Promise.resolve(); // envois en série, jamais deux en même temps
let timer = null;
let sync = 'local'; // local | synced | pending | error

const clone = (x) => JSON.parse(JSON.stringify(x));
function sanitize(p) {
  const s = { ...clone(DEFAULTS), ...(p && typeof p === 'object' && !Array.isArray(p) ? p : {}) };
  if (!['light', 'dark', 'system'].includes(s.theme)) s.theme = 'light';
  if (!ACCENTS.includes(s.accent)) s.accent = 'navy';
  if (!DENSITIES.includes(s.density)) s.density = 'comfortable';
  if (!TEXT_SCALES.includes(Number(s.textScale))) s.textScale = 100;
  if (!MOTIONS.includes(s.motion)) s.motion = 'system';
  if (!['expanded', 'collapsed'].includes(s.sidebar)) s.sidebar = 'expanded';
  for (const k of ['shortcuts', 'tags']) if (!s[k] || typeof s[k] !== 'object' || Array.isArray(s[k])) s[k] = {};
  for (const k of ['offersViews', 'profiles']) if (!Array.isArray(s[k])) s[k] = [];
  if (!s.privacy || typeof s.privacy !== 'object') s.privacy = clone(DEFAULTS.privacy);
  s.privacy = { blurOnLeave: s.privacy.blurOnLeave, lockMinutes: s.privacy.lockMinutes, signOutMinutes: s.privacy.signOutMinutes };
  s.privacy.lockMinutes = LOCK_MINUTES.includes(Number(s.privacy.lockMinutes)) ? Number(s.privacy.lockMinutes) : 0;
  s.privacy.signOutMinutes = SIGN_OUT_MINUTES.includes(Number(s.privacy.signOutMinutes)) ? Number(s.privacy.signOutMinutes) : 0;
  // la déconnexion réelle vient toujours APRÈS le masquage (délai plus long)
  if (s.privacy.signOutMinutes && s.privacy.signOutMinutes <= s.privacy.lockMinutes) s.privacy.signOutMinutes = SIGN_OUT_MINUTES.find((m) => m > s.privacy.lockMinutes);
  s.privacy.blurOnLeave = !!s.privacy.blurOnLeave;
  if (!['kanban', 'list', 'calendar'].includes(s.pipelineMode)) s.pipelineMode = 'kanban';
  if (![4, 8, 12].includes(Number(s.dashboardWeeks))) s.dashboardWeeks = 12;
  s.drafts = s.drafts !== false; s.offline = !!s.offline; s.verifyHideStale = s.verifyHideStale !== false;
  // formes imbriquées (préférences synchronisées ou restaurées : jamais de confiance dans ce qu'on relit)
  const str = (x, n) => typeof x === 'string' && x.trim() ? x.slice(0, n) : null;
  s.tags = Object.fromEntries(Object.entries(s.tags).filter(([k, v]) => /^(offer|app):[\w-]{1,64}$/.test(k) && Array.isArray(v))
    .map(([k, v]) => [k, v.map((x) => str(x, 24)).filter(Boolean).slice(0, 8)]).filter(([, v]) => v.length));
  s.shortcuts = Object.fromEntries(Object.entries(s.shortcuts).filter(([k, v]) => /^[\w.]{1,40}$/.test(k) && typeof v === 'string' && v.length <= 40));
  s.profiles = s.profiles.filter((p) => p && str(p.name, 30) && p.appearance && typeof p.appearance === 'object' && !Array.isArray(p.appearance))
    .map((p) => ({ name: str(p.name, 30), appearance: Object.fromEntries(Object.entries(p.appearance).filter(([k]) => APPEARANCE_KEYS.includes(k))) })).slice(0, 8);
  s.offersViews = s.offersViews.filter((v) => v && str(v.name, 40) && v.filters && typeof v.filters === 'object' && !Array.isArray(v.filters)).map((v) => ({ name: str(v.name, 40), filters: v.filters })).slice(0, 12);
  if (s.home !== null && !(s.home && Array.isArray(s.home.order) && Array.isArray(s.home.hidden))) s.home = null;
  if (s.home) s.home = { order: s.home.order.filter((x) => typeof x === 'string').slice(0, 12), hidden: s.home.hidden.filter((x) => typeof x === 'string').slice(0, 12) };
  if (s.offersList !== null && (typeof s.offersList !== 'object' || Array.isArray(s.offersList))) s.offersList = null;
  return s;
}

function readLocal() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && raw.prefs) { meta = { at: Number(raw.at) || 0, dirty: !!raw.dirty }; return sanitize(raw.prefs); }
  } catch { /* stockage illisible : valeurs par défaut */ }
  const legacy = (() => { try { return localStorage.getItem('jw.theme'); } catch { return null; } })();
  return sanitize(legacy ? { theme: legacy } : {});
}
function writeLocal() {
  try { localStorage.setItem(KEY, JSON.stringify({ prefs: state, at: meta.at, dirty: meta.dirty })); } catch { /* ignoré */ }
  try { localStorage.setItem('jw.theme', state.theme); } catch { /* ignoré */ }
}

export function prefs() { if (!state) state = readLocal(); return state; }
export const get = (key) => prefs()[key];
export const syncStatus = () => sync;
export function onPrefsChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const notify = (keys) => listeners.forEach((fn) => { try { fn(state, keys); } catch (e) { console.error(e); } });

/** Applique l'apparence au document (thème appliqué par prefs.js). */
export function applyDom(s = prefs()) {
  const d = document.documentElement;
  d.dataset.accent = s.accent; d.dataset.density = s.density; d.dataset.motion = s.motion; d.dataset.sidebar = s.sidebar;
  d.style.setProperty('--text-scale', String(s.textScale / 100));
  if (s.textScale >= 125) d.dataset.text = 'large'; else delete d.dataset.text;
}

/** Modifie une ou plusieurs préférences ; mémorise localement tout de suite, puis envoie à la base (regroupé). */
export function set(patch, { sync: doSync = true } = {}) {
  const before = prefs();
  state = sanitize({ ...before, ...patch });
  meta = { at: Date.now(), dirty: doSync ? true : meta.dirty };
  rev++;
  writeLocal(); applyDom(); notify(Object.keys(patch));
  if (doSync) schedulePush();
  return state;
}
export function replaceAll(next) { return set(sanitize(next)); }
export function resetAppearance() { const p = {}; APPEARANCE_KEYS.forEach((k) => { p[k] = DEFAULTS[k]; }); return set(p); }

function schedulePush(ms = 700) {
  clearTimeout(timer); sync = 'pending';
  timer = setTimeout(() => { push().catch(() => {}); }, ms);
  void rev;
}
export function push() {
  clearTimeout(timer);
  const run = async () => {
    const sent = rev; const body = prefs();
    try {
      const c = await getClient();
      const { data, error } = await c.rpc('set_ui_prefs', { p_prefs: body });
      if (error) throw error;
      // l'heure de la base sert de référence (pas l'horloge de l'appareil) ; « à jour » seulement si rien n'a changé entre-temps
      const at = data?.updated_at ? Date.parse(data.updated_at) : Date.now();
      if (sent === rev) { meta = { at, dirty: false }; sync = 'synced'; } else { meta.at = Math.max(meta.at, at); }
      writeLocal();
    } catch (err) { sync = 'error'; throw err; }
    notify(['__sync']);
  };
  chain = chain.then(run, run);
  return chain;
}

/** Après connexion : la version la plus récente gagne (base ou navigateur). Lecture seule si rien n'a changé ici. */
export async function pull() {
  try {
    const c = await getClient();
    const { data, error } = await c.from('settings').select('ui_prefs, ui_prefs_updated_at').maybeSingle();
    if (error) throw error;
    const remoteAt = data?.ui_prefs_updated_at ? Date.parse(data.ui_prefs_updated_at) : 0;
    const remote = data?.ui_prefs && typeof data.ui_prefs === 'object' && Object.keys(data.ui_prefs).length ? data.ui_prefs : null;
    if (remote && remoteAt > meta.at) {
      state = sanitize(remote); meta = { at: remoteAt, dirty: false }; writeLocal(); applyDom(); sync = 'synced'; notify(Object.keys(DEFAULTS));
    } else if (meta.dirty) { await push(); }
    else sync = remote ? 'synced' : 'local';
  } catch { sync = 'error'; } // colonne absente, hors ligne… : le navigateur reste la référence
  return state;
}

// Étiquettes : rangées en base depuis l'étape 13b (D64) — voir src/tags/api.js.
