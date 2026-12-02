// Suivi des candidatures : kanban sur ordinateur, liste groupée par statut sur téléphone (même contenu, mise en page CSS).
// La colonne de chaque candidature (dont « Relance à faire ») et les transitions possibles sont calculées par la base (v_pipeline).
import { h } from '../dom.js';
import { t, formatNumber } from '../i18n.js';
import { href } from '../router.js';
import { button } from '../components/button.js';
import { badge, priorityBadge } from '../components/badge.js';
import { loadingState, emptyState, errorState } from '../components/states.js';
import { describeError, reportError } from '../supabase.js';
import { listPipeline } from '../applications/api.js';
import * as act from '../applications/actions.js';
import { lbl, APP_STATUS, COLUMN, CHANNEL } from '../offers/labels.js';
import { fmtDate, fmtDateTime } from '../offers/format.js';
import { openModal } from '../components/modal.js';
import { selectField } from '../components/form.js';
import { showToast } from '../components/toast.js';
import { icon } from '../components/icons.js';
import { get as getPref, set as setPref } from '../ui/store.js';
import { tagsOf, loadTagIndex, allTags, idsWithTag } from '../tags/api.js';
import { getLang } from '../i18n.js';

const COLUMNS = ['follow_up_due', 'to_apply', 'applied', 'interview', 'offer', 'rejected', 'closed'];

/** Ligne « relance » d'une carte : en retard / aujourd'hui / date prévue. Valeurs lues dans la vue. */
export function followUpText(a) {
  if (!a.next_follow_up_at) return null;
  if (a.days_overdue > 0) return t('app.follow_up_overdue', { days: a.days_overdue, date: fmtDate(a.next_follow_up_at) });
  if (a.days_overdue === 0) return t('app.follow_up_today');
  return t('pipeline.follow_up_on', { date: fmtDate(a.next_follow_up_at) });
}

function moveSelect(a, reload) {
  const opts = a.allowed_next ?? [];
  if (!opts.length) return null;
  const id = `mv-${a.id}`;
  const sel = h('select', { id, class: 'field__input acard__move', 'data-move': a.id },
    h('option', { value: '' }, t('app.move_to_placeholder')),
    opts.map((s) => h('option', { value: s }, lbl(APP_STATUS, s))));
  sel.addEventListener('change', () => { const v = sel.value; sel.value = ''; if (v) act.changeStatus(a, v, { onDone: reload }); });
  return h('div', { class: 'acard__moveWrap' }, h('label', { class: 'sr-only', for: id }, t('app.move_to_label', { title: a.title })), sel);
}

/** Étiquettes d'une candidature (table tags, D64) : les siennes, puis celles de son offre (héritées, style distinct, D80). */
function appTags(a) {
  const own = tagsOf('app', a.id);
  const inherited = tagsOf('offer', a.offer_id).filter((g) => !own.includes(g));
  if (!own.length && !inherited.length) return null;
  return h('span', { class: 'otable__flags' },
    own.map((g) => h('span', { class: 'tag', 'data-tag': g }, `#${g}`)),
    inherited.map((g) => h('span', { class: 'tag tag--inherited', 'data-tag': g, title: t('ui.tags.from_offer') }, `#${g}`)));
}

function appCard(a, reload) {
  const fu = followUpText(a);
  const card = h('li', { class: `acard${a.needs_follow_up ? ' acard--due' : ''}`, 'data-app': a.id, 'data-status': a.status, draggable: a.allowed_next?.length ? 'true' : null },
    h('div', { class: 'acard__head' },
      a.grade ? priorityBadge(a.grade) : null,
      h('a', { class: 'acard__title', href: href(`/applications/detail?id=${a.id}`), lang: a.offer_lang || null }, a.title)),
    h('span', { class: 'acard__company' }, a.company),
    h('div', { class: 'acard__badges' },
      badge(lbl(APP_STATUS, a.status), a.is_closed ? 'neutral' : 'success'),
      a.channel ? h('span', { class: 'muted acard__meta' }, lbl(CHANNEL, a.channel)) : null),
    a.days_since_applied != null && a.status !== 'to_apply' ? h('span', { class: 'acard__meta' }, t('pipeline.days_since', { days: a.days_since_applied })) : null,
    fu ? h('span', { class: `acard__meta${a.needs_follow_up ? ' acard__due' : ''}`, 'data-testid': 'follow-up' }, fu) : null,
    a.next_interview_at ? h('span', { class: 'acard__meta' }, t('app.next_interview', { date: fmtDateTime(a.next_interview_at) })) : null,
    a.suggest_no_response ? h('span', { class: 'acard__meta acard__due' }, t('pipeline.suggest_no_response')) : null,
    h('div', { class: 'acard__actions' },
      a.needs_follow_up ? button({ label: t('pipeline.log_follow_up'), variant: 'primary', size: 'sm', onClick: () => act.followUpDone(a, { onDone: reload }), extra: { 'data-action': 'follow-up' } }) : null,
      moveSelect(a, reload)),
    appTags(a));
  // glisser-déposer (souris) ; au clavier, le menu « Déplacer vers… » fait la même chose
  card.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', a.id); e.dataTransfer.effectAllowed = 'move'; card.classList.add('is-dragging'); dragged = a; });
  card.addEventListener('dragend', () => { card.classList.remove('is-dragging'); dragged = null; });
  return card;
}

// Étape 13 : statuts proposés quand on dépose une carte dans une colonne. Seules les transitions permises par la base
// (allowed_next, lues dans v_pipeline) sont proposées ; s'il y en a plusieurs, on demande laquelle.
let dragged = null;
const DROP = { to_apply: (s) => s === 'to_apply', applied: (s) => s === 'applied', interview: (s) => s.startsWith('interview'), offer: (s) => ['offer', 'negotiation', 'accepted'].includes(s), rejected: (s) => s === 'rejected', closed: (s) => ['withdrawn', 'no_response', 'accepted'].includes(s) };
export function dropTargets(a, col) { const f = DROP[col]; return f ? (a.allowed_next ?? []).filter(f) : []; }
function onDrop(a, col, reload) {
  const opts = dropTargets(a, col);
  if (!opts.length) { showToast(t('ui.kanban.not_allowed', { column: t(COLUMN[col]) }), { kind: 'info' }); return; }
  if (opts.length === 1) { act.changeStatus(a, opts[0], { onDone: reload }); return; }
  const sel = selectField({ label: t('ui.kanban.which_status'), value: opts[0], options: opts.map((s) => ({ value: s, label: lbl(APP_STATUS, s) })) });
  openModal({ title: a.title, body: [sel.root], actions: [{ label: t('action.cancel'), variant: 'secondary', onClick: (c) => c() },
    { label: t('ui.kanban.move'), variant: 'primary', extra: { 'data-action': 'confirm-drop' }, onClick: (c) => { c(); act.changeStatus(a, sel.value, { onDone: reload }); } }] });
}

// ---------- vue liste (tri à la demande, valeurs de la vue) ----------
const LIST_COLS = [['title'.toString(), 'ui.plist.offer'], ['status', 'ui.plist.status'], ['applied_at', 'ui.plist.applied'], ['next_follow_up_at', 'ui.plist.follow_up'], ['next_interview_at', 'ui.plist.interview']];
let listSort = ['next_follow_up_at', 1];
function listView(rows, reload, repaint) {
  const [key, dir] = listSort;
  const sorted = [...rows].sort((x, y) => { const a = x[key]; const b = y[key]; if (a == null && b == null) return 0; if (a == null) return 1; if (b == null) return -1; return (a < b ? -1 : a > b ? 1 : 0) * dir; });
  return h('div', { class: 'otable-wrap' }, h('table', { class: 'plist', 'data-testid': 'pipeline-list' },
    h('caption', { class: 'sr-only' }, t('nav.applications')),
    h('thead', {}, h('tr', {}, LIST_COLS.map(([k, lk]) => {
      const b = h('button', { type: 'button', 'data-sort': k }, t(lk), k === key ? (dir > 0 ? '▲' : '▼') : '');
      b.addEventListener('click', () => { listSort = [k, k === key ? -dir : 1]; repaint(); });
      return h('th', { scope: 'col', 'aria-sort': k === key ? (dir > 0 ? 'ascending' : 'descending') : 'none' }, b);
    }), h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, t('ui.plist.actions'))))),
    h('tbody', {}, sorted.map((a) => h('tr', { 'data-app': a.id },
      h('th', { scope: 'row' }, h('a', { href: href(`/applications/detail?id=${a.id}`), lang: a.offer_lang || null }, a.title), h('div', { class: 'muted' }, a.company), appTags(a)),
      h('td', { 'data-label': t('ui.plist.status') }, badge(lbl(APP_STATUS, a.status), a.is_closed ? 'neutral' : 'success')),
      h('td', { 'data-label': t('ui.plist.applied') }, a.applied_at ? fmtDate(a.applied_at) : '—'),
      h('td', { 'data-label': t('ui.plist.follow_up') }, followUpText(a) ?? '—'),
      h('td', { 'data-label': t('ui.plist.interview') }, a.next_interview_at ? fmtDateTime(a.next_interview_at) : '—'),
      h('td', {}, moveSelect(a, reload)))))));
}

// ---------- vue calendrier (relances et entretiens, dates de la base) ----------
let calMonth = null;
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function calendarView(rows, repaint) {
  const today = new Date(); const todayKey = ymd(today);
  if (!calMonth) calMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const events = [];
  rows.forEach((a) => {
    if (a.is_closed) return;
    if (a.next_follow_up_at) events.push({ day: String(a.next_follow_up_at).slice(0, 10), kind: a.days_overdue > 0 ? 'late' : 'follow', a, label: t('ui.cal.follow_up', { title: a.title }) });
    if (a.next_interview_at) { const d = new Date(a.next_interview_at); events.push({ day: ymd(d), kind: 'interview', a, label: t('ui.cal.interview', { title: a.title, time: d.toLocaleTimeString(getLang() === 'fr' ? 'fr-FR' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) }) }); }
  });
  const byDay = events.reduce((m, e) => { (m[e.day] ??= []).push(e); return m; }, {});
  const first = new Date(calMonth); const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7)); // semaine du lundi
  const cells = []; for (let i = 0; i < 42; i++) { const d = new Date(start); d.setDate(start.getDate() + i); cells.push(d); }
  const locale = getLang() === 'fr' ? 'fr-FR' : 'en-GB';
  const title = calMonth.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  const nav = (n) => { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + n, 1); repaint(); };
  const prev = button({ label: t('ui.cal.prev'), variant: 'secondary', size: 'sm', onClick: () => nav(-1), extra: { 'data-cal': 'prev' } });
  const next = button({ label: t('ui.cal.next'), variant: 'secondary', size: 'sm', onClick: () => nav(1), extra: { 'data-cal': 'next' } });
  const now = button({ label: t('ui.cal.today'), variant: 'ghost', size: 'sm', onClick: () => { calMonth = null; repaint(); }, extra: { 'data-cal': 'today' } });
  const dows = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(locale, { weekday: 'short' }));
  const evLink = (e) => h('a', { class: `cal__ev cal__ev--${e.kind}`, href: href(`/applications/detail?id=${e.a.id}`), title: e.label, 'data-event': e.kind }, e.label);
  const monthEvents = events.filter((e) => e.day.startsWith(ymd(calMonth).slice(0, 7))).sort((x, y) => x.day.localeCompare(y.day));
  return h('div', { class: 'cal', 'data-testid': 'pipeline-calendar' },
    h('div', { class: 'cal__head' }, h('h2', { 'aria-live': 'polite', 'data-testid': 'cal-title' }, title), h('div', { class: 'row' }, prev, now, next)),
    h('div', { class: 'cal__grid', role: 'group', 'aria-label': title },
      ...dows.map((d) => h('div', { class: 'cal__dow' }, d)),
      ...cells.map((d) => { const k = ymd(d); return h('div', { class: `cal__day${d.getMonth() !== calMonth.getMonth() ? ' is-out' : ''}${k === todayKey ? ' is-today' : ''}`, 'data-day': k },
        h('span', { class: 'cal__num' }, h('span', { 'aria-hidden': 'true' }, String(d.getDate())), h('span', { class: 'sr-only' }, d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' }))), ...(byDay[k] ?? []).map(evLink)); })),
    h('ul', { class: 'cal__agenda' }, monthEvents.length ? monthEvents.map((e) => h('li', {}, h('span', { class: 'muted' }, fmtDate(e.day)), evLink(e)))
      : h('li', {}, h('span', {}), h('span', { class: 'muted' }, t('ui.cal.empty')))));
}

/** Choix de la vue : tableau (kanban), liste, calendrier ; mémorisé dans les préférences. */
function viewSwitch() {
  const api = { onChange: null };
  const modes = [['kanban', 'columns', 'ui.view.kanban'], ['list', 'list', 'ui.view.list'], ['calendar', 'calendar', 'ui.view.calendar']];
  const btns = modes.map(([m, ic, k]) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(getPref('pipelineMode') === m), 'data-view': m }, icon(ic, 18), h('span', {}, t(k)));
    b.addEventListener('click', () => { setPref({ pipelineMode: m }); btns.forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.view === m))); api.onChange?.(); });
    return b;
  });
  api.root = h('div', { class: 'viewswitch', role: 'group', 'aria-label': t('ui.view.label') }, btns);
  return api;
}

export function renderPipeline(body, ctx) {
  const box = h('div', { class: 'pipeline', 'aria-live': 'polite' });
  async function load() {
    box.replaceChildren(loadingState());
    try {
      const [all] = await Promise.all([listPipeline(), loadTagIndex()]);
      if (!ctx.isCurrent()) return;
      fillTags();
      let rows = all;
      if (tagFilter) { // étape 13b : étiquette lue dans la table, posée sur la candidature ou sur son offre (D80)
        const [apps, offers] = await Promise.all([idsWithTag('application', tagFilter), idsWithTag('offer', tagFilter)]);
        if (!ctx.isCurrent()) return;
        const A = new Set(apps); const O = new Set(offers);
        rows = all.filter((r) => A.has(r.id) || O.has(r.offer_id));
        if (!rows.length) { box.replaceChildren(emptyState({ title: t('ui.tags.no_match', { name: tagFilter }), text: null })); return; }
      }
      if (!rows.length) {
        box.replaceChildren(emptyState({ title: t('app.empty_title'), text: t('app.empty_text'), action: h('a', { class: 'btn btn--primary', href: href('/offers') }, t('nav.offers')) }));
        return;
      }
      const groups = Object.fromEntries(COLUMNS.map((c) => [c, []]));
      rows.forEach((r) => (groups[r.pipeline_column] ?? groups.closed).push(r));
      const reload = () => load();
      const mode = getPref('pipelineMode');
      const repaint = () => { if (ctx.isCurrent()) paint(); };
      const paint = () => {
        const m = getPref('pipelineMode');
        box.replaceChildren(
          h('p', { class: 'muted', 'data-testid': 'app-count' }, t('app.count', { count: formatNumber(rows.length) })),
          m === 'list' ? listView(rows, reload, repaint) : m === 'calendar' ? calendarView(rows, repaint) : kanban());
      };
      const kanban = () => h('div', { class: 'kanban' }, COLUMNS.map((c) => {
        const col = h('section', { class: `kanban__col kanban__col--${c}`, 'data-col': c, 'aria-labelledby': `col-${c}` },
          h('h2', { class: 'kanban__title', id: `col-${c}` }, t(COLUMN[c]), h('span', { class: 'kanban__count' }, String(groups[c].length))),
          groups[c].length ? h('ul', { class: 'kanban__list' }, groups[c].map((a) => appCard(a, reload)))
            : h('p', { class: 'muted kanban__empty' }, t('app.column_empty')));
        if (c !== 'follow_up_due') {
          col.addEventListener('dragover', (e) => { if (!dragged) return; e.preventDefault(); const ok = dropTargets(dragged, c).length > 0; e.dataTransfer.dropEffect = 'move'; col.classList.toggle('is-drop', ok); });
          col.addEventListener('dragleave', () => col.classList.remove('is-drop'));
          col.addEventListener('drop', (e) => { e.preventDefault(); col.classList.remove('is-drop'); const a = dragged ?? rows.find((r) => r.id === e.dataTransfer.getData('text/plain')); if (a) onDrop(a, c, reload); });
        }
        return col;
      }));
      void mode;
      paint();
      switcher.onChange = repaint;
    } catch (err) {
      if (!ctx.isCurrent()) return;
      const info = describeError(err);
      if (info.kind === 'session') { reportError(err); return; }
      box.replaceChildren(errorState({ info, onRetry: load }));
    }
  }
  const switcher = viewSwitch();
  let tagFilter = '';
  const tagSel = h('select', { class: 'field__input', id: 'pipeline-tag', 'data-filter': 'tag' });
  tagSel.addEventListener('change', () => { tagFilter = tagSel.value; load(); });
  function fillTags() {
    const names = [...new Set([...allTags(), ...(tagFilter ? [tagFilter] : [])])].sort();
    tagSel.replaceChildren(h('option', { value: '' }, t('filter.any')), ...names.map((x) => h('option', { value: x, selected: x === tagFilter }, `#${x}`)));
    tagWrap.hidden = !names.length;
  }
  const tagWrap = h('div', { class: 'field pipeline__tag', hidden: true }, h('label', { class: 'field__label', for: 'pipeline-tag' }, t('ui.tags.filter')), tagSel);
  body.append(h('div', { class: 'row' }, h('a', { class: 'btn btn--secondary', href: href('/') }, t('today.title')), h('a', { class: 'btn btn--secondary', href: href('/goals') }, t('nav.goals')), switcher.root, tagWrap), box);
  return load();
}
