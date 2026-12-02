// Actions du suivi de candidatures : fenêtres de saisie + appel d'une fonction de la base.
// Les transitions proposées viennent de la base (v_pipeline.allowed_next) ; la base revérifie tout et refuse (22023).
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { navigate } from '../router.js';
import { openModal } from '../components/modal.js';
import { selectField, textareaField } from '../components/form.js';
import { field } from '../components/field.js';
import { showToast } from '../components/toast.js';
import { perform, showDbError } from '../offers/actions.js';
import { lbl, APP_STATUS, CHANNEL, OUTCOME, OUTCOME_BY, INTERVIEW_FORMAT } from '../offers/labels.js';
import { fmtDate } from '../offers/format.js';
import * as api from './api.js';

export const CHANNELS = ['company_site', 'easy_apply', 'email', 'recruiter', 'referral', 'linkedin', 'other'];
export const OUTCOMES = ['no_feedback', 'position_filled', 'profile_mismatch', 'experience', 'language', 'salary', 'location', 'work_authorization', 'role_mismatch', 'accepted_other_offer', 'other'];
const STAGES = ['interview_hr', 'interview_manager', 'interview_final'];
const FORMATS = ['video', 'phone', 'onsite'];
const LETTER_ERRORS = { P0001: 'letter.forbidden_blocked' };

/** Date du jour de l'appareil au format AAAA-MM-JJ (valeur proposée dans les champs ; la base contrôle). */
export function localDay(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
/** Valeur d'un champ datetime-local → instant ISO (fuseau de l'appareil). */
const toIso = (v) => (v ? new Date(v).toISOString() : null);
function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso); const p = (n) => String(n).padStart(2, '0');
  return `${localDay(d)}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Message après une relance ou un entretien : prochaine relance calculée par la base. */
function nextFollowUpToast(state, onDone) {
  showToast(state?.next_follow_up_at ? t('app.toast.next_follow_up', { date: fmtDate(state.next_follow_up_at) }) : t('app.toast.no_more_follow_up'), {
    kind: 'success', timeout: state?.can_undo_follow_up ? 12000 : 5000,
    action: state?.can_undo_follow_up ? { label: t('action.undo'), onClick: () => undoFollowUp(state, { onDone }) } : undefined,
  });
}

/** « À postuler » depuis une offre : statut de départ, date, canal, notes. */
export function openCreateApplication(offer, { onDone } = {}) {
  const status = selectField({ label: t('app.form.status'), value: 'to_apply', options: ['to_apply', 'applied'].map((s) => ({ value: s, label: lbl(APP_STATUS, s) })) });
  const date = field({ label: t('app.form.applied_on'), type: 'date', value: localDay(), hint: t('app.form.applied_on_hint') });
  date.input.max = localDay();
  date.root.hidden = true;
  status.select.addEventListener('change', () => { date.root.hidden = status.value !== 'applied'; });
  const channel = selectField({ label: t('app.form.channel'), value: '', options: [{ value: '', label: t('field.unknown') }, ...CHANNELS.map((c) => ({ value: c, label: lbl(CHANNEL, c) }))] });
  const notes = textareaField({ label: t('field.notes'), rows: 3 });
  openModal({
    title: t('app.form.create_title'),
    body: [h('p', { class: 'muted' }, offer.company, ' — ', h('span', { lang: offer.offer_lang || null }, offer.title)), status.root, date.root, channel.root, notes.root],
    actions: [
      { label: t('action.cancel'), variant: 'secondary', onClick: (close) => close() },
      { label: t('offers.to_apply'), variant: 'primary', extra: { 'data-action': 'confirm-create' }, onClick: async (close) => {
        close();
        try {
          const r = await api.createApplication(offer.id, {
            status: status.value, appliedOn: status.value === 'applied' ? (date.input.value || null) : null,
            channel: channel.value || null, notes: notes.input.value.trim() || null,
          });
          onDone?.(r);
          showToast(t(status.value === 'applied' ? 'app.toast.created_applied' : 'app.toast.created'), {
            kind: 'success', timeout: 12000,
            action: { label: t('app.open'), onClick: () => navigate(`/applications/detail?id=${r.id}`) },
          });
        } catch (err) { showDbError(err, { 23505: 'app.error.exists' }); }
      } },
    ],
  });
}

/** Changer de statut. Refus / retrait : motif obligatoire (la base l'exige aussi). Annulation : revert_application_status. */
export function changeStatus(app, target, { onDone } = {}) {
  const run = (opts) => perform({
    doIt: () => api.setStatus(app.id, target, opts),
    undo: () => api.revertStatus(app.id),
    doneKey: 'app.toast.status_changed', onDone,
  });
  if (target !== 'rejected' && target !== 'withdrawn' && !(target === 'applied' && app.status === 'to_apply')) return run({});
  const body = [h('p', {}, t('app.form.move_to', { status: lbl(APP_STATUS, target) }))];
  let reason; let by; let date;
  if (target === 'applied') {
    date = field({ label: t('app.form.applied_on'), type: 'date', value: localDay(), hint: t('app.form.applied_on_hint') });
    date.input.max = localDay();
    body.push(date.root);
  } else {
    reason = selectField({ label: t('app.form.reason'), value: target === 'rejected' ? 'no_feedback' : 'other', options: OUTCOMES.map((o) => ({ value: o, label: lbl(OUTCOME, o) })) });
    body.push(reason.root);
    if (target === 'rejected') {
      by = selectField({ label: t('app.form.decided_by'), value: 'employer', options: ['employer', 'candidate'].map((o) => ({ value: o, label: lbl(OUTCOME_BY, o) })) });
      body.push(by.root);
    }
  }
  const note = textareaField({ label: t('field.notes'), rows: 2 });
  body.push(note.root);
  openModal({
    title: lbl(APP_STATUS, target), body,
    actions: [
      { label: t('action.cancel'), variant: 'secondary', onClick: (close) => close() },
      { label: t('action.save'), variant: target === 'rejected' || target === 'withdrawn' ? 'danger' : 'primary', extra: { 'data-action': 'confirm-status' }, onClick: (close) => {
        close();
        run({ reason: reason?.value ?? null, by: by?.value ?? null, note: note.input.value.trim() || null, appliedOn: date?.input.value || null });
      } },
    ],
  });
  return null;
}

/** « Relance faite » : la base enregistre l'événement et calcule la relance suivante. */
export async function followUpDone(app, { onDone } = {}) {
  try { const r = await api.logFollowUp(app.id); onDone?.(r); nextFollowUpToast(r, onDone); return r; } catch (err) { showDbError(err); return null; }
}

/** D26 : annuler la dernière relance notée (par erreur). La base la garde, la marque annulée et recalcule la suivante. */
export async function undoFollowUp(app, { onDone } = {}) {
  try {
    const r = await api.undoFollowUp(app.id); onDone?.(r);
    showToast(r?.next_follow_up_at ? t('app.toast.follow_up_undone_next', { date: fmtDate(r.next_follow_up_at) }) : t('app.toast.follow_up_undone'), { kind: 'success' });
    return r;
  } catch (err) { showDbError(err, { '22023': 'app.error.nothing_to_undo' }); return null; }
}

export async function logEvent(app, type, { onDone, note } = {}) {
  try { const r = await api.logEvent(app.id, type, note ?? null); onDone?.(r); showToast(t('app.toast.event_logged'), { kind: 'success' }); return r; } catch (err) { showDbError(err); return null; }
}

/** Note libre dans la chronologie. */
export function openNote(app, { onDone } = {}) {
  const note = textareaField({ label: t('field.notes'), rows: 4 });
  openModal({
    title: t('app.add_note'), body: [note.root],
    actions: [
      { label: t('action.cancel'), variant: 'secondary', onClick: (close) => close() },
      { label: t('action.save'), variant: 'primary', onClick: (close) => {
        if (!note.input.value.trim()) { note.setError(t('error.required')); return; }
        close(); logEvent(app, 'note', { onDone, note: note.input.value.trim() });
      } },
    ],
  });
}

/** Planifier (ou modifier) un entretien : étape, date et heure, format, interlocuteur, notes. */
export function openInterview(app, { interview = null, onDone } = {}) {
  const stage = selectField({ label: t('interview.stage'), value: interview?.stage ?? (STAGES.includes(app.status) ? app.status : 'interview_hr'), options: STAGES.map((s) => ({ value: s, label: lbl(APP_STATUS, s) })) });
  if (interview) stage.select.disabled = true;
  const when = field({ label: t('interview.when'), type: 'datetime-local', value: toLocalInput(interview?.scheduled_at) });
  const format = selectField({ label: t('interview.format_label'), value: interview?.format ?? 'video', options: FORMATS.map((f) => ({ value: f, label: lbl(INTERVIEW_FORMAT, f) })) });
  const who = field({ label: t('interview.interviewer'), value: interview?.interviewer ?? '', hint: t('interview.interviewer_hint') });
  const notes = textareaField({ label: t('field.notes'), rows: 3, value: interview?.notes ?? '' });
  openModal({
    title: t(interview ? 'interview.edit' : 'interview.schedule'), body: [stage.root, when.root, format.root, who.root, notes.root],
    actions: [
      { label: t('action.cancel'), variant: 'secondary', onClick: (close) => close() },
      { label: t('action.save'), variant: 'primary', extra: { 'data-action': 'confirm-interview' }, onClick: async (close) => {
        if (!when.input.value) { when.setError(t('error.required')); return; }
        close();
        const data = { stage: stage.value, at: toIso(when.input.value), format: format.value, interviewer: who.input.value.trim(), notes: notes.input.value.trim() };
        try {
          const r = interview ? await api.updateInterview(interview.id, data) : await api.scheduleInterview(app.id, data);
          onDone?.(r); showToast(t('interview.saved'), { kind: 'success' });
        } catch (err) { showDbError(err); }
      } },
    ],
  });
}

export async function completeInterview(interview, { onDone } = {}) {
  try { const r = await api.completeInterview(interview.id); onDone?.(r); nextFollowUpToast(r); } catch (err) { showDbError(err); }
}
export async function cancelInterview(interview, { onDone } = {}) {
  try { const r = await api.cancelInterview(interview.id); onDone?.(r); showToast(t('interview.cancelled'), { kind: 'success' }); } catch (err) { showDbError(err); }
}

/** Statut de la lettre : la base refuse « finale » / « envoyée » si une formule interdite est présente. */
export async function setLetterStatus(letter, status, { onDone } = {}) {
  try { const r = await api.setLetterStatus(letter.id, status); onDone?.(r); showToast(t('letter.status_saved'), { kind: 'success' }); } catch (err) { showDbError(err, LETTER_ERRORS); }
}
