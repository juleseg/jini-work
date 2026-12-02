// « Master & français » : échéances triées (jours restants calculés par la base), formations visées, test de français
// (risque calculé par la base), offres d'alternance liées à une formation. Aucune date officielle n'est préremplie.
import { h } from '../dom.js';
import { t, formatNumber } from '../i18n.js';
import { href } from '../router.js';
import { card } from '../components/card.js';
import { button } from '../components/button.js';
import { badge, priorityBadge } from '../components/badge.js';
import { selectField, checkGroup } from '../components/form.js';
import { loadingState, emptyState, errorState } from '../components/states.js';
import { describeError, reportError } from '../supabase.js';
import { loadMaster } from '../master/api.js';
import * as act from '../master/actions.js';
import { lbl, APP_STATUS } from '../offers/labels.js';
import { fmtDate, safeUrl } from '../offers/format.js';

/** Frise des échéances : date, intitulé, sujet, jours restants (texte), repère « 14 jours ou moins ». */
export function deadlineList(rows, { withSubject = true } = {}) {
  return h('ol', { class: 'dlist' }, rows.map((d) => h('li', { class: `dlist__item${d.is_overdue ? ' dlist__item--late' : ''}`, 'data-deadline': d.kind, 'data-days': d.days_left },
    h('span', { class: 'dlist__date' }, fmtDate(d.due_on)),
    h('span', { class: 'dlist__main' },
      h('strong', {}, act.deadlineTitle(d)),
      withSubject && act.deadlineSubject(d) ? h('span', { class: 'muted' }, act.deadlineSubject(d)) : null,
      d.kind === 'program_close' && d.pending_documents > 0 ? h('span', { class: 'muted' }, t('master.dl.pending_docs', { count: formatNumber(d.pending_documents) })) : null),
    h('span', { class: 'dlist__when' }, act.whenText(d.days_left), d.is_overdue ? badge(t('today.late'), 'high') : d.is_soon ? badge(t('master.dl.soon'), 'medium') : null))));
}

function programCard(p) {
  const site = safeUrl(p.url);
  const alt = p.alternance_available == null ? 'master.alt.unknown' : p.alternance_available ? 'master.alt.yes' : 'master.alt.no';
  return h('li', { class: 'mcard', 'data-program': p.id },
    h('a', { class: 'acard__title', href: href(`/master/detail?id=${p.id}`) }, p.program),
    h('span', { class: 'acard__company' }, [p.school, p.city].filter(Boolean).join(' · ')),
    h('div', { class: 'odetail__badges' },
      badge(lbl(act.STATUS, p.status), act.STATUS_TONE[p.status] ?? 'neutral'), badge(lbl(act.LEVEL, p.degree_level), 'neutral'), badge(t(alt), 'neutral'),
      p.field ? badge(lbl(act.FIELD, p.field), 'neutral') : null, p.is_archived ? badge(t('master.archived'), 'neutral') : null),
    h('p', { 'data-testid': 'program-window' }, act.windowText(p), ' ', p.window_state && !p.dates_to_verify ? badge(lbl(act.WINDOW, p.window_state), act.WINDOW_TONE[p.window_state] ?? 'neutral') : null),
    p.submitted_on ? h('p', { class: 'muted' }, t('master.submitted_on', { date: fmtDate(p.submitted_on) })) : null,
    h('p', { class: 'muted', 'data-testid': 'program-docs' }, t('master.docs_progress', { done: formatNumber(p.documents_done), total: formatNumber(p.documents_total) }),
      p.documents_late > 0 ? [' · ', t('master.docs_late', { count: formatNumber(p.documents_late) })] : null),
    site ? h('a', { href: site, target: '_blank', rel: 'noopener noreferrer' }, t('master.official_site')) : null);
}

function testCard(x, reload) {
  const row = (label, value) => [h('dt', {}, label), h('dd', {}, value ?? t('field.unknown'))];
  const next = x.next_step_kind ? t(act.NEXT_STEP[x.next_step_kind], { date: fmtDate(x.next_step_on), when: act.whenText(x.next_step_days) }) : null;
  return h('li', { class: 'mcard', 'data-test': x.id },
    h('div', { class: 'odetail__badges' }, h('strong', {}, lbl(act.TEST_KIND, x.test_kind)), badge(lbl(act.TEST_STATUS, x.status), 'neutral'),
      h('span', { 'data-testid': 'test-risk' }, badge(lbl(act.RISK, x.risk), act.RISK_TONE[x.risk] ?? 'neutral'))),
    x.alert ? h('p', { class: 'notice notice--info', 'data-testid': 'test-alert' }, t('ftest.alert')) : null,
    next ? h('p', { 'data-testid': 'test-next' }, next) : null,
    h('dl', { class: 'dl' },
      row(t('ftest.f.target'), x.target_level), row(t('ftest.f.center'), x.center),
      row(t('ftest.registration_deadline'), fmtDate(x.registration_deadline)), row(t('ftest.exam_date'), fmtDate(x.exam_date)),
      row(t('ftest.results_expected'), fmtDate(x.results_expected_date)), row(t('ftest.f.must_have'), fmtDate(x.must_have_results_by)),
      x.status === 'result_received' ? row(t('ftest.f.result_level'), x.result_level) : null,
      x.cost_eur != null ? row(t('ftest.f.cost'), formatNumber(x.cost_eur)) : null),
    x.margin_days != null && x.status !== 'result_received' ? h('p', { class: 'muted', 'data-testid': 'test-margin' }, t('ftest.margin', { days: formatNumber(x.margin_days) })) : null,
    x.notes ? h('p', { class: 'desc' }, x.notes) : null,
    h('div', { class: 'row' },
      button({ label: t('action.edit'), variant: 'secondary', size: 'sm', onClick: () => act.openFrenchTestForm(x, { onDone: reload }), extra: { 'data-action': 'edit-french-test' } }),
      button({ label: t('master.archive'), variant: 'ghost', size: 'sm', onClick: () => act.archiveFrenchTest(x, { onDone: reload }), extra: { 'data-action': 'archive-french-test' } })));
}

export function renderMaster(body, ctx) {
  const box = h('div', { class: 'stack', 'aria-live': 'polite' });
  const state = { archived: false, offerFilter: '' };

  async function load() {
    box.replaceChildren(loadingState());
    try {
      const data = await loadMaster({ archived: state.archived });
      if (!ctx.isCurrent()) return;
      box.replaceChildren(...view(data));
    } catch (err) {
      if (!ctx.isCurrent()) return;
      const info = describeError(err);
      if (info.kind === 'session') { reportError(err); return; }
      box.replaceChildren(errorState({ info, onRetry: load }));
    }
  }

  function offersCard(offers, programs) {
    const active = programs.filter((p) => !p.is_archived);
    const shown = offers.filter((o) => (o.is_active || o.master_project_id) && (state.offerFilter === '' || (state.offerFilter === 'none' ? !o.master_project_id : o.master_project_id === state.offerFilter)));
    const filter = selectField({ label: t('master.offers.filter'), value: state.offerFilter,
      options: [{ value: '', label: t('master.offers.all') }, { value: 'none', label: t('master.offers.unlinked') }, ...active.map((p) => ({ value: p.id, label: act.programLabel(p) }))],
      onChange: (v) => { state.offerFilter = v; load(); } });
    filter.select.dataset.filter = 'offer-program';
    const list = shown.length ? h('ul', { class: 'todo' }, shown.map((o) => {
      const pick = h('select', { class: 'field__input', 'aria-label': t('master.offers.link_label', { title: o.title }), 'data-action': 'link-offer' },
        h('option', { value: '', selected: !o.master_project_id }, t('master.offers.none')),
        active.map((p) => h('option', { value: p.id, selected: p.id === o.master_project_id }, act.programLabel(p))));
      pick.addEventListener('change', () => act.linkOffer(o, pick.value, { onDone: load }));
      return h('li', { class: 'todo__item', 'data-offer': o.id },
        h('div', { class: 'todo__main' },
          h('a', { class: 'acard__title', href: href(`/offers/detail?id=${o.id}`), lang: o.offer_lang || null }, o.title),
          h('span', { class: 'acard__company' }, [o.company, o.city].filter(Boolean).join(' · ')),
          h('span', { class: 'odetail__badges' }, o.grade ? priorityBadge(o.grade) : null, o.application_status ? badge(lbl(APP_STATUS, o.application_status), 'neutral') : null)),
        h('div', { class: 'todo__actions todo__actions--pick' }, pick));
    })) : h('p', { class: 'muted', 'data-testid': 'offers-empty' }, t(offers.length ? 'master.offers.no_match' : 'master.offers.empty'));
    return card({ title: t('master.offers.title'), class: 'master__offers', children: [offers.length ? filter.root : null, list] });
  }

  function view({ programs, tests, deadlines, offers }) {
    const archivedToggle = checkGroup({ legend: t('master.filter_more'), values: state.archived ? ['archived'] : [], options: [{ value: 'archived', label: t('master.show_archived') }],
      onChange: (v) => { state.archived = v.includes('archived'); load(); } });
    const addProgram = () => button({ label: t('master.add_program'), variant: 'primary', onClick: () => act.openProgramForm(null, { onDone: load }), extra: { 'data-action': 'add-program' } });
    const addTest = () => button({ label: t('ftest.add'), variant: 'secondary', onClick: () => act.openFrenchTestForm(null, { onDone: load }), extra: { 'data-action': 'add-french-test' } });
    return [
      h('div', { class: 'row' }, addProgram(), addTest()),
      card({ title: t('master.deadlines.title'), class: 'master__deadlines', children: [deadlines.length ? deadlineList(deadlines) : h('p', { class: 'muted', 'data-testid': 'deadlines-empty' }, t('master.deadlines.empty'))] }),
      card({ title: t('master.programs'), class: 'master__programs', children: [
        programs.length ? h('p', { class: 'muted', 'data-testid': 'program-count' }, t('master.count', { count: formatNumber(programs.length) })) : null,
        programs.length ? h('ul', { class: 'mcards' }, programs.map(programCard))
          : emptyState({ title: t('master.empty_title'), text: t('master.empty_text'), action: addProgram() }),
        archivedToggle.root] }),
      card({ title: t('ftest.section'), class: 'master__tests', children: [
        tests.length ? h('ul', { class: 'mcards' }, tests.map((x) => testCard(x, load)))
          : emptyState({ title: t('ftest.empty'), text: t('ftest.empty_hint'), action: addTest() })] }),
      offersCard(offers, programs),
    ];
  }

  body.append(box);
  return load();
}
