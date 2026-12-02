// Brouillons des formulaires (étape 13) : la saisie d'un formulaire de création ou de modification est gardée dans ce
// navigateur pendant la frappe ; si la fenêtre se ferme ou la page change, le formulaire rouvert propose de la reprendre.
// Rien n'est envoyé à la base. Désactivable dans Réglages › Confidentialité ; tout est effacé à la déconnexion choisie.
// Étape 13b (D71) : avant que le rideau ferme une fenêtre ou qu'une déconnexion pour inactivité ait lieu, la saisie en
// cours est gardée même si les brouillons sont désactivés (« brouillon de secours », proposé au retour, 24 h au plus).
import { h } from '../dom.js';
import { t, formatDate } from '../i18n.js';
import { get as getPref } from './store.js';

const PREFIX = 'jw.draft:';
const MAX_AGE = 7 * 24 * 3600 * 1000;
const SKIP_TYPES = ['password', 'hidden', 'file', 'submit', 'button', 'search'];

// « Conteneur » d'un brouillon : un <form>, ou une fenêtre <dialog> dont les champs ne sont pas dans un formulaire.
const containerOf = (el) => el?.closest?.('form') ?? el?.closest?.('dialog');
const scopeOf = (c) => (c.tagName === 'DIALOG' ? c.querySelector('.modal__body') ?? c : c);
const fieldsOf = (form) => [...scopeOf(form).querySelectorAll('input, textarea, select')].filter((e) => !SKIP_TYPES.includes(e.type) && !e.closest('[data-nodraft]') && !e.closest('.palette'));
const TEXTISH = ['text', 'email', 'url', 'tel', 'number', 'date', 'time', 'datetime-local'];
/** strict : brouillons ordinaires (au moins 2 champs texte ou une zone de texte). loose (13b, brouillon de secours) : un
 *  seul champ texte suffit — la saisie d'une petite fenêtre (renommer une étiquette…) n'est pas perdue non plus. */
function eligible(form, loose = false) {
  if (!form || form.matches('[data-nodraft], .palette') || form.closest('[data-nodraft]')) return false;
  if (form.tagName === 'DIALOG' && form.querySelector('form')) return false; // le formulaire intérieur suffit
  if (!(form.closest('dialog') || form.dataset.form || form.closest('main'))) return false;
  const f = fieldsOf(form);
  const texts = f.filter((e) => e.tagName === 'INPUT' && TEXTISH.includes(e.type)).length;
  return f.some((e) => e.tagName === 'TEXTAREA') || texts >= (loose ? 1 : 2);
}
function keyOf(form) {
  const route = (location.hash.split('?')[0] || '#/').slice(1);
  const dlg = form.closest('dialog');
  const id = form.dataset.form || form.querySelector('[type="submit"][data-action], button[data-action^="save"]')?.dataset.action
    || dlg?.querySelector('.modal__footer button[data-action]')?.dataset.action || dlg?.querySelector('h2')?.textContent?.slice(0, 40) || 'form';
  const q = new URLSearchParams(location.hash.split('?')[1] || '').get('id') || '';
  return `${PREFIX}${route}|${id}|${q}`;
}
const valueOf = (e) => (e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.value);
const FORCED_MAX_AGE = 24 * 3600 * 1000;
const read = (k) => { try { const d = JSON.parse(localStorage.getItem(k) || 'null'); return d && Date.now() - d.at < (d.forced ? FORCED_MAX_AGE : MAX_AGE) ? d : null; } catch { return null; } };

const timers = new WeakMap();
const initial = new WeakMap();
function snapshot(form) { return JSON.stringify(fieldsOf(form).map(valueOf)); }

function save(form) {
  if (!getPref('drafts') || !eligible(form)) return;
  const values = fieldsOf(form).map(valueOf);
  if (JSON.stringify(values) === initial.get(form)) { try { localStorage.removeItem(keyOf(form)); } catch { /* ignoré */ } return; }
  try { localStorage.setItem(keyOf(form), JSON.stringify({ at: Date.now(), n: values.length, values })); } catch { /* ignoré */ }
}

function offer(form) {
  if (form.dataset.draftOffered || !eligible(form, true)) return;
  form.dataset.draftOffered = '1';
  initial.set(form, snapshot(form));
  const k = keyOf(form); const d = read(k);
  if (!d || (!getPref('drafts') && !d.forced) || d.n !== fieldsOf(form).length || JSON.stringify(d.values) === initial.get(form)) return;
  if (!eligible(form) && !d.forced) return; // petite fenêtre : seulement un brouillon de secours
  const bar = h('div', { class: 'draftbar', role: 'status', 'data-testid': 'draft-offer' },
    h('p', {}, t('ui.drafts.found', { time: formatDate(new Date(d.at), { dateStyle: 'short', timeStyle: 'short' }) })));
  const restore = h('button', { type: 'button', class: 'btn btn--secondary btn--sm', 'data-action': 'restore-draft' }, t('ui.drafts.restore'));
  const drop = h('button', { type: 'button', class: 'btn btn--ghost btn--sm', 'data-action': 'discard-draft' }, t('ui.drafts.discard'));
  restore.addEventListener('click', () => {
    fieldsOf(form).forEach((e, i) => {
      const v = d.values[i];
      if (e.type === 'checkbox' || e.type === 'radio') e.checked = !!v; else e.value = v ?? '';
      e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
    });
    bar.remove(); fieldsOf(form)[0]?.focus();
  });
  drop.addEventListener('click', () => { try { localStorage.removeItem(k); } catch { /* ignoré */ } bar.remove(); });
  bar.append(h('div', { class: 'row' }, restore, drop));
  scopeOf(form).prepend(bar);
}

/** Étape 13b (D71) : garde tout de suite la saisie des formulaires ouverts (même brouillons désactivés). Renvoie leur nombre. */
export function saveOpenDrafts() {
  let n = 0;
  document.querySelectorAll('form, dialog[open]').forEach((f) => {
    if (!eligible(f, true) || f.dataset.submitted === '1') return;
    const values = fieldsOf(f).map(valueOf);
    if (initial.has(f) && JSON.stringify(values) === initial.get(f)) return;
    if (!initial.has(f) && values.every((v) => v === '' || v === false)) return;
    clearTimeout(timers.get(f));
    try { localStorage.setItem(f.dataset.draftKey || keyOf(f), JSON.stringify({ at: Date.now(), n: values.length, values, forced: !getPref('drafts') })); n++; } catch { /* ignoré */ }
  });
  return n;
}

export function clearAllDrafts() {
  try { Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k)); } catch { /* ignoré */ }
}

/** Branche l'enregistrement des brouillons sur tout le document (une seule fois). */
export function initDrafts() {
  // brouillons de plus de 7 jours : effacés (ils peuvent contenir des coordonnées ou des notes)
  try { Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => { if (!read(k)) localStorage.removeItem(k); }); } catch { /* ignoré */ }
  const onInput = (e) => {
    const form = containerOf(e.target);
    if (!form || !eligible(form)) return;
    delete form.dataset.submitted; // une nouvelle saisie après un envoi refusé doit rester protégée
    clearTimeout(timers.get(form));
    timers.set(form, setTimeout(() => save(form), 400));
  };
  document.addEventListener('input', onInput, true);
  document.addEventListener('change', onInput, true);
  // Envoi : le brouillon est effacé quand le formulaire disparaît après l'envoi (enregistrement réussi).
  document.addEventListener('submit', (e) => { const f = e.target; if (f instanceof HTMLFormElement) f.dataset.submitted = '1'; }, true);
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('button[data-action^="save"], button[data-action^="confirm"], button[type="submit"], .modal__footer .btn--primary, .modal__footer .btn--danger');
    if (!b) return;
    const f = b.closest('form') ?? b.closest('dialog')?.querySelector('form') ?? b.closest('dialog');
    if (f) { f.dataset.submitted = '1'; if (f.tagName === 'DIALOG') f.querySelectorAll('form').forEach((x) => { x.dataset.submitted = '1'; }); }
  }, true);
  const mo = new MutationObserver((muts) => {
    for (const m of muts) {
      const pick = (n) => [...(n.matches('form, dialog') ? [n] : []), ...n.querySelectorAll('form, dialog')];
      m.addedNodes.forEach((n) => { if (n.nodeType !== 1) return; pick(n).forEach((f) => queueMicrotask(() => offer(f))); });
      m.removedNodes.forEach((n) => {
        if (n.nodeType !== 1) return;
        pick(n).forEach((f) => {
          if (f.dataset.submitted === '1' && eligible(f, true)) {
            clearTimeout(timers.get(f));
            // la clé dépend de l'adresse : on la calcule avant un éventuel changement de page
            try { localStorage.removeItem(f.dataset.draftKey || keyOf(f)); } catch { /* ignoré */ }
          }
        });
      });
    }
  });
  mo.observe(document.body, { childList: true, subtree: true });
  // mémorise la clé au moment de la saisie (utile si l'adresse change avant la disparition du formulaire)
  document.addEventListener('focusin', (e) => { const f = containerOf(e.target); if (f && eligible(f)) f.dataset.draftKey = keyOf(f); }, true);
}
