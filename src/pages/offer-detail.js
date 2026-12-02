// Fiche détaillée d'une offre : résumé, détail du score (calculé par la base), risque langue, actions, historique des sources.
// Toutes les actions passent par les fonctions de la base (étape 05) ; « À postuler » crée la candidature (étape 06).
import { h } from '../dom.js';
import { tagEditor } from '../tags/editor.js';
import { verifyCard } from '../offers/verify.js';
import { t } from '../i18n.js';
import { href, currentQuery } from '../router.js';
import { card } from '../components/card.js';
import { button } from '../components/button.js';
import { badge, priorityBadge, languageRiskBadge } from '../components/badge.js';
import { loadingState, emptyState, errorState } from '../components/states.js';
import { describeError, reportError } from '../supabase.js';
import { getOffer } from '../offers/api.js';
import * as act from '../offers/actions.js';
import { openCreateApplication } from '../applications/actions.js';
import { lbl, CONTRACT, ROLE, SECTOR, TRAVEL, WORK_MODE, EXCLUSION, SOURCE, TRIAGE, OPEN_STATE, APP_STATUS, RISK_EXPLAIN, SCORE_PARTS, FLAGS } from '../offers/labels.js';
import { sourceName, salaryText, locationText, experienceText, fmtDate, fmtDateTime, safeUrl } from '../offers/format.js';

// Affichage seulement : la base refuse de restaurer une annonce close ou dont la date limite est passée (restore_offer, 22023) ;
// le bouton n'est donc pas proposé pour ces deux motifs. Un doublon se restaure (la base appelle « pas un doublon »).
const NOT_RESTORABLE = ['closed', 'deadline_passed'];

const row = (label, value) => (value == null || value === '' ? null : [h('dt', {}, label), h('dd', {}, value)]);

function flagText(flag) {
  if (FLAGS[flag]) return t(FLAGS[flag]);
  if (flag.startsWith('bonus_')) return t('score.flag.bonus', { lang: flag.slice(6).toUpperCase() });
  return flag;
}

function scoreCard(o) {
  const sb = o.score_breakdown;
  const parts = sb?.breakdown;
  if (!parts) return card({ title: t('score.breakdown'), children: [h('p', { class: 'muted' }, t('offers.detail.no_breakdown'))] });
  const items = SCORE_PARTS.filter(([k]) => parts[k]).map(([k, key]) => {
    const p = parts[k];
    return h('li', { class: 'bars__item', 'data-part': k },
      h('span', {}, t(key)),
      h('progress', { class: 'bar', max: Number(p.max) || 0, value: Number(p.points) || 0, 'aria-label': t(key) }),
      h('span', { class: 'bars__val' }, t('score.points', { points: p.points, max: p.max })));
  });
  const flags = (sb.flags ?? []).map((f) => h('li', { 'data-flag': f }, flagText(f)));
  return card({ title: t('score.breakdown'), children: [
    h('p', { class: 'muted' }, t('score.total', { score: sb.score })),
    h('ul', { class: 'bars' }, items),
    flags.length ? h('ul', { class: 'offer__flags' }, flags) : null,
  ] });
}

function languageCard(o) {
  const lang = o.score_breakdown?.breakdown?.language;
  const req = [];
  if (o.fr_required) req.push(t('offers.detail.fr_required', { level: o.fr_required }));
  else if (lang?.fr_inferred) req.push(t('score.flag.fr_inferred'));
  for (const l of o.other_languages ?? []) {
    req.push(t(l.required === false ? 'offers.detail.lang_nice' : 'offers.detail.lang_req', { lang: String(l.lang ?? '').toUpperCase(), level: l.level ?? '—' }));
  }
  return card({ title: t('offers.detail.language_title'), children: [
    h('div', { class: 'row' }, o.lang_risk ? languageRiskBadge(o.lang_risk) : badge(t('risk.unknown'), 'neutral')),
    h('p', { 'data-testid': 'risk-explain' }, t(o.lang_risk ? RISK_EXPLAIN[o.lang_risk] : 'risk.explain.unknown')),
    req.length ? h('ul', {}, req.map((r) => h('li', {}, r))) : null,
  ] });
}

export async function renderOfferDetail(body, ctx) {
  const id = currentQuery().get('id');
  const back = h('a', { class: 'btn btn--secondary btn--sm', href: href('/offers') }, t('offers.back'));
  body.replaceChildren(back, loadingState());
  const box = h('div', { class: 'stack' });
  if (!id) { body.replaceChildren(back, emptyState({ title: t('offers.detail.not_found'), text: null })); return; }

  async function load() {
    body.replaceChildren(back, loadingState());
    try {
      const data = await getOffer(id);
      if (!ctx.isCurrent()) return;
      if (!data) { body.replaceChildren(back, emptyState({ title: t('offers.detail.not_found'), text: null })); return; }
      box.replaceChildren(...view(data), tagEditor('offer', id)); // étape 13b : étiquettes en base (D64)
      body.replaceChildren(back, box);
    } catch (err) {
      if (!ctx.isCurrent()) return;
      const info = describeError(err);
      if (info.kind === 'session') { reportError(err); return; }
      body.replaceChildren(back, errorState({ info, onRetry: load }));
    }
  }

  function view({ offer: o, sources, application, related, merge }) {
    const reload = () => load();
    const link = safeUrl(sources.find((s) => s.is_primary)?.url ?? o.url);
    const isOpenTriage = o.triage === 'new' || o.triage === 'kept';
    const relName = (rid) => { const r = related.find((x) => x.id === rid); return r ? `${r.company} — ${r.title}` : null; };
    const actions = [];
    if (isOpenTriage && !application) actions.push(button({ label: t('offers.to_apply'), variant: 'primary', onClick: () => openCreateApplication(o, { onDone: reload }), extra: { 'data-action': 'apply' } }));
    if (application) actions.push(h('a', { class: 'btn btn--primary', href: href(`/applications/detail?id=${application.id}`), 'data-action': 'open-application' }, t('app.open')));
    if (isOpenTriage) actions.push(button({ label: t('offers.exclude'), variant: 'secondary', onClick: () => act.openExclude(o, { onDone: reload }), extra: { 'data-action': 'exclude' } }));
    if (isOpenTriage) actions.push(button({ label: t('offers.skip_always'), variant: 'secondary', onClick: () => act.openSkip(o, { onDone: reload }), extra: { 'data-action': 'skip' } }));
    if (o.triage === 'excluded' && !NOT_RESTORABLE.includes(o.exclusion_reason) && o.exclusion_reason !== 'duplicate') actions.push(button({ label: t('offers.restore'), variant: 'primary', onClick: () => act.restore(o, { onDone: reload }), extra: { 'data-action': 'restore' } }));
    if (o.triage === 'ignored') actions.push(button({ label: t('offers.restore'), variant: 'primary', onClick: () => act.openRestoreIgnored(o, { onDone: reload }), extra: { 'data-action': 'restore' } }));
    if (o.possible_duplicate_of && !o.duplicate_of) {
      actions.push(button({ label: t('offers.merge'), variant: 'secondary', onClick: () => act.merge(o, { onDone: reload }), extra: { 'data-action': 'merge' } }));
      actions.push(button({ label: t('offers.not_duplicate'), variant: 'secondary', onClick: () => act.notDuplicate(o, { onDone: reload }), extra: { 'data-action': 'not-duplicate' } }));
    } else if (o.duplicate_of) {
      if (merge) actions.push(button({ label: t('offers.unmerge'), variant: 'secondary', onClick: () => act.undoMerge(merge.id, { onDone: reload }), extra: { 'data-action': 'unmerge' } }));
      actions.push(button({ label: t('offers.not_duplicate'), variant: 'secondary', onClick: () => act.notDuplicate(o, { onDone: reload }), extra: { 'data-action': 'not-duplicate' } }));
    }

    const head = h('header', { class: 'odetail__head card' },
      h('div', { class: 'card__body' },
        h('h2', { class: 'odetail__title', lang: o.offer_lang || null }, o.title),
        h('p', {}, o.company, o.intermediary ? ` · ${t('offers.detail.via', { name: o.intermediary })}` : ''),
        h('div', { class: 'odetail__badges' },
          o.grade ? priorityBadge(o.grade, { full: true }) : null,
          o.score != null ? h('strong', {}, t('score.total', { score: o.score })) : null,
          badge(lbl(TRIAGE, o.triage), 'neutral'),
          o.possible_duplicate_of && !o.duplicate_of ? badge(t('offers.possible_duplicate'), 'medium') : null,
          o.reposted_from ? badge(t('offers.reposted'), 'neutral') : null,
          application ? badge(lbl(APP_STATUS, application.status), 'success') : null),
        h('div', { class: 'row' }, actions),
        link ? h('a', { class: 'btn btn--secondary', href: link, target: '_blank', rel: 'noopener noreferrer', 'data-testid': 'posting-link' }, t('offers.detail.open_posting')) : null));

    const excl = o.exclusion_reason && (o.triage === 'excluded' || o.triage === 'ignored')
      ? card({ title: t('offers.detail.exclusion_title'), children: [
        h('p', { 'data-testid': 'exclusion' }, lbl(EXCLUSION, o.exclusion_reason)),
        h('p', { class: 'muted' }, t(o.exclusion_auto ? 'offers.detail.excl_auto' : 'offers.detail.excl_manual')),
        o.exclusion_note ? h('p', {}, o.exclusion_note) : null,
        o.duplicate_of && relName(o.duplicate_of) ? h('p', {}, t('offers.detail.duplicate_of'), ' ', h('a', { href: href(`/offers/detail?id=${o.duplicate_of}`) }, relName(o.duplicate_of))) : null,
      ] }) : null;

    const dupHint = o.possible_duplicate_of && !o.duplicate_of && relName(o.possible_duplicate_of)
      ? card({ title: t('offers.possible_duplicate'), children: [h('p', {}, t('offers.detail.similar_to'), ' ', h('a', { href: href(`/offers/detail?id=${o.possible_duplicate_of}`) }, relName(o.possible_duplicate_of)))] }) : null;

    const infos = card({ title: t('offers.detail.summary_title'), children: [
      o.summary ? h('p', { lang: o.summary_lang || null }, o.summary) : null,
      h('dl', { class: 'dl' },
        row(t('field.location'), locationText(o)), row(t('field.work_mode'), o.work_mode ? lbl(WORK_MODE, o.work_mode) : null),
        row(t('field.contract'), lbl(CONTRACT, o.contract_type)), row(t('field.experience'), experienceText(o)),
        row(t('field.salary'), salaryText(o)), row(t('offers.detail.salary_note'), o.salary_note),
        row(t('field.deadline'), fmtDate(o.deadline_at)), row(t('field.posted'), fmtDate(o.posted_at)),
        row(t('filter.role'), o.role_family ? lbl(ROLE, o.role_family) : null), row(t('filter.sector'), o.sector ? lbl(SECTOR, o.sector) : null),
        row(t('field.travel'), o.travel_level ? lbl(TRAVEL, o.travel_level) : null),
        row(t('offers.detail.open_state'), `${lbl(OPEN_STATE, o.open_state)}${o.last_verified_at ? ` · ${t('offers.last_verified', { date: fmtDate(o.last_verified_at) })}` : ''}`)),
      o.notes ? h('p', {}, o.notes) : null,
    ] });

    const desc = o.description_original
      ? card({ title: t('offers.detail.description_title'), children: [h('p', { class: 'field__hint' }, t('offers.original_language')), h('div', { class: 'desc', lang: o.offer_lang || null, 'data-testid': 'description' }, o.description_original)] }) : null;

    const primaryNote = ` · ${t('offers.detail.primary')}`;
    const srcs = card({ title: t('offers.detail.sources_title'), children: [
      sources.length ? h('ul', { class: 'srcs' }, sources.map((s) => {
        const u = safeUrl(s.url);
        return h('li', { class: 'srcs__item', 'data-source': s.source_kind },
          h('strong', {}, sourceName(s), s.is_primary ? h('span', { class: 'muted' }, primaryNote) : null),
          h('span', { class: 'muted' }, t('offers.detail.seen', { first: fmtDateTime(s.first_seen_at) ?? '—', last: fmtDateTime(s.last_seen_at) ?? '—' })),
          u ? h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, t('offers.detail.open_source')) : null);
      })) : h('p', { class: 'muted' }, t('offers.detail.no_sources')),
    ] });

    // étape 11c : vérification de l'annonce (état, preuve, historique, « Revérifier maintenant », « Restaurer », lien manquant)
    return [head, verifyCard(o.id, { onChanged: reload }), excl, dupHint, scoreCard(o), languageCard(o), infos, desc, srcs].filter(Boolean);
  }

  return load();
}
