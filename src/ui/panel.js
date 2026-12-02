// Assistant en panneau latéral (étape 13, phase 6) : le même écran que la page Assistant, ouvert à droite de la page
// en cours, sans la quitter. Sur une fiche offre, l'offre est présélectionnée. Rien de nouveau côté base : mêmes
// fonctions (ai_preview, ai_ask, ai_prompt, ai_answer…), mêmes limites et mêmes garde-fous.
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { href, currentPath, currentQuery, navigate } from '../router.js';
import { icon } from '../components/icons.js';
import { renderAssistant } from '../pages/assistant.js';

let panel = null; let opener = null; let seq = 0;
export const isPanelOpen = () => !!panel;

export function closePanel() {
  if (!panel) return;
  panel.remove(); panel = null; seq++;
  document.documentElement.classList.remove('has-panel');
  opener?.focus?.(); opener = null;
}

export function togglePanel() { if (panel) closePanel(); else openPanel(); }

export function openPanel() {
  if (currentPath() === '/assistant') { document.querySelector('main#main h1')?.focus(); return; }
  if (panel) { panel.querySelector('.panel__title')?.focus(); return; }
  opener = document.activeElement;
  const mine = ++seq;
  const offerId = currentPath() === '/offers/detail' ? currentQuery().get('id') : null;
  const body = h('div', { class: 'panel__body' });
  const close = h('button', { type: 'button', class: 'btn btn--ghost btn--icon', 'aria-label': t('ui.panel.close'), 'data-action': 'close-panel' }, icon('x', 20));
  close.addEventListener('click', closePanel);
  const full = h('a', { class: 'btn btn--ghost btn--sm', href: href(offerId ? `/assistant?offer=${offerId}` : '/assistant'), 'data-action': 'panel-full' }, t('ui.panel.full_page'));
  full.addEventListener('click', () => closePanel());
  panel = h('aside', { class: 'panel', role: 'complementary', 'aria-labelledby': 'panel-title', 'data-testid': 'assistant-panel' },
    h('div', { class: 'panel__head' }, h('h2', { class: 'panel__title', id: 'panel-title', tabindex: '-1' }, t('nav.assistant')), h('div', { class: 'row' }, full, close)),
    offerId ? h('p', { class: 'panel__context muted', 'data-testid': 'panel-context' }, t('ui.panel.context_offer')) : null,
    body);
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { e.stopPropagation(); closePanel(); } });
  document.body.append(panel);
  document.documentElement.classList.add('has-panel');
  panel.querySelector('.panel__title').focus();
  renderAssistant(body, { isCurrent: () => mine === seq && !!panel, offerId: offerId ?? undefined, inPanel: true });
}

/** Le panneau suit la navigation : il se ferme si l'on ouvre la page Assistant complète. */
export function onRoute() { if (panel && currentPath() === '/assistant') closePanel(); }
export const goFullAssistant = () => navigate('/assistant');
