// Commandes de l'interface (étape 13) : une seule liste sert à la palette (Ctrl/Cmd+K), aux raccourcis clavier
// (réglables) et à l'aide « ? ». Les commandes ne font que naviguer, ouvrir un formulaire existant ou changer une
// préférence d'affichage : aucune n'écrit de donnée métier elle-même.
import { navigate } from '../router.js';
import { get as getPref, set as setPref, ACCENTS, DENSITIES } from './store.js';
import { saveTheme, getTheme, setStored } from '../prefs.js';
import { getLang, setLang } from '../i18n.js';
import { undoLast, redoLast } from './history.js';

/** Ajout rapide : ouvre le formulaire existant de la section (paramètre ?new=<action> traité par app.js). */
export const QUICK_ADD = [
  { id: 'offer', labelKey: 'ui.quick_add.offer', path: '/offers/add' },
  { id: 'contact', labelKey: 'ui.quick_add.contact', path: '/contacts?new=add-contact' },
  { id: 'program', labelKey: 'ui.quick_add.program', path: '/master?new=add-program' },
  { id: 'french_test', labelKey: 'ui.quick_add.french_test', path: '/master?new=add-french-test' },
  { id: 'question', labelKey: 'ui.quick_add.question', path: '/assistant' },
];

let hooks = {};
/** app.js fournit les actions qui touchent la coque (palette, aide, panneau, verrouillage…). */
export function setCommandHooks(h) { hooks = { ...hooks, ...h }; }

const go = (path) => () => navigate(path);
export const COMMANDS = [
  // navigation
  { id: 'go.today', group: 'nav', labelKey: 'nav.today', keys: 'g t', run: go('/') },
  { id: 'go.offers', group: 'nav', labelKey: 'nav.offers', keys: 'g o', run: go('/offers') },
  { id: 'go.applications', group: 'nav', labelKey: 'nav.applications', keys: 'g a', run: go('/applications') },
  { id: 'go.goals', group: 'nav', labelKey: 'nav.goals', keys: 'g w', run: go('/goals') },
  { id: 'go.contacts', group: 'nav', labelKey: 'nav.contacts', keys: 'g c', run: go('/contacts') },
  { id: 'go.master', group: 'nav', labelKey: 'nav.master_french', keys: 'g m', run: go('/master') },
  { id: 'go.dashboard', group: 'nav', labelKey: 'nav.dashboard', keys: 'g d', run: go('/dashboard') },
  { id: 'go.assistant', group: 'nav', labelKey: 'nav.assistant', keys: 'g i', run: go('/assistant') },
  { id: 'go.settings', group: 'nav', labelKey: 'nav.settings', keys: 'g s', run: go('/settings') },
  { id: 'go.activity', group: 'nav', labelKey: 'ui.activity.title', keys: 'g h', run: go('/activity') },
  { id: 'go.duplicates', group: 'nav', labelKey: 'offers.dup.title', keys: '', run: go('/offers/duplicates') },
  // étape 11c : listes filtrées sur l'état de vérification (raccourci réglable, aucun par défaut)
  { id: 'go.verify_reverify', group: 'nav', labelKey: 'ui.verify.cmd_reverify', keys: '', run: go('/offers?verify=reverify') },
  { id: 'go.verify_missing', group: 'nav', labelKey: 'ui.verify.cmd_missing', keys: '', run: go('/offers?verify=missing_link') },
  // création
  ...QUICK_ADD.map((q) => ({ id: `add.${q.id}`, group: 'add', labelKey: q.labelKey, keys: q.id === 'offer' ? 'n o' : q.id === 'contact' ? 'n c' : q.id === 'program' ? 'n p' : '', run: go(q.path) })),
  { id: 'quick_add', group: 'add', labelKey: 'ui.quick_add.open', keys: 'n n', run: () => hooks.quickAdd?.() },
  // actions générales
  { id: 'palette', group: 'general', labelKey: 'ui.palette.open', keys: 'mod+k', run: () => hooks.palette?.(), global: true },
  { id: 'help', group: 'general', labelKey: 'ui.shortcuts.help', keys: '?', run: () => hooks.help?.() },
  { id: 'undo', group: 'general', labelKey: 'ui.history.undo', keys: 'mod+z', run: () => hooks.undo?.() ?? undoLast() },
  { id: 'redo', group: 'general', labelKey: 'ui.history.redo', keys: 'mod+shift+z', run: () => hooks.redo?.() ?? redoLast() },
  { id: 'panel', group: 'general', labelKey: 'ui.panel.open', keys: '.', run: () => hooks.panel?.() },
  { id: 'sidebar', group: 'view', labelKey: 'ui.sidebar.toggle', keys: '[', run: () => setPref({ sidebar: getPref('sidebar') === 'collapsed' ? 'expanded' : 'collapsed' }) },
  { id: 'theme', group: 'view', labelKey: 'ui.cmd.theme', keys: 'shift+t', run: () => saveTheme(getTheme() === 'dark' ? 'light' : 'dark') },
  { id: 'accent', group: 'view', labelKey: 'ui.cmd.accent', keys: '', run: () => setPref({ accent: ACCENTS[(ACCENTS.indexOf(getPref('accent')) + 1) % ACCENTS.length] }) },
  { id: 'density', group: 'view', labelKey: 'ui.cmd.density', keys: 'shift+d', run: () => setPref({ density: DENSITIES[(DENSITIES.indexOf(getPref('density')) + 1) % DENSITIES.length] }) },
  { id: 'lang', group: 'view', labelKey: 'ui.cmd.lang', keys: 'shift+f', run: async () => { const n = getLang() === 'en' ? 'fr' : 'en'; await setLang(n); setStored('lang', n); } },
  { id: 'blur', group: 'privacy', labelKey: 'ui.privacy.blur_now', keys: 'shift+b', run: () => hooks.blur?.() },
  { id: 'lock', group: 'privacy', labelKey: 'ui.privacy.lock_now', keys: 'shift+l', run: () => hooks.lock?.() },
  { id: 'print', group: 'data', labelKey: 'ui.export.print', keys: '', run: () => window.print() },
  { id: 'copy_link', group: 'data', labelKey: 'ui.cmd.copy_link', keys: '', run: () => hooks.copyLink?.() },
];
export const GROUPS = ['nav', 'add', 'general', 'view', 'privacy', 'data'];
export const groupKey = (g) => ({ nav: 'ui.group.nav', add: 'ui.group.add', general: 'ui.group.general', view: 'ui.group.view', privacy: 'ui.group.privacy', data: 'ui.group.data' })[g];

/** Raccourci effectif d'une commande (réglage de la propriétaire, sinon celui par défaut ; '' = aucun). */
export function keysOf(cmd) { const s = getPref('shortcuts') || {}; return cmd.id in s ? s[cmd.id] : cmd.keys; }
export function setKeys(id, keys) { const s = { ...(getPref('shortcuts') || {}) }; const def = COMMANDS.find((c) => c.id === id)?.keys; if (keys === def) delete s[id]; else s[id] = keys; setPref({ shortcuts: s }); }
export function resetKeys() { setPref({ shortcuts: {} }); }
/** Raccourcis en double (deux commandes, mêmes touches). */
export function conflicts() {
  const seen = new Map(); const out = [];
  for (const c of COMMANDS) { const k = keysOf(c); if (!k) continue; if (seen.has(k)) out.push([seen.get(k), c.id, k]); else seen.set(k, c.id); }
  return out;
}

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
/** Affichage lisible : « Ctrl+K » ou « ⌘K », « G puis O ». */
export function prettyKeys(keys, thenWord) {
  if (!keys) return '';
  return keys.split(' ').map((chord) => chord.split('+').map((p) => (p === 'mod' ? (isMac() ? '⌘' : 'Ctrl') : p === 'shift' ? (isMac() ? '⇧' : 'Shift') : p === 'alt' ? (isMac() ? '⌥' : 'Alt') : p.length === 1 ? p.toUpperCase() : p)).join(isMac() ? '' : '+')).join(` ${thenWord} `);
}

/** Touche normalisée d'un évènement clavier : « mod+k », « shift+t », « ? », « g ». */
export function chordOf(e) {
  const k = e.key;
  if (['Shift', 'Control', 'Meta', 'Alt'].includes(k)) return null;
  const key = k === ' ' ? 'space' : k.length === 1 ? k.toLowerCase() : k.toLowerCase();
  const parts = [];
  if (e.ctrlKey || e.metaKey) parts.push('mod');
  if (e.altKey) parts.push('alt');
  // Maj n'est noté que pour les lettres (« ? » s'obtient avec Maj selon le clavier)
  if (e.shiftKey && /^[a-z]$/.test(key)) parts.push('shift');
  else if (e.shiftKey && (e.ctrlKey || e.metaKey) && /^[a-z]$/.test(key) === false && key.length === 1) parts.push('shift');
  parts.push(key);
  return parts.join('+');
}

const typing = (el) => el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

/** Écoute le clavier : séquences de deux touches (« g » puis « o ») à moins d'une seconde d'écart. */
export function initShortcuts({ enabled = () => true } = {}) {
  let pending = null; let timer = null;
  document.addEventListener('keydown', (e) => {
    if (!enabled() || e.defaultPrevented || e.isComposing) return;
    const chord = chordOf(e);
    if (!chord) return;
    const inField = typing(document.activeElement);
    const modal = document.querySelector('dialog[open]');
    const seq = pending ? `${pending} ${chord}` : chord;
    const all = COMMANDS.map((c) => [c, keysOf(c)]).filter(([, k]) => k);
    const match = all.find(([, k]) => k === seq) || (pending ? all.find(([, k]) => k === chord) : null);
    // dans un champ ou une fenêtre : seulement les combinaisons avec Ctrl/Cmd (palette), jamais Ctrl+Z du champ
    if (inField || modal) {
      if (match && match[1].startsWith('mod+') && match[0].global && !modal) { e.preventDefault(); match[0].run(); }
      pending = null; return;
    }
    if (match) { e.preventDefault(); pending = null; clearTimeout(timer); match[0].run(); return; }
    if (all.some(([, k]) => k.startsWith(`${chord} `))) {
      pending = chord; clearTimeout(timer); timer = setTimeout(() => { pending = null; }, 1000); e.preventDefault(); return;
    }
    pending = null;
  });
}
