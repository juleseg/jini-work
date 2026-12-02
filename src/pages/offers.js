// Liste des offres : tableau (ordinateur) / cartes (téléphone), filtres mémorisés, tri, pagination 50, panneau LinkedIn.
import { h } from '../dom.js';
import { t, formatNumber } from '../i18n.js';
import { href, currentQuery } from '../router.js';
import { card } from '../components/card.js';
import { button } from '../components/button.js';
import { badge, priorityBadge, languageRiskBadge } from '../components/badge.js';
import { loadingState, emptyState, errorState } from '../components/states.js';
import { selectField, checkGroup } from '../components/form.js';
import { describeError, reportError } from '../supabase.js';
import { listOffers, loadAlerts, loadOfferSettings } from '../offers/api.js';
import { VSTATES, PAGE_SIZE, GRADES, RISKS, CONTRACT_FILTERS, ZONE_GROUPS, STATUSES, SORTS, SECTORS, SOURCES, loadFilters, saveFilters, defaults, activeCount, sanitize } from '../offers/filters.js';
import { lbl, CONTRACT, SECTOR, SOURCE, TRIAGE, EXCLUSION, ZONE } from '../offers/labels.js';
import { salaryText, locationText, fmtDate } from '../offers/format.js';
import { DEFAULT_SEARCHES, normalizeSearches, buildLinkedinUrl } from '../offers/linkedin.js';
import { displayPanel, bulkBar, listPrefs, groupLabel } from '../offers/listopts.js';
import { tagsOf, loadTagIndex, allTags } from '../tags/api.js';
import { verifyBadges, STATE_KEYS } from '../offers/verify.js';
import { statesFor } from '../offers/verify-api.js';

const SORT_LABELS = { score: 'offers.sort.score', deadline: 'offers.sort.deadline', newest: 'offers.sort.newest' };
const ZONE_LABELS = { idf: 'zone.idf', big_city: 'zone.big_city', field_france: 'zone.field_france', remote: 'zonegroup.remote' };
const COLS = ['offers.col.score', 'offers.col.offer', 'offers.col.location', 'offers.col.contract', 'offers.col.risk', 'offers.col.salary', 'offers.col.source', 'offers.col.deadline'];
const FRENCH_MODE = { tolerant: 'offers.french_mode.tolerant', strict: 'offers.french_mode.strict' };

function alertText(a) {
  if (!a) return null;
  if (a.alert_kind === 'reverify') return t('deadline.reverify');
  if (a.alert_kind === 'may_close') return t('deadline.may_close');
  if (a.days_left <= 0) return t('deadline.today');
  if (a.days_left === 1) return t('deadline.tomorrow');
  return t('deadline.days_left', { days: a.days_left });
}

function offerRow(o, alert, sel, v) {
  const sources = Number(o.source_count ?? 0);
  const closed = o.triage === 'excluded' || o.triage === 'ignored';
  // étape 11c (D98) : « à revérifier » / « peut être fermée » de v_offer_alerts (règle de l'étape 04) remplacés par les badges de
  // vérification quand la base fournit l'état de l'offre ; les alertes de date limite restent
  const alertLabel = alertText(v && ['reverify', 'may_close'].includes(alert?.alert_kind) ? null : alert);
  const dl = fmtDate(o.deadline_at);
  return h('tr', { class: 'otable__row', 'data-offer-row': '', 'data-id': o.id },
    h('td', { class: 'otable__score', 'data-label': t('score.label') },
      o.grade ? priorityBadge(o.grade) : null, h('span', { class: 'otable__num' }, o.score != null ? String(o.score) : '—')),
    h('td', { class: 'otable__main' }, h('div', { class: 'otable__stack' },
      sel ? sel.box(o) : null,
      h('a', { class: 'otable__title', href: href(`/offers/detail?id=${o.id}`), lang: o.offer_lang || null }, o.title),
      h('span', { class: 'otable__company' }, o.company),
      h('span', { class: 'otable__flags' },
        o.triage && o.triage !== 'new' ? badge(lbl(TRIAGE, o.triage), 'neutral') : null,
        closed && o.exclusion_reason ? badge(lbl(EXCLUSION, o.exclusion_reason), 'neutral') : null,
        o.possible_duplicate_of ? badge(t('offers.possible_duplicate'), 'medium') : null,
        o.reposted_from ? badge(t('offers.reposted'), 'neutral') : null,
        verifyBadges(v), // étape 11c : état de vérification calculé par la base
        ...tagsOf('offer', o.id).map((g) => h('span', { class: 'tag', 'data-tag': g }, `#${g}`))))),
    h('td', { class: 'otable__cell', 'data-col': 'location', 'data-label': t('offers.col.location') }, locationText(o)),
    h('td', { class: 'otable__cell', 'data-col': 'contract', 'data-label': t('offers.col.contract') }, lbl(CONTRACT, o.contract_type)),
    h('td', { class: 'otable__cell', 'data-col': 'risk' }, o.lang_risk ? languageRiskBadge(o.lang_risk) : '—'),
    h('td', { class: 'otable__cell otable__salary', 'data-col': 'salary', 'data-label': t('offers.col.salary') }, salaryText(o) ?? '—'),
    h('td', { class: 'otable__cell', 'data-col': 'source', 'data-label': t('offers.col.source') },
      o.primary_source_kind ? lbl(SOURCE, o.primary_source_kind) : '—',
      sources > 1 ? h('span', { class: 'muted otable__more' }, ` · ${t('offers.seen_on', { count: sources })}`) : null),
    h('td', { class: 'otable__cell', 'data-col': 'deadline', 'data-label': t('offers.col.deadline') }, dl ?? '—',
      alertLabel ? h('span', { class: 'otable__alert' }, alertLabel) : null));
}

const COL_IDS = [null, null, 'location', 'contract', 'risk', 'salary', 'source', 'deadline'];
function offersTable(rows, alerts, sel, verify = {}) {
  const lp = listPrefs();
  let body = rows.map((r) => offerRow(r, alerts[r.id], sel, verify[r.id]));
  if (lp.group) { // regroupement : intertitres sur la page affichée, ordre de la base conservé dans chaque groupe
    const groups = new Map();
    rows.forEach((r, i) => { const k = groupLabel(lp.group, r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(body[i]); });
    body = [...groups].flatMap(([label, trs]) => [h('tr', { class: 'otable__group', 'data-group': label }, h('th', { colspan: 8, scope: 'colgroup' }, [label, ' (', String(trs.length), ')'])), ...trs]);
  }
  return h('div', { class: 'otable-wrap' }, h('table', { class: 'otable', 'data-hide': lp.hidden.join(' ') || null },
    h('caption', { class: 'sr-only' }, t('offers.title')),
    h('thead', {}, h('tr', {}, COLS.map((k, i) => h('th', { scope: 'col', 'data-col': COL_IDS[i] }, t(k))))),
    h('tbody', {}, body)));
}

function linkedinPanel(searches) {
  const list = searches.map((s) => h('li', { class: 'lk__item' },
    h('span', { class: 'lk__name' }, s.label ?? t(s.labelKey)),
    h('span', { class: 'row' },
      ['24h', 'week'].map((p) => h('a', { class: 'btn btn--secondary btn--sm', href: buildLinkedinUrl(s, p), target: '_blank', rel: 'noopener noreferrer', 'data-lk': `${s.id}:${p}` },
        p === '24h' ? t('linkedin.period.24h') : t('linkedin.period.week'))))));
  return [h('p', { class: 'muted' }, t('linkedin.why')), h('ul', { class: 'lk' }, list), h('p', { class: 'field__hint' }, t('linkedin.paste_back'))];
}

export function renderOffers(body, ctx) {
  let f = loadFilters();
  const wantTag = currentQuery().get('tag'); // lien direct depuis la palette : #/offers?tag=<nom>
  if (wantTag !== null) { f = sanitize({ ...f, tag: wantTag }); saveFilters(f); history.replaceState(null, '', '#/offers'); }
  // étape 11c : lien du widget « Annonces à revérifier » (#/offers?verify=<état>) → liste par défaut filtrée sur cet état
  const wantVerify = currentQuery().get('verify');
  if (wantVerify !== null) { f = sanitize({ ...defaults(), verify: wantVerify }); history.replaceState(null, '', '#/offers'); } // non mémorisé : vos filtres restent
  let seq = 0;
  let cfg = null;
  const results = h('div', { class: 'offers__results', 'aria-live': 'polite' });
  const panelBox = h('div', {});
  const chip = h('span', { class: 'muted offers__chip' });
  const lkBox = h('div', { class: 'card__body' }, linkedinPanel(DEFAULT_SEARCHES));
  const persist = () => { f.page = 0; saveFilters(f); refresh(); };
  // étape 13 : sélection multiple (mode activé depuis « Affichage »), lignes de la page courante
  const selected = new Set(); let selecting = false; let lastRows = []; let lastAlerts = {}; let lastCount = 0; let lastVerify = {}; let lastVerifyError = false;
  const rowsById = {};
  const sel = {
    box: (o) => {
      const cb = h('input', { type: 'checkbox', class: 'otable__check', 'aria-label': t('ui.bulk.select_one', { title: o.title }), 'data-select': o.id, checked: selected.has(o.id) });
      cb.addEventListener('change', () => { if (cb.checked) selected.add(o.id); else selected.delete(o.id); bulk.paint(); });
      return h('label', { class: 'otable__checkwrap' }, cb);
    },
  };
  const bulk = bulkBar(() => [...selected], rowsById, { onDone: (k) => (k === 'query' ? refresh() : paintResults()), clear: () => { selected.clear(); results.querySelectorAll('[data-select]').forEach((c) => { c.checked = false; }); } });
  const bulkBox = h('div', { hidden: true }, bulk.root);
  const display = displayPanel(f, {
    getFilters: () => f,
    applyFilters: (v) => { f = { ...sanitize(v), page: 0 }; saveFilters(f); panelBox.replaceChildren(buildPanel()); refresh(); },
    onChange: (kind) => {
      if (kind === 'query') { f.page = 0; saveFilters(f); refresh(); return; }
      if (kind === 'select-on' || kind === 'select-off') { selecting = kind === 'select-on'; if (!selecting) selected.clear(); bulkBox.hidden = !selecting; bulk.paint(); }
      paintResults();
    },
  });
  function paintResults() {
    if (!lastRows.length) return;
    results.replaceChildren(h('div', {}, verifyNotice(), h('p', { class: 'offers__count', 'data-testid': 'count' }, t('offers.count', { count: formatNumber(lastCount) })), offersTable(lastRows, lastAlerts, selecting ? sel : null, lastVerify), pagination(lastCount)));
  }

  const verifyNotice = () => (lastVerifyError ? h('p', { class: 'field__hint', 'data-testid': 'verify-unavailable' }, t(lastVerifyError === 'too_many' ? 'ui.verify.too_many' : 'ui.verify.unavailable')) : null);

  function buildPanel() {
    const q = h('input', { type: 'search', class: 'field__input', id: 'offers-q', value: f.q, 'aria-label': t('offers.search'), placeholder: t('offers.search'), maxlength: 100, autocomplete: 'off' });
    let timer;
    q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { f.q = q.value; persist(); }, 300); });
    const sort = selectField({ label: t('offers.sort.label'), value: f.sort, options: SORTS.map((s) => ({ value: s, label: t(SORT_LABELS[s]) })), onChange: (v) => { f.sort = v; persist(); } });
    const sector = selectField({ label: t('filter.sector'), value: f.sector, options: [{ value: '', label: t('filter.any') }, ...SECTORS.map((s) => ({ value: s, label: lbl(SECTOR, s) }))], onChange: (v) => { f.sector = v; persist(); } });
    const source = selectField({ label: t('filter.source'), value: f.source, options: [{ value: '', label: t('filter.any') }, ...SOURCES.map((s) => ({ value: s, label: lbl(SOURCE, s) }))], onChange: (v) => { f.source = v; persist(); } });
    const tagNames = [...new Set([...allTags(), ...(f.tag ? [f.tag] : [])])].sort();
    const tag = selectField({ label: t('ui.tags.filter'), value: f.tag, options: [{ value: '', label: t('filter.any') }, ...tagNames.map((x) => ({ value: x, label: `#${x}` }))], onChange: (v) => { f.tag = v; persist(); } });
    tag.select.dataset.filter = 'tag';
    const grades = checkGroup({ legend: t('filter.grade'), values: f.grades, options: GRADES.map((g) => ({ value: g, label: g })), onChange: (v) => { f.grades = v; persist(); } });
    const risks = checkGroup({ legend: t('filter.lang_risk'), values: f.risks, options: RISKS.map((r) => ({ value: r, label: t({ low: 'risk.low', medium: 'risk.medium', high: 'risk.high', blocking: 'risk.blocking' }[r]) })), onChange: (v) => { f.risks = v; persist(); } });
    const contracts = checkGroup({ legend: t('filter.contract'), values: f.contracts, options: CONTRACT_FILTERS.map((c) => ({ value: c, label: lbl(CONTRACT, c) })), onChange: (v) => { f.contracts = v; persist(); } });
    const zones = checkGroup({ legend: t('filter.zone'), values: f.zones, options: Object.keys(ZONE_GROUPS).map((z) => ({ value: z, label: t(ZONE_LABELS[z]) })), onChange: (v) => { f.zones = v; persist(); } });
    const statuses = checkGroup({ legend: t('filter.status'), values: f.statuses, options: STATUSES.map((s) => ({ value: s, label: lbl(TRIAGE, s) })), onChange: (v) => { f.statuses = v; persist(); } });
    // étape 11c : vérification des annonces (états lus dans v_offer_verification)
    const vstate = selectField({ label: t('ui.verify.filter'), value: f.verify, options: [{ value: '', label: t('filter.any') }, ...VSTATES.map((x) => ({ value: x, label: t(x === 'closed_since' ? 'ui.verify.filter_closed_since' : STATE_KEYS[x]) }))], onChange: (v) => { f.verify = v; persist(); } });
    vstate.select.dataset.filter = 'verify';
    const vopts = checkGroup({ legend: t('ui.verify.title'), values: [f.hideStale ? 'stale' : null, f.showClosed ? 'closed' : null].filter(Boolean),
      options: [{ value: 'stale', label: t('ui.verify.hide_stale') }, { value: 'closed', label: t('ui.verify.show_closed') }], onChange: (v) => { f.hideStale = v.includes('stale'); f.showClosed = v.includes('closed'); persist(); } });
    vopts.root.dataset.filter = 'verify-opts';
    const closing = checkGroup({ legend: t('filter.deadline_group'), values: f.closingSoon ? ['soon'] : [], options: [{ value: 'soon', label: t('filter.deadline_soon') }], onChange: (v) => { f.closingSoon = v.includes('soon'); persist(); } });
    const n = activeCount(f);
    const reset = button({ label: t('action.reset_filters'), variant: 'secondary', size: 'sm', onClick: () => { f = defaults(); saveFilters(f); panelBox.replaceChildren(buildPanel()); refresh(); } });
    return h('details', { class: 'card offers__filters', open: window.matchMedia('(min-width: 1100px)').matches },
      h('summary', { class: 'offers__summary' }, t('action.filter'), n ? h('span', { class: 'badge badge--success' }, String(n)) : null),
      h('div', { class: 'card__body' },
        h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'offers-q' }, t('offers.search')), q),
        h('div', { class: 'offers__grid' }, sort.root, sector.root, source.root, tag.root, vstate.root),
        h('div', { class: 'offers__grid' }, grades.root, risks.root, contracts.root, zones.root, statuses.root, closing.root, vopts.root),
        h('div', { class: 'row' }, reset)));
  }

  function pagination(count) {
    const pages = Math.max(1, Math.ceil(count / (f.pageSize || PAGE_SIZE)));
    const go = (p) => { f.page = p; refresh(); window.scrollTo?.({ top: 0 }); };
    return h('nav', { class: 'pager', 'aria-label': t('offers.pagination') },
      button({ label: t('offers.prev'), variant: 'secondary', size: 'sm', disabled: f.page <= 0, onClick: () => go(f.page - 1), extra: { 'data-pager': 'prev' } }),
      h('span', { class: 'pager__info', 'data-pager': 'info' }, t('offers.page', { page: f.page + 1, pages })),
      button({ label: t('offers.next'), variant: 'secondary', size: 'sm', disabled: f.page + 1 >= pages, onClick: () => go(f.page + 1), extra: { 'data-pager': 'next' } }));
  }

  async function refresh() {
    const mine = ++seq;
    results.replaceChildren(loadingState());
    try {
      const [{ rows, count, verifyError }] = await Promise.all([listOffers(f), loadTagIndex()]);
      if (mine !== seq || !ctx.isCurrent()) return;
      if (!rows.length && f.page > 0 && count > 0) { f.page = 0; return refresh(); }
      let vErr = verifyError;
      const [alerts, verify] = await Promise.all([loadAlerts(rows.map((r) => r.id)), statesFor(rows.map((r) => r.id)).catch(() => { vErr ||= 'unavailable'; return {}; })]);
      if (mine !== seq || !ctx.isCurrent()) return;
      results.dataset.count = String(count);
      lastRows = rows; lastAlerts = alerts; lastCount = count; lastVerify = verify; lastVerifyError = vErr; rows.forEach((r) => { rowsById[r.id] = r; });
      if (rows.length) paintResults();
      else results.replaceChildren(verifyNotice() ?? '', emptyState({ title: t(f.verify ? 'ui.verify.empty' : 'offers.empty'), text: null }));
    } catch (err) {
      if (mine !== seq || !ctx.isCurrent()) return;
      const info = describeError(err);
      if (info.kind === 'session') { reportError(err); return; }
      results.replaceChildren(errorState({ info, onRetry: refresh }));
    }
  }

  body.append(
    h('div', { class: 'row offers__bar' },
      h('a', { class: 'btn btn--primary', href: href('/offers/add') }, t('offers.add_manual')),
      h('a', { class: 'btn btn--secondary', href: href('/offers/duplicates') }, t('offers.review_duplicates')),
      chip),
    h('details', { class: 'card offers__lk' }, h('summary', { class: 'offers__summary' }, t('linkedin.title')), lkBox),
    panelBox, display, bulkBox, results);
  panelBox.replaceChildren(buildPanel());
  loadTagIndex().then(() => { if (ctx.isCurrent() && allTags().length) panelBox.replaceChildren(buildPanel()); });
  // Réglages (filtre français, recherches LinkedIn) : lus en parallèle ; un échec n'empêche pas la liste.
  loadOfferSettings().then((s) => {
    if (!ctx.isCurrent()) return;
    cfg = s;
    chip.textContent = t('offers.french_filter', { mode: t(FRENCH_MODE[s.french_filter_mode] ?? FRENCH_MODE.tolerant) });
    const own = normalizeSearches(s.linkedin_searches);
    if (own.length) lkBox.replaceChildren(...linkedinPanel(own));
  }).catch(() => {});
  return refresh();
}
