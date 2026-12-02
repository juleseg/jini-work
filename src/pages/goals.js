// Objectifs hebdomadaires : réglage (candidatures, relances facultatives), jauge de la semaine (lundi → dimanche, Paris)
// et historique des 8 semaines précédentes. Les comptes, l'atteinte de l'objectif et les jours restants viennent de la base.
import { h } from '../dom.js';
import { t, formatNumber } from '../i18n.js';
import { card } from '../components/card.js';
import { button, setBusy } from '../components/button.js';
import { field } from '../components/field.js';
import { checkGroup } from '../components/form.js';
import { badge } from '../components/badge.js';
import { showToast } from '../components/toast.js';
import { loadingState, errorState } from '../components/states.js';
import { describeError, reportError } from '../supabase.js';
import { weeklyProgress, loadGoalSettings, setWeeklyGoal } from '../applications/api.js';
import { showDbError } from '../offers/actions.js';
import { fmtDate } from '../offers/format.js';

const KIND = {
  applications: { labelKey: 'goals.applications', done: 'done_applications', target: 'target_applications', reached: 'reached_applications' },
  follow_ups: { labelKey: 'goals.follow_ups', done: 'done_follow_ups', target: 'target_follow_ups', reached: 'reached_follow_ups' },
};

/** Jauge accessible (progress + texte). Valeurs lues dans la ligne renvoyée par weekly_progress. */
export function gauge(w, kind) {
  const k = KIND[kind];
  const done = w[k.done] ?? 0; const target = w[k.target];
  if (!target) return null;
  return h('div', { class: 'gauge', 'data-gauge': kind },
    h('div', { class: 'gauge__head' }, h('span', {}, t(k.labelKey)), h('strong', {}, t('goals.progress', { done: formatNumber(done), target: formatNumber(target) })),
      w[k.reached] ? badge(t('goals.reached'), 'success') : null),
    h('progress', { class: 'bar gauge__bar', max: target, value: Math.min(done, target), 'aria-label': t(k.labelKey) }));
}

/** Message factuel : encourageant si l'objectif est atteint, sobre sinon (jamais culpabilisant). */
export function weekMessage(w) {
  const done = w.done_applications ?? 0; const target = w.target_applications;
  if (!target) return t('goals.msg.no_goal', { done: formatNumber(done) });
  if (w.reached_applications) return t('goals.msg.reached', { done: formatNumber(done), target: formatNumber(target) });
  if (w.is_current) return t('goals.msg.ongoing', { done: formatNumber(done), target: formatNumber(target), days: w.days_left });
  return t('goals.msg.past', { done: formatNumber(done), target: formatNumber(target) });
}

export function renderGoals(body, ctx) {
  const formBox = h('div', {});
  const weekBox = h('div', { 'aria-live': 'polite' });
  const histBox = h('div', {});

  async function loadForm() {
    try {
      const s = await loadGoalSettings();
      if (!ctx.isCurrent()) return;
      const apps = field({ label: t('goals.target_applications'), type: 'number', inputmode: 'numeric', value: s.default_weekly_target ?? 3, hint: t('goals.target_hint') });
      apps.input.min = '1'; apps.input.max = '100';
      const withFu = checkGroup({ legend: t('goals.second_goal'), values: s.default_weekly_follow_ups > 0 ? ['on'] : [], options: [{ value: 'on', label: t('goals.track_follow_ups') }] });
      const fu = field({ label: t('goals.target_follow_ups'), type: 'number', inputmode: 'numeric', value: s.default_weekly_follow_ups || 2 });
      fu.input.min = '1'; fu.input.max = '100';
      fu.root.hidden = !(s.default_weekly_follow_ups > 0);
      withFu.root.addEventListener('change', () => { fu.root.hidden = !withFu.getValues().includes('on'); });
      const submit = button({ label: t('action.save'), variant: 'primary', type: 'submit', extra: { 'data-action': 'save-goal' } });
      const form = h('form', { class: 'form', novalidate: true }, apps.root, withFu.root, h('p', { class: 'field__hint', 'data-testid': 'fu-hint' }, t('goals.fu_hint')), fu.root, h('div', { class: 'row' }, submit));
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        apps.setError(null); fu.setError(null);
        const a = Number(apps.input.value); const f = withFu.getValues().includes('on') ? Number(fu.input.value) : 0;
        if (!Number.isInteger(a) || a < 1 || a > 100) { apps.setError(t('goals.error.range')); apps.input.focus(); return; }
        if (!Number.isInteger(f) || f < 0 || f > 100) { fu.setError(t('goals.error.range')); fu.input.focus(); return; }
        setBusy(submit, true);
        try { await setWeeklyGoal(a, f); showToast(t('goals.saved'), { kind: 'success' }); loadProgress(); } catch (err) { showDbError(err); }
        setBusy(submit, false);
      });
      formBox.replaceChildren(card({ title: t('goals.settings'), children: [h('p', { class: 'muted' }, t('goals.settings_hint')), form] }));
    } catch (err) {
      if (!ctx.isCurrent()) return;
      formBox.replaceChildren(errorState({ info: describeError(err), onRetry: loadForm }));
    }
  }

  async function loadProgress() {
    weekBox.replaceChildren(loadingState());
    histBox.replaceChildren();
    try {
      const rows = await weeklyProgress(8);
      if (!ctx.isCurrent()) return;
      const cur = rows.find((r) => r.is_current);
      const past = rows.filter((r) => !r.is_current);
      weekBox.replaceChildren(card({ title: t('goals.week_of', { date: fmtDate(cur.week_start) }), children: [
        h('p', { class: 'muted' }, t('goals.week_range', { from: fmtDate(cur.week_start), to: fmtDate(cur.week_end) })),
        gauge(cur, 'applications'), gauge(cur, 'follow_ups'),
        h('p', { class: 'goals__msg', 'data-testid': 'week-message' }, weekMessage(cur)),
        cur.target_follow_ups ? h('p', { class: 'muted' }, t(cur.reached_follow_ups ? 'goals.msg.fu_reached' : 'goals.msg.fu_progress', { done: cur.done_follow_ups, target: cur.target_follow_ups })) : null,
        // D29 : le total des relances réunit candidatures et contacts ; le détail vient de la base.
        (cur.done_follow_ups ?? 0) > 0 && cur.done_follow_ups_contacts != null ? h('p', { class: 'muted', 'data-testid': 'fu-breakdown' }, t('goals.fu_breakdown', { apps: formatNumber(cur.done_follow_ups_applications ?? 0), contacts: formatNumber(cur.done_follow_ups_contacts) })) : null,
      ] }));
      histBox.replaceChildren(card({ title: t('goals.history'), children: [
        past.some((w) => !w.goal_recorded) ? h('p', { class: 'muted' }, t('goals.default_hint')) : null,
        h('div', { class: 'gtable-wrap' }, h('table', { class: 'gtable' },
        h('caption', { class: 'sr-only' }, t('goals.history')),
        h('thead', {}, h('tr', {}, [t('goals.col.week'), t('goals.applications'), t('goals.follow_ups'), t('goals.col.result')].map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', {}, past.map((w) => h('tr', { 'data-week': w.week_start },
          h('th', { scope: 'row' }, fmtDate(w.week_start)),
          h('td', {}, w.target_applications ? t('goals.progress', { done: w.done_applications, target: w.target_applications }) : formatNumber(w.done_applications),
            w.goal_recorded ? null : h('span', { class: 'muted gtable__default', 'data-testid': 'default-goal' }, ` ${t('goals.default_marker')}`)),
          h('td', {}, w.target_follow_ups ? t('goals.progress', { done: w.done_follow_ups, target: w.target_follow_ups }) : formatNumber(w.done_follow_ups),
            (w.done_follow_ups_contacts ?? 0) > 0 ? h('span', { class: 'muted gtable__default', 'data-testid': 'fu-contacts' }, ` (${t('goals.fu_contacts_part', { contacts: formatNumber(w.done_follow_ups_contacts) })})`) : null),
          h('td', {}, w.target_applications ? (w.reached_applications ? badge(t('goals.reached'), 'success') : h('span', { class: 'muted' }, t('goals.not_reached'))) : h('span', { class: 'muted' }, t('goals.no_goal'))))))))] }));
    } catch (err) {
      if (!ctx.isCurrent()) return;
      const info = describeError(err);
      if (info.kind === 'session') { reportError(err); return; }
      weekBox.replaceChildren(errorState({ info, onRetry: loadProgress }));
    }
  }

  body.append(weekBox, formBox, histBox);
  loadForm();
  return loadProgress();
}
