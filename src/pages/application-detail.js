// Fiche candidature : statut et transitions (lues en base), relances, entretiens, prochaine action, lettre, chronologie.
import { h } from '../dom.js';
import { tagEditor } from '../tags/editor.js';
import { t, formatNumber } from '../i18n.js';
import { href, currentQuery } from '../router.js';
import { card } from '../components/card.js';
import { button } from '../components/button.js';
import { field } from '../components/field.js';
import { selectField, textareaField } from '../components/form.js';
import { badge, priorityBadge } from '../components/badge.js';
import { showToast } from '../components/toast.js';
import { loadingState, emptyState, errorState } from '../components/states.js';
import { describeError, reportError } from '../supabase.js';
import { getApplication, updateApplication } from '../applications/api.js';
import { appVerifyNote } from '../offers/verify.js';
import * as act from '../applications/actions.js';
import { perform, showDbError } from '../offers/actions.js';
import { revertStatus } from '../applications/api.js';
import { lbl, APP_STATUS, CHANNEL, OUTCOME, OUTCOME_BY, EVENT, INTERVIEW_FORMAT, LETTER_STATUS, LETTER_SOURCE } from '../offers/labels.js';
import { fmtDate, fmtDateTime } from '../offers/format.js';
import { followUpText } from './pipeline.js';

const row = (label, value) => (value == null || value === '' ? null : [h('dt', {}, label), h('dd', {}, value)]);

function eventText(e) {
  if (e.event_type === 'status_change') {
    if (!e.from_status) return t('app.ev.created', { status: lbl(APP_STATUS, e.to_status) });
    return t(e.reverts_event ? 'app.ev.reverted' : 'app.ev.status', { from: lbl(APP_STATUS, e.from_status), to: lbl(APP_STATUS, e.to_status) });
  }
  if ((e.event_type === 'interview_scheduled' || e.event_type === 'interview_done') && e.to_status) return `${lbl(EVENT, e.event_type)} · ${lbl(APP_STATUS, e.to_status)}`;
  if (e.event_type === 'note' && e.reverts_event) return t('app.ev.follow_up_undone');
  if (e.event_type === 'follow_up_sent' && e.cancelled_at) return t('app.ev.follow_up_cancelled');
  return lbl(EVENT, e.event_type);
}

function interviewState(i) {
  if (i.cancelled_at) return badge(t('interview.state.cancelled'), 'neutral');
  if (i.done_at) return badge(t('interview.state.done'), 'success');
  return badge(t('interview.state.scheduled'), 'medium');
}

export async function renderApplicationDetail(body, ctx) {
  const id = currentQuery().get('id');
  const back = h('a', { class: 'btn btn--secondary btn--sm', href: href('/applications') }, t('app.back'));
  const box = h('div', { class: 'stack' });
  if (!id) { body.replaceChildren(back, emptyState({ title: t('app.not_found'), text: null })); return; }

  async function load() {
    body.replaceChildren(back, loadingState());
    try {
      const data = await getApplication(id);
      if (!ctx.isCurrent()) return;
      if (!data) { body.replaceChildren(back, emptyState({ title: t('app.not_found'), text: null })); return; }
      box.replaceChildren(...view(data), tagEditor('application', id)); // étape 13b : étiquettes en base (D64)
      body.replaceChildren(back, box);
    } catch (err) {
      if (!ctx.isCurrent()) return;
      const info = describeError(err);
      if (info.kind === 'session') { reportError(err); return; }
      body.replaceChildren(back, errorState({ info, onRetry: load }));
    }
  }

  async function save(patch) {
    try { await updateApplication(id, patch); showToast(t('app.toast.saved'), { kind: 'success' }); load(); } catch (err) { showDbError(err); }
  }

  function view({ app: a, events, interviews, letters }) {
    const reload = () => load();
    const closed = a.is_closed;

    // ---------- en-tête : statut et transitions ----------
    const moveId = 'detail-move';
    const move = (a.allowed_next ?? []).length ? h('div', { class: 'field' },
      h('label', { class: 'field__label', for: moveId }, t('app.change_status')),
      (() => {
        const sel = h('select', { id: moveId, class: 'field__input', 'data-move': a.id }, h('option', { value: '' }, t('app.move_to_placeholder')),
          a.allowed_next.map((s) => h('option', { value: s }, lbl(APP_STATUS, s))));
        sel.addEventListener('change', () => { const v = sel.value; sel.value = ''; if (v) act.changeStatus(a, v, { onDone: reload }); });
        return sel;
      })()) : h('p', { class: 'muted' }, t('app.no_transition'));
    const head = h('header', { class: 'card adetail__head' }, h('div', { class: 'card__body' },
      h('h2', { class: 'odetail__title', lang: a.offer_lang || null }, a.title),
      h('p', {}, a.company, ' · ', h('a', { href: href(`/offers/detail?id=${a.offer_id}`) }, t('app.see_offer'))),
      h('div', { class: 'odetail__badges' },
        badge(lbl(APP_STATUS, a.status), closed ? 'neutral' : 'success'),
        a.grade ? priorityBadge(a.grade, { full: true }) : null,
        a.needs_follow_up ? badge(t('pipeline.follow_up_due'), 'medium') : null),
      move,
      a.can_revert ? h('div', { class: 'row' }, button({ label: t('app.undo_status'), variant: 'ghost', size: 'sm', extra: { 'data-action': 'revert' },
        onClick: () => perform({ doIt: () => revertStatus(a.id), doneKey: 'app.toast.status_reverted', onDone: reload }) })) : null));

    // ---------- relances ----------
    const days = field({ label: t('pipeline.follow_up_days'), type: 'number', inputmode: 'numeric', value: a.follow_up_days ?? '', hint: t('app.follow_up_days_hint', { days: a.effective_follow_up_days }) });
    days.input.min = '1'; days.input.max = '60';
    const fu = followUpText(a);
    const followCard = card({ title: t('app.follow_ups'), children: [
      h('p', { 'data-testid': 'next-follow-up' }, fu ?? t(closed || a.status === 'to_apply' ? 'app.no_follow_up_status' : 'app.no_more_follow_up')),
      h('p', { class: 'muted' }, t('app.follow_up_count', { count: a.follow_up_count })),
      a.suggest_no_response ? h('p', { class: 'notice notice--info' }, t('pipeline.suggest_no_response')) : null,
      closed || a.status === 'to_apply' ? null : h('div', { class: 'row' },
        button({ label: t('pipeline.log_follow_up'), variant: a.needs_follow_up ? 'primary' : 'secondary', onClick: () => act.followUpDone(a, { onDone: reload }), extra: { 'data-action': 'follow-up' } }),
        button({ label: t('pipeline.log_response'), variant: 'secondary', onClick: () => act.logEvent(a, 'response_received', { onDone: reload }), extra: { 'data-action': 'response' } }),
        button({ label: t('app.thank_you_sent'), variant: 'secondary', onClick: () => act.logEvent(a, 'thank_you_sent', { onDone: reload }) }),
        a.can_undo_follow_up ? button({ label: t('app.undo_follow_up'), variant: 'ghost', onClick: () => act.undoFollowUp(a, { onDone: reload }), extra: { 'data-action': 'undo-follow-up' } }) : null),
      h('form', { class: 'row adetail__inline', novalidate: true, onsubmit: (e) => { e.preventDefault(); const v = days.input.value.trim(); save({ follow_up_days: v === '' ? null : Number(v) }); } },
        days.root, button({ label: t('action.save'), variant: 'secondary', size: 'sm', type: 'submit' })),
    ] });

    // ---------- entretiens ----------
    const ivList = interviews.length ? h('ul', { class: 'ivs' }, interviews.map((i) => h('li', { class: 'ivs__item', 'data-interview': i.id },
      h('div', { class: 'row' }, h('strong', {}, lbl(APP_STATUS, i.stage)), interviewState(i)),
      h('span', {}, fmtDateTime(i.scheduled_at), ' · ', lbl(INTERVIEW_FORMAT, i.format)),
      i.interviewer ? h('span', { class: 'muted' }, t('interview.with', { name: i.interviewer })) : null,
      i.notes ? h('p', { class: 'desc' }, i.notes) : null,
      !i.done_at && !i.cancelled_at ? h('div', { class: 'row' },
        button({ label: t('pipeline.log_interview_done'), variant: 'primary', size: 'sm', onClick: () => act.completeInterview(i, { onDone: reload }), extra: { 'data-action': 'interview-done' } }),
        button({ label: t('action.edit'), variant: 'secondary', size: 'sm', onClick: () => act.openInterview(a, { interview: i, onDone: reload }) }),
        button({ label: t('interview.cancel'), variant: 'ghost', size: 'sm', onClick: () => act.cancelInterview(i, { onDone: reload }) })) : null)))
      : h('p', { class: 'muted' }, t('interview.none'));
    const ivCard = card({ title: t('interview.title'), children: [ivList,
      closed ? null : h('div', { class: 'row' }, button({ label: t('interview.schedule'), variant: 'secondary', onClick: () => act.openInterview(a, { onDone: reload }), extra: { 'data-action': 'schedule' } }))] });

    // ---------- prochaine action ----------
    const naText = field({ label: t('app.next_action'), value: a.next_action ?? '' });
    naText.input.maxLength = 300;
    const naDate = field({ label: t('app.next_action_date'), type: 'date', value: a.next_action_at ?? '' });
    const naCard = card({ title: t('app.next_action'), children: [
      h('form', { class: 'form', novalidate: true, onsubmit: (e) => { e.preventDefault(); save({ next_action: naText.input.value.trim(), next_action_at: naDate.input.value || null }); } },
        naText.root, naDate.root, h('div', { class: 'row' }, button({ label: t('action.save'), variant: 'secondary', size: 'sm', type: 'submit' })))] });

    // ---------- détails ----------
    const channel = selectField({ label: t('app.form.channel'), value: a.channel ?? '', options: [{ value: '', label: t('field.unknown') }, ...act.CHANNELS.map((c) => ({ value: c, label: lbl(CHANNEL, c) }))],
      onChange: (v) => save({ channel: v || null }) });
    const notes = textareaField({ label: t('field.notes'), rows: 4, value: a.notes ?? '' });
    const infoCard = card({ title: t('app.details'), children: [
      h('dl', { class: 'dl' },
        row(t('app.applied_on'), a.applied_at ? fmtDateTime(a.applied_at) : null),
        row(t('app.status_since'), fmtDateTime(a.status_changed_at)),
        a.outcome_reason ? row(t('app.outcome'), `${lbl(OUTCOME, a.outcome_reason)} · ${lbl(OUTCOME_BY, a.outcome_by)}`) : null,
        row(t('app.outcome_note'), a.outcome_note)),
      channel.root,
      h('form', { class: 'form', novalidate: true, onsubmit: (e) => { e.preventDefault(); save({ notes: notes.input.value }); } },
        notes.root, h('div', { class: 'row' }, button({ label: t('action.save'), variant: 'secondary', size: 'sm', type: 'submit' }))),
      h('div', { class: 'row' }, button({ label: t('app.add_note'), variant: 'ghost', size: 'sm', onClick: () => act.openNote(a, { onDone: reload }) })),
    ] });

    // ---------- lettre (lecture et copie ; génération IA à l'étape 10) ----------
    const letter = letters.find((l) => l.is_current) ?? null;
    const hits = letter?.forbidden_hits ?? [];
    const words = letter ? letter.body.trim().split(/\s+/).filter(Boolean).length : 0;
    const copyBtn = letter ? button({ label: t('action.copy'), variant: 'secondary', size: 'sm', extra: { 'data-action': 'copy-letter' }, onClick: async () => {
      try { await navigator.clipboard.writeText(letter.body); showToast(t('action.copied'), { kind: 'success' }); } catch { showToast(t('letter.copy_failed'), { kind: 'error' }); }
    } }) : null;
    const letterCard = card({ title: t('letter.title'), children: letter ? [
      h('div', { class: 'row' }, badge(lbl(LETTER_STATUS, letter.status), letter.status === 'sent' ? 'success' : 'neutral'),
        h('span', { class: 'muted' }, t('letter.version', { n: letter.version }), ' · ', lbl(LETTER_SOURCE, letter.source), ' · ', t('letter.words', { count: formatNumber(words) }))),
      hits.length ? h('div', { class: 'notice notice--error', role: 'alert', 'data-testid': 'forbidden' },
        h('div', {}, h('p', {}, t('letter.forbidden_found')), h('ul', {}, hits.map((p) => h('li', {}, p))), h('p', {}, t('letter.forbidden_fix')))) : null,
      h('div', { class: 'desc letter', lang: letter.language?.trim() || null, 'data-testid': 'letter-body' }, letter.body),
      h('div', { class: 'row' }, copyBtn,
        letter.status === 'draft' ? button({ label: t('letter.mark_final'), variant: 'secondary', size: 'sm', disabled: hits.length > 0, onClick: () => act.setLetterStatus(letter, 'final', { onDone: reload }), extra: { 'data-action': 'letter-final' } }) : null,
        letter.status !== 'sent' ? button({ label: t('letter.mark_sent'), variant: 'primary', size: 'sm', disabled: hits.length > 0, onClick: () => act.setLetterStatus(letter, 'sent', { onDone: reload }), extra: { 'data-action': 'letter-sent' } }) : null),
      letters.length > 1 ? h('p', { class: 'muted' }, t('letter.older_versions', { count: letters.length - 1 })) : null,
    ] : [h('p', { class: 'muted' }, t('letter.none'))] });

    // ---------- chronologie ----------
    const timeline = card({ title: t('pipeline.timeline'), children: [events.length ? h('ol', { class: 'timeline' }, events.map((e) => h('li', { class: 'timeline__item', 'data-event': e.event_type },
      h('span', { class: 'timeline__date' }, fmtDateTime(e.occurred_at)), h('span', {}, eventText(e)), e.note ? h('span', { class: 'muted' }, e.note) : null)))
      : h('p', { class: 'muted' }, t('app.timeline_empty'))] });

    // étape 11c : mention « clôturée depuis » (ou annonce à confirmer / peut être fermée) lue dans v_offer_verification
    return [head, appVerifyNote(a.offer_id), h('div', { class: 'grid-2' }, followCard, ivCard), h('div', { class: 'grid-2' }, naCard, infoCard), letterCard, timeline];
  }

  return load();
}
