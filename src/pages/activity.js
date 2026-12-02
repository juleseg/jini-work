// Journal d'activité (étape 13) : actions faites depuis ce navigateur, annulées ou rétablies. Lecture locale seulement ;
// l'historique officiel d'une candidature reste celui de la base (fiche candidature).
import { h } from '../dom.js';
import { t, formatDate } from '../i18n.js';
import { href } from '../router.js';
import { button } from '../components/button.js';
import { emptyState } from '../components/states.js';
import { activity, clearActivity, canUndo, canRedo, undoLast, redoLast, onHistoryChange } from '../ui/history.js';

const KIND = { done: 'ui.activity.kind.done', undone: 'ui.activity.kind.undone', redone: 'ui.activity.kind.redone' };

export function renderActivity(body, ctx) {
  const list = h('div', {});
  const undo = button({ label: t('ui.history.undo'), variant: 'secondary', iconName: 'undo', extra: { 'data-action': 'undo-last' }, onClick: () => undoLast() });
  const redo = button({ label: t('ui.history.redo'), variant: 'secondary', iconName: 'redo', extra: { 'data-action': 'redo-last' }, onClick: () => redoLast() });
  const clear = button({ label: t('ui.activity.clear'), variant: 'ghost', extra: { 'data-action': 'clear-activity' }, onClick: () => clearActivity() });
  function paint() {
    if (!ctx.isCurrent()) { off(); return; }
    undo.disabled = !canUndo(); redo.disabled = !canRedo();
    const rows = activity();
    clear.disabled = !rows.length;
    list.replaceChildren(rows.length ? h('ol', { class: 'activity', 'data-testid': 'activity' }, rows.map((r) => h('li', { class: 'activity__item', 'data-kind': r.kind },
      h('time', { datetime: r.at, class: 'muted' }, formatDate(new Date(r.at), { dateStyle: 'short', timeStyle: 'short' })),
      h('span', { class: `badge badge--${r.kind === 'done' ? 'success' : 'c'}` }, t(KIND[r.kind] ?? KIND.done)),
      h('span', { class: 'activity__msg' }, r.message),
      r.route && r.route !== '#/activity' ? h('a', { href: href(r.route.slice(1) || '/'), class: 'activity__link' }, t('ui.activity.open_page')) : null)))
      : emptyState({ title: t('ui.activity.empty'), text: t('ui.activity.empty_text') }));
  }
  const off = onHistoryChange(paint);
  body.append(h('p', { class: 'muted' }, t('ui.activity.intro')), h('div', { class: 'row' }, undo, redo, clear), list);
  paint();
}
