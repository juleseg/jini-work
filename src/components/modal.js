import { h, uid } from '../dom.js';
import { t } from '../i18n.js';
import { button } from './button.js';

/** Fenêtre modale basée sur <dialog> : focus piégé, Échap pour fermer, focus rendu au déclencheur. */
export function openModal({ title, body, actions = [], sheet = false, onClose } = {}) {
  const titleId = uid('m');
  const dialog = h('dialog', { class: `modal${sheet ? ' modal--sheet' : ''}`, 'aria-labelledby': titleId });
  const close = () => dialog.close();
  dialog.append(h('div', { class: 'modal__inner' },
    h('div', { class: 'modal__header' }, h('h2', { id: titleId }, title),
      button({ variant: 'ghost', iconName: 'x', ariaLabel: t('a11y.close'), onClick: close })),
    h('div', { class: 'modal__body' }, body),
    actions.length ? h('div', { class: 'modal__footer' }, actions.map((a) => button({ ...a, onClick: () => { a.onClick?.(close); } }))) : null));
  // clic sur le fond (hors du contenu) : fermeture
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });
  dialog.addEventListener('close', () => { dialog.remove(); document.body.classList.remove('is-modal-open'); onClose?.(); });
  document.body.append(dialog);
  document.body.classList.add('is-modal-open');
  dialog.showModal();
  return { close, dialog };
}
