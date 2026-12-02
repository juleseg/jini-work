// Revue des doublons : offres signalées (à trancher), offres marquées doublon, fusions automatiques journalisées.
// Chaque action appelle une fonction de la base : merge_offers, not_duplicate, undo_merge.
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { href } from '../router.js';
import { card } from '../components/card.js';
import { button } from '../components/button.js';
import { priorityBadge } from '../components/badge.js';
import { loadingState, emptyState, errorState } from '../components/states.js';
import { describeError, reportError } from '../supabase.js';
import { loadDuplicateReview } from '../offers/api.js';
import * as act from '../offers/actions.js';
import { sourceName, fmtDateTime, safeUrl } from '../offers/format.js';

const side = (o) => h('div', { class: 'dup__side' },
  o ? [h('a', { class: 'otable__title', href: href(`/offers/detail?id=${o.id}`) }, o.title), h('span', { class: 'otable__company' }, o.company),
    h('span', { class: 'muted' }, o.city ?? ''), o.grade ? priorityBadge(o.grade) : null] : h('span', { class: 'muted' }, t('field.unknown')));

export async function renderOfferDuplicates(body, ctx) {
  const back = h('a', { class: 'btn btn--secondary btn--sm', href: href('/offers') }, t('offers.back'));
  const box = h('div', { class: 'stack' });
  async function load() {
    body.replaceChildren(back, loadingState());
    try {
      const d = await loadDuplicateReview();
      if (!ctx.isCurrent()) return;
      const reload = () => load();
      const flagged = d.flagged.map((o) => h('li', { class: 'dup dup--pair', 'data-dup': 'flagged', 'data-id': o.id },
        side(o), side(d.targets[o.possible_duplicate_of]),
        h('div', { class: 'dup__actions' },
          button({ label: t('offers.merge'), variant: 'primary', size: 'sm', onClick: () => act.merge(o, { onDone: reload }), extra: { 'data-action': 'merge' } }),
          button({ label: t('offers.not_duplicate'), variant: 'secondary', size: 'sm', onClick: () => act.notDuplicate(o, { onDone: reload }), extra: { 'data-action': 'not-duplicate' } }))));
      const marked = d.marked.map((o) => {
        const m = d.manualMerges[o.id];
        return h('li', { class: 'dup dup--pair', 'data-dup': 'merged', 'data-id': o.id },
          side(o), side(d.targets[o.duplicate_of]),
          h('div', { class: 'dup__actions' },
            m ? button({ label: t('offers.unmerge'), variant: 'secondary', size: 'sm', onClick: () => act.undoMerge(m.id, { onDone: reload }), extra: { 'data-action': 'unmerge' } }) : null,
            button({ label: t('offers.not_duplicate'), variant: 'secondary', size: 'sm', onClick: () => act.notDuplicate(o, { onDone: reload }), extra: { 'data-action': 'not-duplicate' } })));
      });
      const auto = d.merges.map((m) => {
        const s = (m.source_ids ?? []).map((sid) => d.sources[sid]).find(Boolean); const u = safeUrl(s?.url);
        return h('li', { class: 'dup', 'data-dup': 'auto', 'data-id': m.kept_offer_id, 'data-merge': m.id },
          side(d.targets[m.kept_offer_id]),
          h('div', { class: 'dup__side' }, s ? h('strong', {}, sourceName(s)) : null,
            h('span', { class: 'muted' }, t('offers.dup.merged_on', { date: fmtDateTime(m.merged_at) ?? '—', rule: m.rule ?? '—' })),
            u ? h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, t('offers.detail.open_source')) : null),
          h('div', { class: 'dup__actions' }, button({ label: t('offers.unmerge'), variant: 'secondary', size: 'sm', onClick: () => act.undoMerge(m.id, { onDone: reload }), extra: { 'data-action': 'unmerge' } }),
            h('span', { class: 'field__hint' }, t('offers.unmerge_help'))));
      });
      const sec = (key, items, countKey) => card({ title: `${t(key)} (${items.length})`, children: [items.length ? h('ul', { class: 'dup__list' }, items) : h('p', { class: 'muted' }, t(countKey))] });
      box.replaceChildren(h('p', { class: 'muted' }, t('offers.dup.intro')),
        sec('offers.dup.flagged', flagged, 'offers.dup.none_flagged'),
        sec('offers.dup.marked', marked, 'offers.dup.none_marked'),
        sec('offers.dup.auto', auto, 'offers.dup.none_auto'));
      body.replaceChildren(back, (flagged.length || marked.length || auto.length) ? box : emptyState({ title: t('offers.dup.none'), text: null }));
    } catch (err) {
      if (!ctx.isCurrent()) return;
      const info = describeError(err);
      if (info.kind === 'session') { reportError(err); return; }
      body.replaceChildren(back, errorState({ info, onRetry: load }));
    }
  }
  return load();
}
