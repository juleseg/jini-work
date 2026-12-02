import { h } from '../dom.js';
import { icon } from './icons.js';

/** Bouton. `label` est déjà traduit par l'appelant. */
export function button({ label, variant = 'primary', size = 'md', type = 'button', onClick, disabled = false, iconName, ariaLabel, extra = {} } = {}) {
  const el = h('button', {
    type, class: `btn btn--${variant}${size === 'sm' ? ' btn--sm' : ''}${!label ? ' btn--icon' : ''}`,
    disabled, 'aria-label': ariaLabel, ...extra,
  }, iconName && icon(iconName, 20), label && h('span', {}, label));
  if (onClick) el.addEventListener('click', (e) => { if (el.getAttribute('aria-disabled') === 'true') return; onClick(e); });
  return el;
}

/** État « occupé » : reste focalisable (aria-disabled) et ignore les clics. */
export function setBusy(btn, busy, busyLabel) {
  const span = btn.querySelector('span');
  if (busy) {
    btn.dataset.label = span?.textContent ?? '';
    btn.setAttribute('aria-busy', 'true'); btn.setAttribute('aria-disabled', 'true');
    if (span && busyLabel) span.textContent = busyLabel;
  } else {
    btn.removeAttribute('aria-busy'); btn.removeAttribute('aria-disabled');
    if (span && btn.dataset.label) span.textContent = btn.dataset.label;
  }
}
