// Fiche contact : coordonnées, relance (calculée par la base), historique des interactions, notes, liens, archivage, anonymisation.
import { h } from '../dom.js';
import { tagEditor } from '../tags/editor.js';
import { t, formatDate } from '../i18n.js';
import { href, currentQuery } from '../router.js';
import { card } from '../components/card.js';
import { button } from '../components/button.js';
import { field } from '../components/field.js';
import { badge } from '../components/badge.js';
import { showToast } from '../components/toast.js';
import { loadingState, emptyState, errorState } from '../components/states.js';
import { describeError, reportError } from '../supabase.js';
import { getContact, updateContact } from '../contacts/api.js';
import * as act from '../contacts/actions.js';
import { showDbError } from '../offers/actions.js';
import { lbl, APP_STATUS } from '../offers/labels.js';
import { fmtDateTime, safeUrl } from '../offers/format.js';
import { listActivePrograms } from '../master/api.js';
import { openContactLink, programLabel } from '../master/actions.js';

const LANG_LABEL = { en: 'lang.en', fr: 'lang.fr', de: 'lang.de', es: 'lang.es', ko: 'lang.ko' };
const row = (label, value) => (value == null || value === '' ? null : [h('dt', {}, label), h('dd', {}, value)]);

function eventText(e) {
  const main = e.event_type === 'follow_up_sent'
    ? (e.channel ? t('contacts.ev.follow_up_via', { channel: lbl(act.CHANNEL, e.channel) }) : t('contacts.ev.follow_up'))
    : lbl(act.CHANNEL, e.event_type);
  return e.cancelled_at ? `${main} ${t('contacts.ev.cancelled')}` : main;
}

export async function renderContactDetail(body, ctx) {
  const id = currentQuery().get('id');
  const back = h('a', { class: 'btn btn--secondary btn--sm', href: href('/contacts') }, t('contacts.back'));
  const box = h('div', { class: 'stack' });
  if (!id) { body.replaceChildren(back, emptyState({ title: t('contacts.not_found'), text: null })); return; }

  async function load() {
    body.replaceChildren(back, loadingState());
    try {
      const data = await getContact(id);
      if (!ctx.isCurrent()) return;
      if (!data) { body.replaceChildren(back, emptyState({ title: t('contacts.not_found'), text: null })); return; }
      box.replaceChildren(...view(data), ...(data.contact.is_anonymized ? [] : [tagEditor('contact', id)])); // étape 13b : D64 (pas d'étiquette sur un contact anonymisé)
      body.replaceChildren(back, box);
    } catch (err) {
      if (!ctx.isCurrent()) return;
      const info = describeError(err);
      if (info.kind === 'session') { reportError(err); return; }
      body.replaceChildren(back, errorState({ info, onRetry: load }));
    }
  }

  function view({ contact: c, events, links, defaultDays }) {
    const reload = () => load();
    const active = !c.is_archived && !c.is_anonymized;

    // ---------- en-tête ----------
    const actions = [];
    if (!c.is_anonymized) actions.push(button({ label: t('action.edit'), variant: 'secondary', onClick: () => act.openContactForm(c, { onDone: reload }), extra: { 'data-action': 'edit-contact' } }));
    if (active) actions.push(button({ label: t('contacts.log_interaction'), variant: 'secondary', onClick: () => act.openInteraction(c, { onDone: reload }), extra: { 'data-action': 'log-interaction' } }));
    if (!c.is_archived) actions.push(button({ label: t('contacts.archive'), variant: 'ghost', onClick: () => act.archive(c, { onDone: reload }), extra: { 'data-action': 'archive' } }));
    if (c.is_archived && !c.is_anonymized) actions.push(button({ label: t('contacts.restore'), variant: 'secondary', onClick: () => act.restore(c, { onDone: reload }), extra: { 'data-action': 'restore' } }));
    if (!c.is_anonymized) actions.push(button({ label: t('contacts.anonymise'), variant: 'danger', onClick: () => act.openAnonymize(c, { onDone: reload }), extra: { 'data-action': 'anonymise' } }));
    const head = h('header', { class: 'card adetail__head' }, h('div', { class: 'card__body' },
      h('h2', { class: 'odetail__title', 'data-testid': 'contact-name' }, act.displayName(c)),
      h('p', {}, [c.role_title, c.company].filter(Boolean).join(' · ') || t('field.unknown')),
      h('div', { class: 'odetail__badges' }, badge(lbl(act.CONTACT_TYPE, c.contact_type), 'neutral'),
        c.is_anonymized ? badge(t('contacts.anonymised'), 'neutral') : c.is_archived ? badge(t('contacts.archived'), 'neutral') : null,
        c.needs_follow_up ? badge(t('pipeline.follow_up_due'), 'medium') : null),
      c.is_anonymized ? h('p', { class: 'notice notice--info' }, t('contacts.anonymised_notice')) : null,
      h('div', { class: 'row' }, actions)));

    // ---------- relance ----------
    const days = field({ label: t('contacts.f.follow_up_days'), type: 'number', inputmode: 'numeric', value: c.follow_up_days ?? '', hint: t('contacts.f.follow_up_days_hint', { days: defaultDays ?? c.effective_follow_up_days }) });
    days.input.min = '1'; days.input.max = '365';
    const save = async (patch) => { try { await updateContact(c.id, patch); showToast(t('contacts.toast.saved'), { kind: 'success' }); load(); } catch (err) { showDbError(err, { 22023: 'contacts.error.refused' }); } };
    const followCard = card({ title: t('contacts.follow_up_title'), children: [
      h('p', { 'data-testid': 'contact-next' }, act.followUpLine(c)),
      h('p', { class: 'muted', 'data-testid': 'contact-rule' }, t(c.follow_up_basis === 'created' ? 'contacts.delay_created' : 'contacts.delay', { days: c.effective_follow_up_days })),
      active ? h('div', { class: 'row' },
        button({ label: t('contacts.follow_up_done'), variant: c.needs_follow_up ? 'primary' : 'secondary', onClick: () => act.openInteraction(c, { onDone: reload, followUp: true }), extra: { 'data-action': 'contact-follow-up' } }),
        c.can_undo_follow_up ? button({ label: t('contacts.undo_follow_up'), variant: 'ghost', onClick: () => act.undoFollowUp(c, { onDone: reload }), extra: { 'data-action': 'undo-contact-follow-up' } }) : null) : null,
      c.is_anonymized ? null : h('form', { class: 'row adetail__inline', novalidate: true, onsubmit: (e) => {
        e.preventDefault(); const v = days.input.value.trim();
        if (v !== '' && !(Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 365)) { days.setError(t('contacts.error.days')); return; }
        save({ follow_up_days: v === '' ? null : Number(v) });
      } }, days.root, button({ label: t('action.save'), variant: 'secondary', size: 'sm', type: 'submit', extra: { 'data-action': 'save-delay' } })),
    ] });

    // ---------- coordonnées ----------
    const li = safeUrl(c.linkedin_url);
    const coordCard = card({ title: t('contacts.coordinates'), children: [
      (c.email || c.phone || li || c.preferred_language) ? h('dl', { class: 'dl' },
        row(t('contacts.f.email'), c.email ? h('a', { href: `mailto:${c.email}` }, c.email) : null),
        row(t('contacts.f.phone'), c.phone ? h('a', { href: `tel:${c.phone.replace(/[^\d+]/g, '')}` }, c.phone) : null),
        row(t('contacts.f.linkedin'), li ? h('a', { href: li, target: '_blank', rel: 'noopener noreferrer' }, t('contacts.open_linkedin')) : null),
        row(t('contacts.f.language'), c.preferred_language ? t(LANG_LABEL[c.preferred_language.trim()] ?? 'field.unknown') : null))
        : h('p', { class: 'muted' }, t('contacts.no_coordinates')),
      h('p', { 'data-testid': 'contact-last' }, c.last_interaction_at
        ? t('contacts.last_line', { date: fmtDateTime(c.last_interaction_at), channel: c.last_interaction_kind ? lbl(act.CHANNEL, c.last_interaction_kind) : '—' })
        : t('contacts.never')),
      h('p', { class: 'muted' }, t('contacts.created_on', { date: formatDate(new Date(c.created_at)) })),
    ] });

    // ---------- notes ----------
    const notesCard = card({ title: t('contacts.f.notes'), children: [c.notes ? h('p', { class: 'desc' }, c.notes) : h('p', { class: 'muted' }, t('contacts.no_notes'))] });

    // ---------- liens ----------
    const linkList = links.length ? h('ul', { class: 'clinks' }, links.map((l) => h('li', { class: 'clinks__item', 'data-link': l.id, 'data-kind': l.link_kind },
      h('div', { class: 'clinks__main' },
        h('a', { class: 'acard__title', href: href(l.link_kind === 'program' ? `/master/detail?id=${l.master_project_id}` : l.application_ref ? `/applications/detail?id=${l.application_ref}` : `/offers/detail?id=${l.offer_ref}`), lang: l.offer_lang || null }, l.title),
        h('span', { class: 'acard__company' }, l.company, ' · ', t(l.link_kind === 'program' ? 'contacts.link_kind.program' : l.link_kind === 'application' ? 'contacts.link_kind.application' : 'contacts.link_kind.offer'),
          l.application_status ? ` · ${lbl(APP_STATUS, l.application_status)}` : '')),
      c.is_anonymized ? null : button({ label: t('contacts.unlink'), variant: 'ghost', size: 'sm', onClick: () => act.unlink(l.id, { onDone: reload }), extra: { 'data-action': 'unlink' } }))))
      : h('p', { class: 'muted' }, t('contacts.links_empty'));
    const linksCard = card({ title: t('contacts.links'), children: [
      h('p', { class: 'muted', 'data-testid': 'linked-count' }, t('contacts.linked_count', { apps: c.linked_applications ?? 0, offers: c.linked_offers ?? 0 })),
      linkList,
      c.is_anonymized ? null : h('div', { class: 'row' }, button({ label: t('contacts.link_add'), variant: 'secondary', onClick: () => act.openLink(c, { onDone: reload }), extra: { 'data-action': 'link' } }),
        // Étape 08 : un contact « École / université » se lie aussi à une formation (la base refuse les autres types).
        c.contact_type === 'school' ? button({ label: t('contacts.link_program'), variant: 'secondary', extra: { 'data-action': 'link-program' }, onClick: async () => {
          try {
            const programs = await listActivePrograms();
            if (!programs.length) { showToast(t('contacts.link_program_none'), { kind: 'info' }); return; }
            openContactLink({ contactId: c.id, choices: programs.map((m) => ({ value: m.id, label: programLabel(m) })), onDone: reload });
          } catch (err) { showDbError(err); }
        } }) : null)] });

    // ---------- historique ----------
    const history = card({ title: t('contacts.interactions'), children: [events.length ? h('ol', { class: 'timeline' }, events.map((e) => h('li', { class: `timeline__item${e.cancelled_at ? ' timeline__item--cancelled' : ''}`, 'data-event': e.event_type },
      h('span', { class: 'timeline__date' }, fmtDateTime(e.occurred_at)), h('span', {}, eventText(e)), e.note ? h('span', { class: 'muted' }, e.note) : null)))
      : h('p', { class: 'muted' }, t('contacts.interactions_empty'))] });

    return [head, h('div', { class: 'grid-2' }, followCard, coordCard), history, h('div', { class: 'grid-2' }, linksCard, notesCard)];
  }

  return load();
}
