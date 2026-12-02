import { h } from '../dom.js';
import { t } from '../i18n.js';
import { icon } from './icons.js';
import { record, markUsed } from '../ui/history.js';

const ICONS = { info: 'info', success: 'check', error: 'alert' };
let region;

export function ensureToastRegion() {
  if (region?.isConnected) return region;
  region = h('div', { class: 'toasts', role: 'region', 'aria-label': t('a11y.notifications') });
  document.body.append(region);
  return region;
}

/** Notification : info/succès disparaissent seules (5 s) ; les erreurs restent jusqu'à fermeture.
 *  `action` : { label, onClick } ajoute un bouton (ex. « Annuler l'action ») ; la notification se ferme au clic. */
export function showToast(message, { kind = 'info', timeout, action } = {}) {
  const box = ensureToastRegion();
  const el = h('div', { class: `toast toast--${kind}`, role: kind === 'error' ? 'alert' : 'status' },
    icon(ICONS[kind], 20), h('p', { class: 'toast__text' }, message));
  if (action) {
    const a = h('button', { type: 'button', class: 'btn btn--ghost btn--sm toast__action' }, action.label);
    a.addEventListener('click', () => { el.remove(); if (isUndo) markUsed(action.onClick); action.onClick?.(); });
    el.append(a);
  }
  // Étape 13 : journal d'activité et pile d'annulation (Ctrl/Cmd+Z) pour les actions qui proposent « Annuler ».
  const isUndo = !!action && action.label === t('action.undo');
  try { record({ message, kind, action: action ? { ...action, undo: isUndo } : null, el }); } catch (e) { console.error(e); }
  const close = h('button', { type: 'button', class: 'btn btn--ghost btn--icon btn--sm', 'aria-label': t('a11y.close') }, icon('x', 18));
  close.addEventListener('click', () => el.remove());
  el.append(close);
  box.append(el);
  const ms = timeout ?? (kind === 'error' ? 0 : 5000);
  if (ms) setTimeout(() => el.remove(), ms);
  return el;
}
