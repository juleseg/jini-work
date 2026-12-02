// « À faire aujourd'hui » : relances dues et en retard, entretiens du jour, remerciements, prochaines actions,
// propositions « sans réponse » (vue v_today, date de Paris) + relances de contacts (vue v_contacts, étape 07)
// + échéances « master & français » à 14 jours ou moins (vue v_deadlines, étape 08) + jauge de la semaine (weekly_progress).
import { h } from '../dom.js';
import { t, formatNumber } from '../i18n.js';
import { href } from '../router.js';
import { card } from '../components/card.js';
import { button } from '../components/button.js';
import { badge } from '../components/badge.js';
import { loadingState, emptyState, errorState } from '../components/states.js';
import { describeError, reportError } from '../supabase.js';
import { loadToday, weeklyProgress } from '../applications/api.js';
import * as act from '../applications/actions.js';
import { lbl, APP_STATUS, INTERVIEW_FORMAT } from '../offers/labels.js';
import { fmtDate, fmtDateTime } from '../offers/format.js';
import { gauge, weekMessage } from './goals.js';
import { loadContactToday } from '../contacts/api.js';
import * as cact from '../contacts/actions.js';
import { lbl as clbl } from '../offers/labels.js';
import { loadDeadlinesSoon } from '../master/api.js';
import * as mact from '../master/actions.js';
import { get as getPref, set as setPref } from '../ui/store.js';
import { openModal } from '../components/modal.js';
import { icon } from '../components/icons.js';
import { getClient } from '../supabase.js';
import { formatNumber as fmtN } from '../i18n.js';
import { verifyToday } from '../offers/verify-api.js';
import { todayVerifyCard, loadVerifyWidget } from '../offers/verify.js';

/** Relances de contacts : dues (avec « J'ai relancé ») et notées aujourd'hui (avec « Annuler cette relance »). */
function contactCards(due, done, reload) { // → [carte des relances dues | null, carte des relances notées aujourd'hui | null]
  const line = (c) => [
    h('a', { class: 'acard__title', href: href(`/contacts/detail?id=${c.id}`) }, cact.displayName(c)),
    h('span', { class: 'acard__company' }, [c.company, clbl(cact.CONTACT_TYPE, c.contact_type)].filter(Boolean).join(' · '))];
  const cards = [null, null];
  if (due.length) {
    cards[0] = (card({ title: `${t('today.contact_follow_ups')} (${formatNumber(due.length)})`, children: [h('ul', { class: 'todo' }, due.map((c) => h('li', { class: `todo__item${c.days_overdue > 0 ? ' todo__item--late' : ''}`, 'data-kind': 'contact_follow_up', 'data-contact': c.id },
      h('div', { class: 'todo__main' }, line(c), h('span', { class: 'todo__line' }, c.days_overdue > 0 ? badge(t('today.late'), 'high') : null, ' ', cact.followUpLine(c))),
      h('div', { class: 'todo__actions' }, button({ label: t('contacts.follow_up_done'), variant: 'primary', size: 'sm', onClick: () => cact.followUpDone(c, { onDone: reload }), extra: { 'data-action': 'contact-follow-up' } })))))] }));
  }
  if (done.length) {
    cards[1] = (card({ title: `${t('today.contact_done')} (${formatNumber(done.length)})`, children: [h('ul', { class: 'todo' }, done.map((c) => h('li', { class: 'todo__item', 'data-kind': 'contact_follow_up_done', 'data-contact': c.id },
      h('div', { class: 'todo__main' }, line(c), h('span', { class: 'todo__line' }, t('today.contact_done_line', { next: cact.followUpLine(c) }))),
      h('div', { class: 'todo__actions' }, button({ label: t('contacts.undo_follow_up'), variant: 'ghost', size: 'sm', onClick: () => cact.undoFollowUp(c, { onDone: reload }), extra: { 'data-action': 'undo-contact-follow-up' } })))))] }));
  }
  return cards;
}

/** Échéances du master et du test de français à 14 jours ou moins (seuil appliqué par la base). */
function deadlineCard(rows) {
  if (!rows.length) return null;
  return card({ title: `${t('today.master_deadlines')} (${formatNumber(rows.length)})`, children: [h('ul', { class: 'todo' }, rows.map((d) => h('li', { class: `todo__item${d.is_overdue ? ' todo__item--late' : ''}`, 'data-kind': 'master_deadline', 'data-deadline': d.kind },
    h('div', { class: 'todo__main' },
      h('a', { class: 'acard__title', href: href(d.master_project_id ? `/master/detail?id=${d.master_project_id}` : '/master') }, mact.deadlineTitle(d)),
      mact.deadlineSubject(d) ? h('span', { class: 'acard__company' }, mact.deadlineSubject(d)) : null,
      h('span', { class: 'todo__line' }, d.is_overdue ? badge(t('today.late'), 'high') : null, ' ', `${fmtDate(d.due_on)} · ${mact.whenText(d.days_left)}`)))))] });
}

const SECTIONS = [
  ['follow_up', 'today.follow_ups_due'], ['interview_today', 'today.interviews'], ['thank_you', 'today.thank_you'],
  ['next_action', 'today.next_actions'], ['no_response', 'today.no_response'], ['follow_up_done', 'today.follow_ups_done'],
];

function itemLine(it) {
  if (it.kind === 'follow_up') {
    return it.days_overdue > 0
      ? t('today.follow_up_overdue', { n: it.follow_up_number, days: it.days_overdue, date: fmtDate(it.due_on) })
      : t('today.follow_up_due_today', { n: it.follow_up_number });
  }
  if (it.kind === 'interview_today') return t('today.interview_at', { time: fmtDateTime(it.due_at), format: lbl(INTERVIEW_FORMAT, it.detail) });
  if (it.kind === 'thank_you') return t('today.thank_you_line', { date: fmtDateTime(it.due_at) });
  if (it.kind === 'follow_up_done') return t('today.follow_up_done_line', { n: it.follow_up_number, date: fmtDate(it.due_on) });
  if (it.kind === 'next_action') return it.days_overdue > 0 ? t('today.next_action_late', { text: it.detail, date: fmtDate(it.due_on) }) : it.detail;
  return t('pipeline.suggest_no_response');
}

function itemActions(it, reload) {
  const app = { id: it.application_id, status: it.status, title: it.title };
  if (it.kind === 'follow_up') return button({ label: t('pipeline.log_follow_up'), variant: 'primary', size: 'sm', onClick: () => act.followUpDone(app, { onDone: reload }), extra: { 'data-action': 'follow-up' } });
  if (it.kind === 'thank_you') return button({ label: t('app.thank_you_sent'), variant: 'primary', size: 'sm', onClick: () => act.logEvent(app, 'thank_you_sent', { onDone: reload }) });
  if (it.kind === 'follow_up_done') return button({ label: t('app.undo_follow_up'), variant: 'ghost', size: 'sm', onClick: () => act.undoFollowUp(app, { onDone: reload }), extra: { 'data-action': 'undo-follow-up' } });
  if (it.kind === 'no_response') return button({ label: t('today.close_no_response'), variant: 'secondary', size: 'sm', onClick: () => act.changeStatus(app, 'no_response', { onDone: reload }) });
  return null;
}

export function renderToday(body, ctx) {
  const weekBox = h('div', {});
  const listBox = h('div', { class: 'stack', 'aria-live': 'polite' });

  async function loadWeek() {
    try {
      const rows = await weeklyProgress(0);
      if (!ctx.isCurrent()) return;
      const w = rows.find((r) => r.is_current);
      weekBox.replaceChildren(w ? card({ title: t('goals.this_week'), children: [gauge(w, 'applications'), h('p', { 'data-testid': 'week-message' }, weekMessage(w)),
        h('a', { href: href('/goals') }, t('goals.open'))] }) : h('span'));
    } catch { weekBox.replaceChildren(); } // la jauge est secondaire : la liste reste utilisable
  }

  async function loadList() {
    listBox.replaceChildren(loadingState());
    try {
      // étape 11c : rappels de vérification (v_offer_verification_today) ; un échec de cette vue n'empêche pas la liste
      const [items, contacts, deadlines, vtoday] = await Promise.all([loadToday(), loadContactToday(), loadDeadlinesSoon(), verifyToday().catch(() => [])]);
      if (!ctx.isCurrent()) return;
      const reload = () => { loadList(); loadWeek(); };
      if (!items.length && !contacts.due.length && !contacts.done.length && !deadlines.length && !vtoday.length) { listBox.replaceChildren(emptyState({ title: t('today.nothing'), text: t('today.nothing_hint'), action: h('a', { class: 'btn btn--secondary', href: href('/applications') }, t('nav.applications')) })); return; }
      const sections = SECTIONS.map(([kind, key]) => {
        const rows = items.filter((i) => i.kind === kind);
        if (!rows.length) return null;
        return card({ title: `${t(key)} (${formatNumber(rows.length)})`, children: [h('ul', { class: 'todo' }, rows.map((it) => h('li', { class: `todo__item${it.days_overdue > 0 ? ' todo__item--late' : ''}`, 'data-kind': it.kind, 'data-app': it.application_id },
          h('div', { class: 'todo__main' },
            h('a', { class: 'acard__title', href: href(`/applications/detail?id=${it.application_id}`) }, it.title),
            h('span', { class: 'acard__company' }, it.company, ' · ', lbl(APP_STATUS, it.status)),
            h('span', { class: 'todo__line' }, it.days_overdue > 0 ? badge(t('today.late'), 'high') : null, ' ', itemLine(it))),
          h('div', { class: 'todo__actions' }, itemActions(it, reload)))))] });
      });
      // relances de contacts juste après les relances de candidatures ; « notées aujourd'hui » à côté de leur équivalent
      const [cDue, cDone] = contactCards(contacts.due, contacts.done, reload);
      const ordered = [];
      SECTIONS.forEach(([kind], i) => {
        if (sections[i]) ordered.push(sections[i]);
        if (kind === 'follow_up' && cDue) ordered.push(cDue);
      });
      const dCard = deadlineCard(deadlines);
      if (dCard) ordered.splice(ordered.indexOf(cDue) >= 0 ? ordered.indexOf(cDue) + 1 : (sections[0] ? 1 : 0), 0, dCard);
      const vCard = todayVerifyCard(vtoday); // avant de postuler : annonce peut-être fermée
      if (vCard) ordered.unshift(vCard);
      if (cDone) ordered.push(cDone);
      listBox.replaceChildren(...ordered);
    } catch (err) {
      if (!ctx.isCurrent()) return;
      const info = describeError(err);
      if (info.kind === 'session') { reportError(err); return; }
      listBox.replaceChildren(errorState({ info, onRetry: loadList }));
    }
  }

  // Étape 13 : accueil en widgets (ordre et visibilité réglables). Par défaut : jauge de la semaine puis liste du jour,
  // exactement comme avant ; les autres widgets sont proposés mais masqués.
  const boxes = { week: weekBox, todo: listBox, stats: h('div', { 'data-widget-box': 'stats' }), offers: h('div', { 'data-widget-box': 'offers' }), links: h('div', { 'data-widget-box': 'links' }), verify: h('div', { 'data-widget-box': 'verify' }) };
  const loaders = { week: loadWeek, todo: loadList, stats: () => loadStatsWidget(boxes.stats, ctx), offers: () => loadOffersWidget(boxes.offers, ctx), links: () => { boxes.links.replaceChildren(linksWidget()); }, verify: () => loadVerifyWidget(boxes.verify, ctx.isCurrent) };
  const layout = homeLayout();
  const custom = h('button', { type: 'button', class: 'btn btn--ghost btn--sm', 'data-action': 'customise-home' }, icon('gear', 18), h('span', {}, t('ui.home.customise')));
  custom.addEventListener('click', () => openHomeEditor(() => { const l = homeLayout(); body.replaceChildren(tools, ...l.visible.map((id) => wrap(id))); l.visible.forEach((id) => loaders[id]()); }));
  const tools = h('div', { class: 'widget-tools' }, custom);
  const wrap = (id) => { boxes[id].dataset.widget = id; return boxes[id]; };
  body.append(tools, ...layout.visible.map(wrap));
  layout.visible.filter((id) => id !== 'todo').forEach((id) => loaders[id]());
  return layout.visible.includes('todo') ? loadList() : Promise.resolve();
}

// ---------- widgets ----------
export const WIDGETS = ['week', 'todo', 'stats', 'offers', 'links', 'verify'];
const WIDGET_KEYS = { week: 'ui.home.w.week', todo: 'ui.home.w.todo', stats: 'ui.home.w.stats', offers: 'ui.home.w.offers', links: 'ui.home.w.links', verify: 'ui.home.w.verify' };
const DEFAULT_HIDDEN = ['stats', 'offers', 'links', 'verify']; // étape 11c : « Annonces à revérifier » proposé, masqué par défaut (D96)
export function homeLayout() {
  const p = getPref('home');
  const order = Array.isArray(p?.order) ? [...p.order.filter((x) => WIDGETS.includes(x)), ...WIDGETS.filter((x) => !p.order.includes(x))] : [...WIDGETS];
  const hidden = Array.isArray(p?.hidden) ? p.hidden.filter((x) => WIDGETS.includes(x)) : [...DEFAULT_HIDDEN];
  return { order, hidden, visible: order.filter((x) => !hidden.includes(x)) };
}

function openHomeEditor(onSave) {
  let { order, hidden } = homeLayout();
  const list = h('ul', { class: 'wlist', 'data-testid': 'home-editor' });
  let dragId = null;
  const paint = (focusSel) => {
    list.replaceChildren(...order.map((id, i) => {
      const cb = h('input', { type: 'checkbox', checked: !hidden.includes(id), 'data-widget-toggle': id, id: `wt-${id}` });
      cb.addEventListener('change', () => { hidden = cb.checked ? hidden.filter((x) => x !== id) : [...hidden, id]; });
      const move = (d) => { const j = i + d; if (j < 0 || j >= order.length) return; [order[i], order[j]] = [order[j], order[i]]; paint(`[data-widget-move="${id}:${d}"]`); };
      const up = h('button', { type: 'button', class: 'btn btn--ghost btn--icon btn--sm', 'aria-label': t('ui.home.move_up', { name: t(WIDGET_KEYS[id]) }), 'data-widget-move': `${id}:-1`, disabled: i === 0 }, icon('up', 18));
      const down = h('button', { type: 'button', class: 'btn btn--ghost btn--icon btn--sm', 'aria-label': t('ui.home.move_down', { name: t(WIDGET_KEYS[id]) }), 'data-widget-move': `${id}:1`, disabled: i === order.length - 1 }, icon('down', 18));
      up.addEventListener('click', () => move(-1)); down.addEventListener('click', () => move(1));
      const li = h('li', { class: 'wlist__item', draggable: 'true', 'data-widget-item': id },
        h('span', { class: 'wlist__handle', 'aria-hidden': 'true' }, icon('grip', 18)),
        h('label', { class: 'choice choice--compact', for: `wt-${id}` }, cb, h('span', {}, t(WIDGET_KEYS[id]))),
        h('span', { class: 'row' }, up, down));
      li.addEventListener('dragstart', (e) => { dragId = id; li.classList.add('is-dragging'); e.dataTransfer.setData('text/plain', id); });
      li.addEventListener('dragend', () => { li.classList.remove('is-dragging'); dragId = null; });
      li.addEventListener('dragover', (e) => { if (dragId && dragId !== id) { e.preventDefault(); li.classList.add('is-over'); } });
      li.addEventListener('dragleave', () => li.classList.remove('is-over'));
      li.addEventListener('drop', (e) => { e.preventDefault(); if (!dragId) return; order = order.filter((x) => x !== dragId); order.splice(order.indexOf(id), 0, dragId); paint(); });
      return li;
    }));
    if (focusSel) { const b = list.querySelector(focusSel); (b && !b.disabled ? b : list.querySelector(`[data-widget-item] button:not([disabled])`))?.focus(); }
  };
  paint();
  openModal({ title: t('ui.home.customise'), body: [h('p', { class: 'muted' }, t('ui.home.help')), list],
    actions: [
      { label: t('ui.home.reset'), variant: 'ghost', extra: { 'data-action': 'reset-home' }, onClick: (c) => { setPref({ home: null }); c(); onSave(); } },
      { label: t('action.cancel'), variant: 'secondary', onClick: (c) => c() },
      { label: t('action.save'), variant: 'primary', extra: { 'data-action': 'save-home' }, onClick: (c) => { setPref({ home: { order, hidden } }); c(); onSave(); } }] });
}

/** Chiffres clés (lus dans v_stats_overview, jamais recalculés) ; pourcentage seulement si la base dit « assez ». */
async function loadStatsWidget(box, ctx) {
  box.replaceChildren(loadingState());
  try {
    const c = await getClient();
    const { data, error } = await c.from('v_stats_overview').select('applied,responses,interviews,rates_enough,response_rate_pct,follow_ups_total').maybeSingle();
    if (error) throw error;
    if (!ctx.isCurrent()) return;
    const o = data ?? {};
    const item = (k, v) => h('div', { 'data-mini': k }, h('dt', {}, t(k)), h('dd', {}, v));
    box.replaceChildren(card({ title: t('ui.home.w.stats'), children: [h('dl', { class: 'mini-stats' },
      item('ui.home.stat.applied', fmtN(o.applied ?? 0)), item('ui.home.stat.responses', fmtN(o.responses ?? 0)), item('ui.home.stat.interviews', fmtN(o.interviews ?? 0)),
      item('ui.home.stat.response_rate', o.rates_enough && o.response_rate_pct != null ? `${fmtN(o.response_rate_pct, { maximumFractionDigits: 1 })} %` : t('ui.home.too_early'))),
    h('a', { href: href('/dashboard') }, t('ui.home.open_dashboard'))] }));
  } catch { box.replaceChildren(); }
}
/** Meilleures offres : les 5 premières de v_offers_ranked (ordre de la base). */
async function loadOffersWidget(box, ctx) {
  box.replaceChildren(loadingState());
  try {
    const c = await getClient();
    const { data, error } = await c.from('v_offers_ranked').select('id,title,company,grade,score,score_rank').order('score_rank', { ascending: true }).limit(5);
    if (error) throw error;
    if (!ctx.isCurrent()) return;
    box.replaceChildren(card({ title: t('ui.home.w.offers'), children: [(data ?? []).length ? h('ul', { class: 'todo' }, data.map((o) => h('li', { class: 'todo__item', 'data-top-offer': o.id },
      h('div', { class: 'todo__main' }, h('a', { class: 'acard__title', href: href(`/offers/detail?id=${o.id}`) }, o.title), h('span', { class: 'acard__company' }, [o.company, o.grade, o.score].filter((x) => x != null).join(' · ')))))) : h('p', { class: 'muted' }, t('offers.empty')),
    h('a', { href: href('/offers') }, t('nav.offers'))] }));
  } catch { box.replaceChildren(); }
}
function linksWidget() {
  const links = [['/offers/add', 'ui.quick_add.offer'], ['/contacts?new=add-contact', 'ui.quick_add.contact'], ['/master', 'nav.master_french'], ['/assistant', 'nav.assistant'], ['/dashboard', 'nav.dashboard']];
  return card({ title: t('ui.home.w.links'), children: [h('div', { class: 'row' }, links.map(([p, k]) => h('a', { class: 'btn btn--secondary btn--sm', href: href(p) }, t(k))))] });
}
