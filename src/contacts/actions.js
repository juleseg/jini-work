// Actions sur les contacts : fenêtres de saisie + appel d'une fonction de la base (0016, 0017).
// La base contrôle les formats, calcule la relance (délai par défaut des réglages, report au lundi ; sans interaction :
// à partir de la date de création, D30) et journalise ; elle refuse (22023).
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { navigate } from '../router.js';
import { openModal } from '../components/modal.js';
import { selectField, textareaField, checkGroup } from '../components/form.js';
import { field } from '../components/field.js';
import { showToast } from '../components/toast.js';
import { showDbError } from '../offers/actions.js';
import { fmtDate } from '../offers/format.js';
import { localDay } from '../applications/actions.js';
import { lbl, APP_STATUS } from '../offers/labels.js';
import * as api from './api.js';

// Valeurs proposées (la base n'accepte que celles-ci). Clés littérales pour le contrôle i18n.
export const TYPES = ['recruiter_internal', 'recruiter_agency', 'hiring_manager', 'network', 'referrer', 'school']; // D31 : école / université
export const CONTACT_TYPE = {
  recruiter_internal: 'contact_type.recruiter_internal', recruiter_agency: 'contact_type.recruiter_agency', hiring_manager: 'contact_type.hiring_manager',
  network: 'contact_type.network', referrer: 'contact_type.referrer', employee: 'contact_type.employee', school: 'contact_type.school', other: 'contact_type.other',
};
export const CHANNELS = ['email', 'call', 'linkedin_message', 'meeting', 'note'];
export const FOLLOW_UP_CHANNELS = ['email', 'call', 'linkedin_message', 'meeting'];
export const CHANNEL = {
  email: 'contacts.channel.email', call: 'contacts.channel.call', linkedin_message: 'contacts.channel.linkedin_message',
  meeting: 'contacts.channel.meeting', note: 'contacts.channel.note', follow_up_sent: 'contacts.channel.follow_up_sent',
};
const LANGS = ['', 'en', 'fr', 'de', 'es', 'ko'];
const LANG_LABEL = { '': 'field.unknown', en: 'lang.en', fr: 'lang.fr', de: 'lang.de', es: 'lang.es', ko: 'lang.ko' };
const ERRORS = { 22023: 'contacts.error.refused', 23505: 'contacts.error.link_exists' };

/** Nom affiché : un contact anonymisé n'a plus de nom. */
export const displayName = (c) => (c.is_anonymized || !c.full_name ? t('contacts.anonymised_name') : c.full_name);

/** Ligne « relance » : en retard / aujourd'hui / date prévue / aucune. Valeurs lues dans la vue. */
export function followUpLine(c) {
  if (c.is_archived) return t('contacts.no_follow_up_archived');
  if (!c.next_follow_up_at) return t('contacts.no_follow_up');
  if (c.days_overdue > 0) return t('contacts.overdue', { days: c.days_overdue, date: fmtDate(c.next_follow_up_at) });
  if (c.days_overdue === 0) return t('contacts.due_today');
  return t('contacts.follow_up_on', { date: fmtDate(c.next_follow_up_at) });
}

function dayToIso(v) { // date du jour → maintenant ; autre jour → midi heure de l'appareil (la base refuse le futur)
  if (!v || v === localDay()) return null;
  return new Date(`${v}T12:00`).toISOString();
}

function nextToast(r, doneKey, noneKey, undo) {
  showToast(r?.next_follow_up_at ? t(doneKey, { date: fmtDate(r.next_follow_up_at) }) : t(noneKey), {
    kind: 'success', timeout: undo ? 12000 : 5000, action: undo ? { label: t('action.undo'), onClick: undo } : undefined,
  });
}

/** Créer ou modifier un contact. Rappel sur les données de tiers dans le formulaire. */
export function openContactForm(contact = null, { onDone } = {}) {
  const name = field({ label: t('contacts.f.full_name'), value: contact?.full_name ?? '', required: true, autocomplete: 'off' });
  const company = field({ label: t('contacts.f.company'), value: contact?.company ?? '', autocomplete: 'off' });
  const role = field({ label: t('contacts.f.role'), value: contact?.role_title ?? '', autocomplete: 'off' });
  const type = selectField({ label: t('contacts.f.type'), value: TYPES.includes(contact?.contact_type) ? contact.contact_type : 'recruiter_internal', options: TYPES.map((v) => ({ value: v, label: lbl(CONTACT_TYPE, v) })) });
  const email = field({ label: t('contacts.f.email'), type: 'email', value: contact?.email ?? '', inputmode: 'email', autocomplete: 'off' });
  const phone = field({ label: t('contacts.f.phone'), type: 'tel', value: contact?.phone ?? '', inputmode: 'tel', autocomplete: 'off' });
  const linkedin = field({ label: t('contacts.f.linkedin'), type: 'url', value: contact?.linkedin_url ?? '', inputmode: 'url', autocomplete: 'off', hint: t('contacts.f.linkedin_hint') });
  const lang = selectField({ label: t('contacts.f.language'), value: (contact?.preferred_language ?? '').trim(), options: LANGS.map((l) => ({ value: l, label: t(LANG_LABEL[l]) })) });
  const notes = textareaField({ label: t('contacts.f.notes'), rows: 3, value: contact?.notes ?? '', hint: t('contacts.f.notes_hint') });
  notes.input.maxLength = 2000;
  const privacy = h('div', { class: 'notice notice--info', 'data-testid': 'privacy-notice' },
    h('div', {}, h('p', {}, h('strong', {}, t('contacts.privacy_title'))), h('p', {}, t('contacts.privacy'))));
  const inputs = { full_name: name, company, role_title: role, email, phone, linkedin_url: linkedin };
  openModal({
    title: t(contact ? 'contacts.form.edit_title' : 'contacts.form.create_title'),
    body: [privacy, name.root, company.root, role.root, type.root, email.root, phone.root, linkedin.root, lang.root, notes.root],
    actions: [
      { label: t('action.cancel'), variant: 'secondary', onClick: (close) => close() },
      { label: t('action.save'), variant: 'primary', extra: { 'data-action': 'save-contact' }, onClick: async (close) => {
        name.setError(null);
        if (!name.input.value.trim()) { name.setError(t('error.required')); name.input.focus(); return; }
        const p = { contact_type: type.value, preferred_language: lang.value || null, notes: notes.input.value };
        Object.entries(inputs).forEach(([k, f]) => { p[k] = f.input.value.trim(); });
        // modification : on n'envoie que les champs changés (la base journalise ces noms de champs)
        if (contact) Object.keys(p).forEach((k) => { if ((p[k] || null) === ((contact[k] ?? '').toString().trim() || null)) delete p[k]; });
        close();
        try {
          const r = contact ? await api.updateContact(contact.id, p) : await api.createContact(p);
          onDone?.(r);
          showToast(t(contact ? 'contacts.toast.saved' : 'contacts.toast.created'), {
            kind: 'success', timeout: contact ? 5000 : 12000,
            action: contact ? undefined : { label: t('contacts.open'), onClick: () => navigate(`/contacts/detail?id=${r.id}`) },
          });
        } catch (err) { showDbError(err, ERRORS); }
      } },
    ],
  });
}

/** Noter une interaction : date, canal, résumé. */
export function openInteraction(contact, { onDone, followUp = false } = {}) {
  const channels = followUp ? FOLLOW_UP_CHANNELS : CHANNELS;
  const channel = selectField({ label: t('contacts.form.channel'), value: 'email', options: channels.map((c) => ({ value: c, label: lbl(CHANNEL, c) })) });
  const date = field({ label: t('contacts.form.date'), type: 'date', value: localDay(), hint: t('contacts.form.date_hint') });
  date.input.max = localDay();
  const note = textareaField({ label: t('contacts.form.summary'), rows: 3, hint: t('contacts.form.summary_hint') });
  note.input.maxLength = 2000;
  openModal({
    title: t(followUp ? 'contacts.follow_up_done' : 'contacts.log_interaction'),
    body: [h('p', { class: 'muted' }, displayName(contact)), channel.root, date.root, note.root],
    actions: [
      { label: t('action.cancel'), variant: 'secondary', onClick: (close) => close() },
      { label: t('action.save'), variant: 'primary', extra: { 'data-action': 'confirm-interaction' }, onClick: async (close) => {
        close();
        const at = dayToIso(date.input.value);
        const text = note.input.value.trim() || null;
        try {
          const r = followUp ? await api.logFollowUp(contact.id, channel.value, text, at) : await api.logInteraction(contact.id, channel.value, text, at);
          onDone?.(r);
          if (followUp) nextToast(r, 'contacts.toast.follow_up', 'contacts.toast.no_next', r?.can_undo_follow_up ? () => undoFollowUp(contact, { onDone }) : null);
          else nextToast(r, 'contacts.toast.interaction', 'contacts.toast.no_next', null);
        } catch (err) { showDbError(err, ERRORS); }
      } },
    ],
  });
}

/** « J'ai relancé » en un geste (depuis la liste ou « À faire aujourd'hui ») ; canal non précisé. */
export async function followUpDone(contact, { onDone } = {}) {
  try {
    const r = await api.logFollowUp(contact.id);
    onDone?.(r);
    nextToast(r, 'contacts.toast.follow_up', 'contacts.toast.no_next', () => undoFollowUp(contact, { onDone }));
    return r;
  } catch (err) { showDbError(err, ERRORS); return null; }
}

/** Annuler la dernière relance notée : la base la garde (annulée), recalcule la dernière interaction et la suivante. */
export async function undoFollowUp(contact, { onDone } = {}) {
  try {
    const r = await api.undoFollowUp(contact.id);
    onDone?.(r);
    nextToast(r, 'contacts.toast.undone', 'contacts.toast.undone_none', null);
    return r;
  } catch (err) { showDbError(err, { 22023: 'contacts.error.nothing_to_undo' }); return null; }
}

export async function archive(contact, { onDone } = {}) {
  try {
    const r = await api.archiveContact(contact.id); onDone?.(r);
    showToast(t('contacts.toast.archived'), { kind: 'success', timeout: 12000, action: { label: t('action.undo'), onClick: () => restore(contact, { onDone }) } });
  } catch (err) { showDbError(err, ERRORS); }
}
export async function restore(contact, { onDone } = {}) {
  try { const r = await api.restoreContact(contact.id); onDone?.(r); showToast(t('contacts.toast.restored'), { kind: 'success' }); } catch (err) { showDbError(err, ERRORS); }
}

/** Anonymiser : confirmation explicite (case à cocher), irréversible. La base exige aussi la confirmation. */
export function openAnonymize(contact, { onDone } = {}) {
  const confirm = checkGroup({ legend: t('contacts.anonymise_title'), options: [{ value: 'yes', label: t('contacts.anonymise_confirm') }] });
  const err = h('p', { class: 'field__error', hidden: true }, t('contacts.anonymise_required'));
  openModal({
    title: t('contacts.anonymise_title'),
    body: [h('p', {}, t('contacts.anonymise_text')), confirm.root, err],
    actions: [
      { label: t('action.cancel'), variant: 'secondary', onClick: (close) => close() },
      { label: t('contacts.anonymise'), variant: 'danger', extra: { 'data-action': 'confirm-anonymise' }, onClick: async (close) => {
        if (!confirm.getValues().includes('yes')) { err.hidden = false; return; }
        close();
        try { const r = await api.anonymizeContact(contact.id); onDone?.(r); showToast(t('contacts.toast.anonymised'), { kind: 'success' }); } catch (e) { showDbError(e, ERRORS); }
      } },
    ],
  });
}

/** Lier une candidature ou une offre. Les choix viennent de la base ; la base refuse un lien en double (23505). */
export async function openLink(contact, { onDone } = {}) {
  let targets;
  try { targets = await api.loadLinkTargets(); } catch (e) { showDbError(e); return; }
  const kind = selectField({ label: t('contacts.link_kind_label'), value: targets.apps.length ? 'application' : 'offer',
    options: [{ value: 'application', label: t('contacts.link_kind.application') }, { value: 'offer', label: t('contacts.link_kind.offer') }] });
  const app = selectField({ label: t('contacts.link_kind.application'), value: '', options: [{ value: '', label: t('contacts.link_choose') },
    ...targets.apps.map((a) => ({ value: a.id, label: `${a.company} — ${a.title} (${lbl(APP_STATUS, a.status)})` }))] });
  const offer = selectField({ label: t('contacts.link_kind.offer'), value: '', options: [{ value: '', label: t('contacts.link_choose') },
    ...targets.offers.map((o) => ({ value: o.id, label: `${o.company} — ${o.title}` }))] });
  const sync = () => { app.root.hidden = kind.value !== 'application'; offer.root.hidden = kind.value !== 'offer'; };
  kind.select.addEventListener('change', sync); sync();
  openModal({
    title: t('contacts.link_add'), body: [h('p', { class: 'muted' }, displayName(contact)), kind.root, app.root, offer.root],
    actions: [
      { label: t('action.cancel'), variant: 'secondary', onClick: (close) => close() },
      { label: t('contacts.link_save'), variant: 'primary', extra: { 'data-action': 'confirm-link' }, onClick: async (close) => {
        const target = kind.value === 'application' ? app : offer;
        target.setError(null);
        if (!target.value) { target.setError(t('error.required')); return; }
        close();
        try {
          const r = await api.linkContact(contact.id, kind.value === 'application' ? { applicationId: target.value } : { offerId: target.value });
          onDone?.(r);
          showToast(t('contacts.toast.linked'), { kind: 'success', timeout: 12000, action: { label: t('action.undo'), onClick: () => unlink(r.link_id, { onDone }) } });
        } catch (e) { showDbError(e, ERRORS); }
      } },
    ],
  });
}

export async function unlink(linkId, { onDone } = {}) {
  try { const r = await api.unlinkContact(linkId); onDone?.(r); showToast(t('contacts.toast.unlinked'), { kind: 'success' }); } catch (e) { showDbError(e, ERRORS); }
}
