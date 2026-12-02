// « Master & français » : libellés, textes d'échéance et fenêtres de saisie. Chaque enregistrement appelle une fonction de la
// base (0018) : elle contrôle les champs, calcule fenêtre, risque et échéances, et refuse (22023) ce qui n'est pas valable.
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { openModal } from '../components/modal.js';
import { selectField, textareaField } from '../components/form.js';
import { field } from '../components/field.js';
import { showToast } from '../components/toast.js';
import { showDbError } from '../offers/actions.js';
import { fmtDate } from '../offers/format.js';
import { lbl } from '../offers/labels.js';
import { localDay } from '../applications/actions.js';
import * as api from './api.js';

// Valeurs proposées (la base n'accepte que celles-ci). Clés littérales pour le contrôle i18n.
export const STATUSES = ['researching', 'to_apply', 'applied', 'admitted', 'waitlisted', 'rejected'];
export const STATUS = {
  researching: 'master.status.researching', to_apply: 'master.status.to_apply', applied: 'master.status.applied', interview: 'master.status.interview',
  admitted: 'master.status.admitted', waitlisted: 'master.status.waitlisted', rejected: 'master.status.rejected', declined: 'master.status.declined', enrolled: 'master.status.enrolled',
};
export const STATUS_TONE = { researching: 'neutral', to_apply: 'medium', applied: 'low', interview: 'low', admitted: 'success', waitlisted: 'medium', rejected: 'high', declined: 'neutral', enrolled: 'success' };
const LEVELS = ['M2', 'M1', 'MSc', 'MBA', 'other'];
export const LEVEL = { M1: 'master.level_opt.M1', M2: 'master.level_opt.M2', MSc: 'master.level_opt.MSc', MBA: 'master.level_opt.MBA', other: 'master.level_opt.other' };
const FIELDS = ['', 'ai', 'data', 'project_management', 'business', 'other'];
export const FIELD = { '': 'field.unknown', ai: 'master.field_opt.ai', data: 'master.field_opt.data', project_management: 'master.field_opt.project_management', business: 'master.field_opt.business', other: 'master.field_opt.other' };
export const WINDOW = { unknown: 'master.win.unknown', not_open: 'master.win.not_open', open: 'master.win.open', closing_soon: 'master.win.closing_soon', closed: 'master.win.closed' };
export const WINDOW_TONE = { unknown: 'neutral', not_open: 'neutral', open: 'low', closing_soon: 'medium', closed: 'high' };
export const DOC_KINDS = ['cv', 'cover_letter', 'transcripts', 'diplomas', 'language_certificate', 'toeic_score', 'recommendations', 'other'];
export const DOC = {
  cv: 'master.doc.cv', cover_letter: 'master.doc.cover_letter', transcripts: 'master.doc.transcripts', diplomas: 'master.doc.diplomas',
  language_certificate: 'master.doc.language_certificate', toeic_score: 'master.doc.toeic_score', recommendations: 'master.doc.recommendations', other: 'master.doc.other',
};
export const DEADLINE = {
  program_open: 'master.dl.program_open', program_close: 'master.dl.program_close', program_interview: 'master.dl.program_interview', program_result: 'master.dl.program_result',
  french_registration: 'master.dl.french_registration', french_exam: 'master.dl.french_exam', french_results: 'master.dl.french_results', french_results_needed: 'master.dl.french_results_needed',
};
const TEST_KINDS = ['tcf_tp', 'tcf_dap', 'delf', 'dalf', 'tef', 'other'];
export const TEST_KIND = { tcf_tp: 'ftest.kind.tcf_tp', tcf_dap: 'ftest.kind.tcf_dap', delf: 'ftest.kind.delf', dalf: 'ftest.kind.dalf', tef: 'ftest.kind.tef', other: 'ftest.kind.other' };
const TEST_STATUSES = ['planned', 'registered', 'taken', 'result_received', 'cancelled'];
export const TEST_STATUS = { planned: 'ftest.status.planned', registered: 'ftest.status.registered', taken: 'ftest.status.taken', result_received: 'ftest.status.result_received', cancelled: 'ftest.status.cancelled' };
export const RISK = {
  on_track: 'ftest.risk.on_track', too_late: 'ftest.risk.too_late', registration_missed: 'ftest.risk.registration_missed', unknown_results_date: 'ftest.risk.unknown_results_date',
  achieved: 'ftest.risk.achieved', below_target: 'ftest.risk.below_target', cancelled: 'ftest.risk.cancelled',
};
export const RISK_TONE = { on_track: 'low', too_late: 'high', registration_missed: 'high', unknown_results_date: 'medium', achieved: 'success', below_target: 'high', cancelled: 'neutral' };
export const NEXT_STEP = { registration: 'ftest.next.registration', exam: 'ftest.next.exam', results: 'ftest.next.results' };
const CEFR = ['A1', 'A2', 'B1', 'B1+', 'B2', 'C1', 'C2'];
const ERR = { 22023: 'master.error.refused', 23505: 'master.error.exists' };
const TEST_ERR = { 22023: 'ftest.error.refused' };

/** « Établissement — intitulé » (données, jamais traduites). */
export const programLabel = (p) => [p.school, p.program].filter(Boolean).join(' — ');

/** Nom d'une pièce : libellé saisi pour « autre », sinon nom traduit du type. */
export const docName = (d) => (d.kind === 'other' && d.label ? d.label : lbl(DOC, d.kind) + (d.kind !== 'other' && d.label ? ` (${d.label})` : ''));

/** « dans 12 jours », « demain », « aujourd'hui », « en retard de 2 jours » : nombre de jours lu dans la vue. */
export function whenText(days) {
  if (days == null) return '';
  if (days < 0) return t('master.dl.overdue', { days: -days });
  if (days === 0) return t('master.dl.today');
  if (days === 1) return t('master.dl.tomorrow');
  return t('master.dl.in_days', { days });
}

/** Intitulé d'une échéance (vue v_deadlines). */
export function deadlineTitle(d) {
  if (d.kind === 'document') return t('master.dl.document', { name: docName({ kind: d.detail, label: d.label }) });
  return lbl(DEADLINE, d.kind);
}
export const deadlineSubject = (d) => (d.source === 'french_test' ? [lbl(TEST_KIND, d.detail), d.label].filter(Boolean).join(' · ') : [d.school, d.program].filter(Boolean).join(' — '));

/** Période de candidature : dates saisies, ou « à vérifier sur le site officiel » (aucune date n'est devinée). */
export function windowText(p) {
  if (p.dates_to_verify) return t('master.dates_to_verify');
  if (p.application_open && p.application_close) return t('master.window_both', { open: fmtDate(p.application_open), close: fmtDate(p.application_close) });
  if (p.application_close) return t('master.window_close', { close: fmtDate(p.application_close) });
  return t('master.window_open', { open: fmtDate(p.application_open) });
}

const dateField = (label, value, hint) => field({ label, type: 'date', value: value ?? '', hint });
const done = (key, onDone, r) => { onDone?.(r); showToast(t(key), { kind: 'success' }); };

/** Créer ou modifier une formation. Les dates officielles restent vides tant qu'elles ne sont pas vérifiées. */
export function openProgramForm(program = null, { onDone } = {}) {
  const school = field({ label: t('master.form.school'), value: program?.school ?? '', required: true, autocomplete: 'off' });
  const title = field({ label: t('master.form.program'), value: program?.program ?? '', required: true, autocomplete: 'off' });
  const level = selectField({ label: t('master.level'), value: program?.degree_level ?? 'M2', options: LEVELS.map((v) => ({ value: v, label: lbl(LEVEL, v) })) });
  const alt = selectField({ label: t('master.alternance_label'), value: program?.alternance_available == null ? '' : String(program.alternance_available),
    options: [{ value: '', label: t('master.alt_opt.unknown') }, { value: 'true', label: t('master.alt_opt.yes') }, { value: 'false', label: t('master.alt_opt.no') }] });
  const fieldOf = selectField({ label: t('master.field'), value: program?.field ?? '', options: FIELDS.map((v) => ({ value: v, label: t(FIELD[v]) })) });
  const city = field({ label: t('master.city'), value: program?.city ?? '', autocomplete: 'off' });
  const open = dateField(t('master.form.open'), program?.application_open, t('master.form.dates_hint'));
  const close = dateField(t('master.form.close'), program?.application_close, t('master.form.dates_hint'));
  const url = field({ label: t('master.official_link'), type: 'url', inputmode: 'url', value: program?.url ?? '', hint: t('master.official_link_hint'), autocomplete: 'off' });
  const notes = textareaField({ label: t('field.notes'), rows: 3, value: program?.notes ?? '' });
  notes.input.maxLength = 4000;
  openModal({
    title: t(program ? 'master.form.edit_title' : 'master.form.create_title'),
    body: [school.root, title.root, level.root, alt.root, fieldOf.root, city.root, open.root, close.root, url.root, notes.root],
    actions: [
      { label: t('action.cancel'), variant: 'secondary', onClick: (c) => c() },
      { label: t('action.save'), variant: 'primary', extra: { 'data-action': 'save-program' }, onClick: async (c) => {
        school.setError(null); title.setError(null);
        if (!school.input.value.trim()) { school.setError(t('error.required')); school.input.focus(); return; }
        if (!title.input.value.trim()) { title.setError(t('error.required')); title.input.focus(); return; }
        const p = { school: school.input.value.trim(), program: title.input.value.trim(), degree_level: level.value, field: fieldOf.value || null,
          alternance_available: alt.value === '' ? null : alt.value === 'true', city: city.input.value.trim() || null,
          application_open: open.input.value || null, application_close: close.input.value || null, url: url.input.value.trim() || null, notes: notes.input.value.trim() || null };
        if (program) Object.keys(p).forEach((k) => { if ((p[k] ?? null) === (program[k] ?? null)) delete p[k]; });
        c();
        try { done(program ? 'master.toast.saved' : 'master.toast.created', onDone, program ? await api.updateProgram(program.id, p) : await api.createProgram(p)); }
        catch (err) { showDbError(err, ERR); }
      } },
    ],
  });
}

/** Changer le statut. « Déposée » demande la date de dépôt (aujourd'hui par défaut ; la base refuse une date future). */
export function openProgramStatus(program, { onDone } = {}) {
  const status = selectField({ label: t('master.status_label'), value: STATUSES.includes(program.status) ? program.status : 'researching', options: STATUSES.map((v) => ({ value: v, label: lbl(STATUS, v) })) });
  const on = dateField(t('master.status_date'), program.submitted_on ?? localDay(), t('master.status_date_hint'));
  on.input.max = localDay();
  const sync = () => { on.root.hidden = status.value !== 'applied'; };
  status.select.addEventListener('change', sync); sync();
  openModal({
    title: t('master.change_status'), body: [h('p', { class: 'muted' }, programLabel(program)), status.root, on.root],
    actions: [
      { label: t('action.cancel'), variant: 'secondary', onClick: (c) => c() },
      { label: t('action.save'), variant: 'primary', extra: { 'data-action': 'save-status' }, onClick: async (c) => {
        c();
        try { done('master.toast.status', onDone, await api.setProgramStatus(program.id, status.value, status.value === 'applied' ? (on.input.value || null) : null)); }
        catch (err) { showDbError(err, ERR); }
      } },
    ],
  });
}

export async function archiveProgram(program, { onDone } = {}) {
  try {
    const r = await api.archiveProgram(program.id); onDone?.(r);
    showToast(t('master.toast.archived'), { kind: 'success', timeout: 12000, action: { label: t('action.undo'), onClick: () => restoreProgram(program, { onDone }) } });
  } catch (err) { showDbError(err, ERR); }
}
export async function restoreProgram(program, { onDone } = {}) {
  try { done('master.toast.restored', onDone, await api.restoreProgram(program.id)); } catch (err) { showDbError(err, ERR); }
}

/** Ajouter une pièce (type, nom pour « autre », date limite facultative) ou modifier sa date et sa note. */
export function openDocumentForm(programId, doc = null, { onDone } = {}) {
  const kind = selectField({ label: t('master.docs.kind'), value: doc?.kind ?? 'other', options: DOC_KINDS.map((v) => ({ value: v, label: lbl(DOC, v) })) });
  const label = field({ label: t('master.docs.label'), value: doc?.label ?? '', hint: t('master.docs.label_hint'), autocomplete: 'off' });
  const due = dateField(t('master.docs.due_date'), doc?.due_date, t('master.docs.due_hint'));
  const notes = textareaField({ label: t('field.notes'), rows: 2, value: doc?.notes ?? '' });
  notes.input.maxLength = 2000;
  if (doc) kind.select.disabled = true;
  openModal({
    title: doc ? docName(doc) : t('master.docs.add'), body: [kind.root, label.root, due.root, doc ? notes.root : null],
    actions: [
      { label: t('action.cancel'), variant: 'secondary', onClick: (c) => c() },
      { label: t('action.save'), variant: 'primary', extra: { 'data-action': 'save-document' }, onClick: async (c) => {
        label.setError(null);
        if (kind.value === 'other' && !label.input.value.trim()) { label.setError(t('error.required')); label.input.focus(); return; }
        c();
        try {
          if (doc) done('master.docs.toast.saved', onDone, await api.updateDocument(doc.id, { label: label.input.value.trim() || null, due_date: due.input.value || null, notes: notes.input.value.trim() || null }));
          else done('master.docs.toast.added', onDone, await api.addDocument(programId, kind.value, label.input.value.trim() || null, due.input.value || null));
        } catch (err) { showDbError(err, ERR); }
      } },
    ],
  });
}

export async function toggleDocument(doc, checked, { onDone } = {}) {
  try { onDone?.(await api.setDocumentDone(doc.id, checked)); } catch (err) { showDbError(err, ERR); onDone?.(null); }
}
export async function removeDocument(doc, { onDone } = {}) {
  try {
    const r = await api.archiveDocument(doc.id, true); onDone?.(r);
    showToast(t('master.docs.toast.removed'), { kind: 'success', timeout: 12000, action: { label: t('action.undo'), onClick: async () => {
      try { done('master.docs.toast.restored', onDone, await api.archiveDocument(doc.id, false)); } catch (err) { showDbError(err, ERR); }
    } } });
  } catch (err) { showDbError(err, ERR); }
}

/** Créer ou modifier le suivi d'un test de français. Les dates viennent du centre d'examen : elles ne sont jamais devinées. */
export function openFrenchTestForm(test = null, { onDone } = {}) {
  const kind = selectField({ label: t('ftest.f.kind'), value: test?.test_kind ?? 'tcf_tp', options: TEST_KINDS.map((v) => ({ value: v, label: lbl(TEST_KIND, v) })) });
  const target = selectField({ label: t('ftest.f.target'), value: test?.target_level ?? 'B2', options: CEFR.map((v) => ({ value: v, label: v })) });
  const center = field({ label: t('ftest.f.center'), value: test?.center ?? '', autocomplete: 'off' });
  const reg = dateField(t('ftest.registration_deadline'), test?.registration_deadline, t('ftest.f.dates_hint'));
  const exam = dateField(t('ftest.exam_date'), test?.exam_date);
  const expected = dateField(t('ftest.results_expected'), test?.results_expected_date);
  const must = dateField(t('ftest.f.must_have'), test?.must_have_results_by ?? '', t('ftest.f.must_have_hint'));
  const status = selectField({ label: t('ftest.f.status'), value: test?.status ?? 'planned', options: TEST_STATUSES.map((v) => ({ value: v, label: lbl(TEST_STATUS, v) })) });
  const level = selectField({ label: t('ftest.f.result_level'), value: test?.result_level ?? '', options: [{ value: '', label: t('field.unknown') }, ...CEFR.map((v) => ({ value: v, label: v }))] });
  const received = dateField(t('ftest.f.results_received'), test?.results_received_date);
  const cost = field({ label: t('ftest.f.cost'), type: 'number', inputmode: 'numeric', value: test?.cost_eur ?? '' });
  cost.input.min = '0'; cost.input.max = '10000'; cost.input.step = '1';
  const notes = textareaField({ label: t('field.notes'), rows: 3, value: test?.notes ?? '' });
  notes.input.maxLength = 4000;
  const sync = () => { const got = status.value === 'result_received'; level.root.hidden = !got; received.root.hidden = !got; };
  status.select.addEventListener('change', sync); sync();
  openModal({
    title: t(test ? 'ftest.form.edit_title' : 'ftest.form.create_title'),
    body: [kind.root, target.root, center.root, reg.root, exam.root, expected.root, must.root, status.root, level.root, received.root, cost.root, notes.root],
    actions: [
      { label: t('action.cancel'), variant: 'secondary', onClick: (c) => c() },
      { label: t('action.save'), variant: 'primary', extra: { 'data-action': 'save-french-test' }, onClick: async (c) => {
        must.setError(null); cost.setError(null); level.setError(null);
        if (test && !must.input.value) { must.setError(t('error.required')); must.input.focus(); return; }
        const n = cost.input.value.trim() === '' ? null : Number(cost.input.value);
        if (n != null && !(Number.isInteger(n) && n >= 0 && n <= 10000)) { cost.setError(t('ftest.error.cost')); cost.input.focus(); return; }
        if (status.value === 'result_received' && !level.value) { level.setError(t('error.required')); level.select.focus(); return; }
        const p = { test_kind: kind.value, target_level: target.value, center: center.input.value.trim() || null, registration_deadline: reg.input.value || null,
          exam_date: exam.input.value || null, results_expected_date: expected.input.value || null, must_have_results_by: must.input.value || null, status: status.value,
          result_level: level.value || null, results_received_date: received.input.value || null, cost_eur: n, notes: notes.input.value.trim() || null };
        if (test) Object.keys(p).forEach((k) => { if ((p[k] ?? null) === (test[k] ?? null)) delete p[k]; });
        else if (!p.must_have_results_by) delete p.must_have_results_by; // à l'ajout, la base applique sa date par défaut
        c();
        try { done(test ? 'ftest.toast.saved' : 'ftest.toast.created', onDone, test ? await api.updateFrenchTest(test.id, p) : await api.createFrenchTest(p)); }
        catch (err) { showDbError(err, TEST_ERR); }
      } },
    ],
  });
}

export async function archiveFrenchTest(test, { onDone } = {}) {
  try {
    const r = await api.archiveFrenchTest(test.id, true); onDone?.(r);
    showToast(t('ftest.toast.archived'), { kind: 'success', timeout: 12000, action: { label: t('action.undo'), onClick: async () => {
      try { done('ftest.toast.restored', onDone, await api.archiveFrenchTest(test.id, false)); } catch (err) { showDbError(err, TEST_ERR); }
    } } });
  } catch (err) { showDbError(err, TEST_ERR); }
}

/** Alternance de M2 : lier (ou délier, valeur vide) une offre à une formation. La base refuse une offre hors alternance. */
export async function linkOffer(offer, programId, { onDone } = {}) {
  try { done(programId ? 'master.offers.toast.linked' : 'master.offers.toast.unlinked', onDone, await api.linkOffer(offer.id, programId || null)); return true; }
  catch (err) { showDbError(err, { 22023: 'master.offers.error' }); onDone?.(null); return false; }
}

/** Lier un contact « École / université » à une formation : choix du contact (depuis la formation) ou de la formation (depuis le contact). */
export function openContactLink({ programId = null, contactId = null, choices, onDone } = {}) {
  const pick = selectField({ label: t(programId ? 'master.contacts.choose' : 'contacts.link_program_choose'), value: '',
    options: [{ value: '', label: t('contacts.link_choose') }, ...choices] });
  openModal({
    title: t(programId ? 'master.contacts.link' : 'contacts.link_program'), body: [pick.root],
    actions: [
      { label: t('action.cancel'), variant: 'secondary', onClick: (c) => c() },
      { label: t('contacts.link_save'), variant: 'primary', extra: { 'data-action': 'confirm-program-link' }, onClick: async (c) => {
        pick.setError(null);
        if (!pick.value) { pick.setError(t('error.required')); return; }
        c();
        try { done('contacts.toast.linked', onDone, await api.linkContactProgram(contactId ?? pick.value, programId ?? pick.value)); }
        catch (err) { showDbError(err, { 22023: 'master.contacts.error', 23505: 'contacts.error.link_exists' }); }
      } },
    ],
  });
}
