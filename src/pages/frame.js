import { h } from '../dom.js';

/** Cadre de page : fil d'Ariane (facultatif), titre h1 (reçoit le focus à chaque navigation) + corps. */
export function pageFrame(title, crumbs = null) {
  const heading = h('h1', { tabindex: '-1' }, title);
  const body = h('div', { class: 'page__body' });
  return { root: h('div', { class: 'page' }, crumbs, heading, body), heading, body };
}
