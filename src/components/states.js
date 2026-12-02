import { h } from '../dom.js';
import { t } from '../i18n.js';
import { button } from './button.js';
import { describeError, reportError } from '../supabase.js';

export const loadingState = () => h('div', { class: 'state', role: 'status' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('p', { class: 'state__text' }, t('app.loading')));

export function emptyState({ title = t('state.empty.title'), text = t('state.empty.text'), action } = {}) {
  return h('div', { class: 'state' }, h('h2', { class: 'state__title' }, title), text && h('p', { class: 'state__text' }, text), action);
}

export function errorState({ info, onRetry }) {
  return h('div', { class: 'state state--error', role: 'alert' },
    h('h2', { class: 'state__title' }, t('state.error.title')),
    h('p', { class: 'state__text' }, t(info.messageKey)),
    info.code && h('p', { class: 'state__code' }, t('error.code', { code: info.code })),
    onRetry && button({ label: t('state.retry'), variant: 'secondary', onClick: onRetry }));
}

/** Chargement → vide / données / erreur. Réutilisable par toutes les pages des étapes suivantes. */
export async function renderWithStates(container, { load, isEmpty = () => false, render, emptyProps, ctx }) {
  const run = async () => {
    container.replaceChildren(loadingState());
    try {
      const data = await load();
      if (ctx && !ctx.isCurrent()) return;
      container.replaceChildren(isEmpty(data) ? emptyState(emptyProps) : render(data));
    } catch (err) {
      if (ctx && !ctx.isCurrent()) return;
      const info = describeError(err);
      if (info.kind === 'session') { reportError(err); return; } // déclenche le retour à la connexion
      container.replaceChildren(errorState({ info, onRetry: run }));
    }
  };
  await run();
}
