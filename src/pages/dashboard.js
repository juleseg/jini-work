// Tableau de bord : effectifs, taux, entonnoir, semaines et répartitions lus dans les vues v_stats_* (étape 09).
// Honnêteté statistique : la base ne renvoie un pourcentage ou une moyenne qu'à partir de min_observations (5) ;
// en dessous, l'écran affiche l'effectif réel et « trop tôt pour conclure ». Aucun calcul ici, aucune courbe de tendance.
// Chaque graphique est une liste de barres avec la valeur en texte, suivie du même contenu en tableau.
import { h } from '../dom.js';
import { get as getPref, set as setPref } from '../ui/store.js';
import { exportDataset } from '../ui/exports.js';
import { t, formatNumber } from '../i18n.js';
import { href } from '../router.js';
import { card } from '../components/card.js';
import { badge } from '../components/badge.js';
import { loadingState, emptyState, errorState } from '../components/states.js';
import { describeError, reportError } from '../supabase.js';
import { loadStats } from '../stats/api.js';
import { lbl, SECTOR, SOURCE, CHANNEL } from '../offers/labels.js';
import { fmtDate } from '../offers/format.js';

const RISK = { low: 'risk.low', medium: 'risk.medium', high: 'risk.high', blocking: 'risk.blocking', unknown: 'risk.unknown' };
const GRADE = { A: 'score.grade.A', B: 'score.grade.B', C: 'score.grade.C', D: 'score.grade.D', unknown: 'field.unknown' };
const BAND = { '90-100': 'dash.band.b90', '75-89': 'dash.band.b75', '60-74': 'dash.band.b60', '0-59': 'dash.band.b0', unknown: 'field.unknown' };
const UNKNOWN = { unknown: 'field.unknown' };
const DIMENSIONS = [
  ['sector', 'dash.by_sector', { ...SECTOR, ...UNKNOWN }], ['source', 'dash.by_source', { ...SOURCE, ...UNKNOWN }],
  ['channel', 'dash.by_channel', { ...CHANNEL, ...UNKNOWN }], ['grade', 'dash.by_grade', GRADE], ['lang_risk', 'dash.by_lang_risk', RISK],
];
const FUNNEL = [
  ['offers_spotted', 'dash.funnel_step.spotted'], ['in_pipeline', 'dash.funnel_step.pipeline'], ['applied', 'dash.funnel_step.applied'],
  ['responses', 'dash.funnel_step.responses'], ['interviews', 'dash.funnel_step.interviews'], ['offers_received', 'dash.funnel_step.offers'],
];
const num = (n) => formatNumber(n ?? 0);
const pct = (v) => t('dash.pct', { value: formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
const days = (v) => t('dash.days', { value: formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
const tooEarly = () => h('span', { class: 'stat__early', 'data-early': 'true' }, t('dash.too_early'));

/** Liste de barres : libellé, barre (progress) et valeur en texte. Jamais la couleur seule. */
function bars(rows, { max, testid }) {
  return h('ul', { class: 'bars stat__bars', 'data-testid': testid }, rows.map((r) => h('li', { class: 'bars__item', 'data-key': r.key },
    h('span', {}, r.label),
    h('progress', { class: 'bar', max: Math.max(1, max), value: r.value, 'aria-label': r.label }),
    h('span', { class: 'bars__val' }, r.text ?? num(r.value)))));
}

/** Tableau de données équivalent (replié par défaut quand il double une liste de barres).
 *  Sur petit écran, chaque ligne devient un bloc « libellé : valeur » (data-label), sans défilement horizontal. */
function dataTable({ caption, head, rows, open = false, testid }) {
  const table = h('div', { class: 'gtable-wrap' }, h('table', { class: 'gtable gtable--stack', 'data-testid': testid },
    h('caption', { class: 'sr-only' }, caption),
    h('thead', {}, h('tr', {}, head.map((x) => h('th', { scope: 'col' }, x)))),
    h('tbody', {}, rows.map((r) => h('tr', { 'data-key': r.key }, r.cells.map((c, i) => (i === 0 ? h('th', { scope: 'row' }, c) : h('td', { 'data-label': head[i] }, c))))))));
  return open ? table : h('details', { class: 'stat__details' }, h('summary', {}, t('dash.data_table')), table);
}

function tile(key, label, value, sub) {
  return h('div', { class: 'stat', 'data-stat': key }, h('span', { class: 'stat__label' }, label), h('strong', { class: 'stat__value' }, value), sub ? h('span', { class: 'muted stat__sub' }, sub) : null);
}

function keyFigures(o) {
  return card({ title: t('dash.key_figures'), class: 'dash__kpis', children: [h('div', { class: 'stats' },
    tile('applied', t('dash.applied'), num(o.applied), t('dash.in_pipeline', { count: num(o.in_pipeline) })),
    tile('response_rate', t('dash.response_rate'), o.rates_enough ? pct(o.response_rate_pct) : tooEarly(),
      t('dash.rate_basis', { done: num(o.eligible_responses), total: num(o.eligible) })),
    tile('interview_rate', t('dash.interview_rate'), o.rates_enough ? pct(o.interview_rate_pct) : tooEarly(),
      t('dash.rate_basis_interviews', { done: num(o.eligible_interviews), total: num(o.eligible) })),
    tile('reply_delay', t('dash.reply_delay'), o.reply_enough ? days(o.reply_avg_days) : tooEarly(),
      o.reply_enough ? t('dash.reply_basis_median', { count: num(o.reply_n), median: days(o.reply_median_days) }) : t('dash.reply_basis', { count: num(o.reply_n) })),
    tile('follow_ups', t('dash.follow_ups'), num(o.follow_ups_total),
      t('dash.follow_ups_split', { apps: num(o.follow_ups_applications), contacts: num(o.follow_ups_contacts) })),
    tile('goals', t('dash.goals_reached'), t('dash.goals_value', { done: num(o.weeks_goal_reached), total: num(o.weeks_with_goal) }),
      t('dash.goals_basis', { weeks: num(o.weeks_tracked) })),
  ), h('p', { class: 'muted' }, t('dash.response_rate_note'))] });
}

function funnelCard(o) {
  const rows = FUNNEL.map(([k, key]) => ({ key: k, label: t(key), value: o[k] ?? 0 }));
  return card({ title: t('dash.funnel'), class: 'dash__funnel', children: [
    h('p', { class: 'muted' }, t('dash.funnel_note')),
    bars(rows, { max: Math.max(...rows.map((r) => r.value)), testid: 'funnel' }),
    dataTable({ caption: t('dash.funnel'), head: [t('dash.col.step'), t('dash.col.count')], rows: rows.map((r) => ({ key: r.key, cells: [r.label, num(r.value)] })), testid: 'funnel-table' })] });
}

// Étape 13 : période affichée (4, 8 ou 12 dernières semaines de la vue) et comparaison semaine à semaine avec la
// période précédente. Aucune somme ni moyenne n'est calculée ici : on montre les effectifs de la base côte à côte.
let compare = false;
function compareTable(weeks, period) {
  const cur = weeks.slice(-period); const prev = weeks.slice(-2 * period, -period);
  return h('div', { class: 'otable-wrap' }, h('table', { class: 'dtable', 'data-testid': 'compare-table' },
    h('caption', {}, t('ui.dash.compare_caption', { weeks: num(period) })),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('ui.dash.col_rank')), h('th', { scope: 'col' }, t('ui.dash.col_current')), h('th', { scope: 'col' }, t('ui.dash.col_previous')))),
    h('tbody', {}, cur.map((w, i) => h('tr', {}, h('th', { scope: 'row' }, t('ui.dash.week_n', { n: num(i + 1) })),
      h('td', {}, t('ui.dash.cell', { count: num(w.applications ?? 0), date: fmtDate(w.week_start) })),
      h('td', {}, prev[i] ? t('ui.dash.cell', { count: num(prev[i].applications ?? 0), date: fmtDate(prev[i].week_start) }) : '—'))))));
}
function weeksCard(o, allWeeks) {
  const period = getPref('dashboardWeeks');
  const weeks = allWeeks.slice(-period);
  const rows = weeks.map((w) => ({ key: w.week_start, label: t('goals.week_of', { date: fmtDate(w.week_start) }), value: w.applications ?? 0 }));
  const goal = (w) => (!w.goal_recorded ? t('dash.goal_none') : w.reached_applications ? t('dash.goal_reached', { target: num(w.target_applications) }) : t('dash.goal_missed', { target: num(w.target_applications) }));
  return card({ title: t('dash.per_week'), class: 'dash__weeks', children: [
    o.trend_enough ? null : h('p', { class: 'notice notice--info', 'data-testid': 'trend-early' }, t('dash.trend_early', { count: num(o.weeks_with_applications) })),
    bars(rows, { max: Math.max(...rows.map((r) => r.value), 1), testid: 'weeks' }),
    dataTable({ caption: t('dash.per_week'), head: [t('dash.col.week'), t('dash.col.applications'), t('dash.col.responses'), t('dash.col.follow_ups'), t('dash.col.goal')],
      rows: weeks.map((w) => ({ key: w.week_start, cells: [t('goals.week_of', { date: fmtDate(w.week_start) }), num(w.applications), num(w.responses), num(w.follow_ups), goal(w)] })), testid: 'weeks-table' }),
    compare && period * 2 <= allWeeks.length ? compareTable(allWeeks, period) : null,
    h('a', { href: href('/goals') }, t('goals.open'))] });
}

/** Répartition : le tableau porte à la fois la barre (effectif) et les valeurs ; il est donc toujours affiché. */
function breakdownTable(rows, map, title, testid) {
  const max = Math.max(...rows.map((r) => r.applied), 1);
  return dataTable({ caption: title, open: true, testid,
    head: [t('dash.col.category'), t('dash.col.applications'), t('dash.col.eligible'), t('dash.col.responses'), t('dash.col.interviews'), t('dash.col.response_rate')],
    rows: rows.map((r) => ({ key: r.value, cells: [lbl(map, r.value),
      h('span', { class: 'stat__cellbar' }, h('progress', { class: 'bar', max, value: r.applied, 'aria-hidden': 'true' }), h('span', {}, num(r.applied))),
      num(r.eligible), num(r.responses), num(r.interviews), r.enough ? pct(r.response_rate_pct) : tooEarly()] })) });
}

function breakdownCard([dim, titleKey, map], all) {
  const rows = all.filter((r) => r.dimension === dim);
  return card({ title: t(titleKey), class: 'dash__breakdown', children: [rows.length ? breakdownTable(rows, map, t(titleKey), `breakdown-${dim}`) : h('p', { class: 'muted', 'data-testid': `breakdown-${dim}-empty` }, t('dash.no_data'))] });
}

/** Étape 13b : par étiquette (table tags). Une candidature compte pour une étiquette posée sur elle ou sur son offre (D80).
 *  Effectifs et pourcentages viennent de v_stats_tags (pourcentage seulement à partir du seuil, D44). */
function tagsCard(rows) {
  if (!rows?.length) return null;
  const max = Math.max(...rows.map((r) => r.applied), 1);
  return card({ title: t('ui.tags.stats_title'), class: 'dash__breakdown', children: [
    h('p', { class: 'muted' }, t('ui.tags.stats_hint')),
    dataTable({ caption: t('ui.tags.stats_title'), open: true, testid: 'breakdown-tags',
      head: [t('ui.tags.name'), t('ui.tags.col_offers'), t('ui.tags.col_tracked'), t('dash.col.applications'), t('dash.col.eligible'), t('dash.col.responses'), t('dash.col.interviews'), t('dash.col.response_rate')],
      rows: rows.map((r) => ({ key: r.tag_id, cells: [`#${r.name}`, num(r.offers), num(r.tracked),
        h('span', { class: 'stat__cellbar' }, h('progress', { class: 'bar', max, value: r.applied, 'aria-hidden': 'true' }), h('span', {}, num(r.applied))),
        num(r.eligible), num(r.responses), num(r.interviews), r.enough ? pct(r.response_rate_pct) : tooEarly()] })) })] });
}

function scoreCard(o, all) {
  const rows = all.filter((r) => r.dimension === 'score_band');
  return card({ title: t('dash.score_vs_reply'), class: 'dash__score', children: [
    h('p', { 'data-testid': 'score-compare' }, o.score_enough
      ? t('dash.score_compare', { yes: formatNumber(o.score_avg_responded), no: formatNumber(o.score_avg_no_response), n_yes: num(o.score_n_responded), n_no: num(o.score_n_no_response) })
      : [tooEarly(), ' ', t('dash.score_basis', { n_yes: num(o.score_n_responded), n_no: num(o.score_n_no_response), min: num(o.min_observations) })]),
    rows.length ? breakdownTable(rows, BAND, t('dash.by_score_band'), 'breakdown-score_band') : h('p', { class: 'muted' }, t('dash.no_data'))] });
}

export function renderDashboard(body, ctx) {
  const box = h('div', { class: 'stack' });
  let last = null;
  // barre d'outils : période, comparaison, exportations (aucun appel tant qu'on ne clique pas)
  const period = h('select', { class: 'field__input', id: 'dash-period', 'data-dash': 'period' }, [4, 8, 12].map((n) => h('option', { value: String(n), selected: getPref('dashboardWeeks') === n }, t('ui.dash.last_weeks', { weeks: n }))));
  const cmp = h('input', { type: 'checkbox', id: 'dash-compare', 'data-dash': 'compare', checked: compare });
  const paintCmp = () => { cmp.disabled = getPref('dashboardWeeks') > 6; if (cmp.disabled) { cmp.checked = false; compare = false; } };
  period.addEventListener('change', () => { setPref({ dashboardWeeks: Number(period.value) }); paintCmp(); repaint(); });
  cmp.addEventListener('change', () => { compare = cmp.checked; repaint(); });
  paintCmp();
  const exp = (name, fmt) => { const b = h('button', { type: 'button', class: 'btn btn--secondary btn--sm', 'data-export': `${name}:${fmt}` }, t(fmt === 'json' ? 'ui.export.json_of' : 'ui.export.csv_of', { what: t(`ui.export.ds.${name}`) }));
    b.addEventListener('click', async () => { try { await exportDataset(name, fmt); } catch (err) { reportError(err); } }); return b; };
  const printBtn = h('button', { type: 'button', class: 'btn btn--ghost btn--sm', 'data-action': 'print' }, t('ui.export.print'));
  printBtn.addEventListener('click', () => window.print());
  const tools = h('details', { class: 'card dash__tools', 'data-testid': 'dash-tools' }, h('summary', { class: 'offers__summary' }, t('ui.dash.tools')),
    h('div', { class: 'card__body' },
      h('div', { class: 'offers__grid' }, h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'dash-period' }, t('ui.dash.period')), period),
        h('label', { class: 'choice choice--compact', for: 'dash-compare' }, cmp, h('span', {}, t('ui.dash.compare')))),
      h('p', { class: 'field__hint' }, t('ui.dash.compare_hint')),
      h('div', { class: 'row' }, exp('stats_weekly', 'csv'), exp('stats_breakdown', 'csv'), exp('stats_tags', 'csv'), exp('stats_weekly', 'json'), printBtn)));
  function repaint() { if (last && ctx.isCurrent()) paintData(last); }
  function paintData({ overview: o, weeks, breakdown, tags }) {
    box.replaceChildren(...[
      h('p', { class: 'notice notice--info', 'data-testid': 'honesty' }, t('dash.honesty', { min: num(o.min_observations) })),
      o.applied === 0 ? h('p', { class: 'notice', 'data-testid': 'no-applications' }, badge(t('dash.no_applications_badge'), 'neutral'), ' ', t('dash.no_applications')) : null,
      keyFigures(o), funnelCard(o), weeksCard(o, weeks),
      ...DIMENSIONS.map((d) => breakdownCard(d, breakdown)),
      scoreCard(o, breakdown), tagsCard(tags)].filter(Boolean));
  }

  async function load() {
    box.replaceChildren(loadingState());
    try {
      const { overview: o, weeks, breakdown, tags } = await loadStats();
      if (!ctx.isCurrent()) return;
      if (!o) { box.replaceChildren(emptyState({ title: t('dash.empty_title'), text: t('dash.empty_text'), action: h('a', { class: 'btn btn--secondary', href: href('/offers') }, t('nav.offers')) })); return; }
      last = { overview: o, weeks, breakdown, tags };
      paintData(last);
    } catch (err) {
      if (!ctx.isCurrent()) return;
      const info = describeError(err);
      if (info.kind === 'session') { reportError(err); return; }
      box.replaceChildren(errorState({ info, onRetry: load }));
    }
  }

  body.append(tools, box);
  return load();
}
