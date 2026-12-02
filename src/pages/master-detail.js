// Fiche formation : période de candidature (ou « à vérifier sur le site officiel »), statut, pièces à cocher avec date limite,
// échéances, contacts de l'établissement, offres d'alternance liées, notes. Tout est calculé et contrôlé par la base (0018).
import { h } from '../dom.js';
import { t, formatNumber } from '../i18n.js';
import { href, currentQuery } from '../router.js';
import { card } from '../components/card.js';
import { button } from '../components/button.js';
import { badge } from '../components/badge.js';
import { loadingState, emptyState, errorState } from '../components/states.js';
import { describeError, reportError } from '../supabase.js';
import { getProgram } from '../master/api.js';
import * as act from '../master/actions.js';
import { unlink as unlinkContact, displayName } from '../contacts/actions.js';
import { deadlineList } from './master.js';
import { lbl, APP_STATUS } from '../offers/labels.js';
import { fmtDate, safeUrl } from '../offers/format.js';

function dueLine(d) {
  if (d.is_done) return t('master.docs.done_on', { date: fmtDate(d.done_at) });
  if (!d.effective_due_date) return t('master.docs.no_due');
  const base = d.uses_program_deadline ? t('master.docs.due_program', { date: fmtDate(d.effective_due_date) }) : t('master.docs.due', { date: fmtDate(d.effective_due_date) });
  return `${base} · ${act.whenText(d.days_left)}`;
}

export async function renderMasterDetail(body, ctx) {
  const id = currentQuery().get('id');
  const back = h('a', { class: 'btn btn--secondary btn--sm', href: href('/master') }, t('master.back'));
  const box = h('div', { class: 'stack' });
  if (!id) { body.replaceChildren(back, emptyState({ title: t('master.not_found'), text: null })); return; }

  async function load({ quiet = false } = {}) {
    if (!quiet) body.replaceChildren(back, loadingState());
    try {
      const data = await getProgram(id);
      if (!ctx.isCurrent()) return;
      if (!data) { body.replaceChildren(back, emptyState({ title: t('master.not_found'), text: null })); return; }
      box.replaceChildren(...view(data));
      body.replaceChildren(back, box);
    } catch (err) {
      if (!ctx.isCurrent()) return;
      const info = describeError(err);
      if (info.kind === 'session') { reportError(err); return; }
      body.replaceChildren(back, errorState({ info, onRetry: load }));
    }
  }

  function view({ program: p, documents, deadlines, offers, contacts, linkable }) {
    const reload = () => load({ quiet: true });
    const site = safeUrl(p.url);
    const alt = p.alternance_available == null ? 'master.alt.unknown' : p.alternance_available ? 'master.alt.yes' : 'master.alt.no';

    const actions = p.is_archived
      ? [button({ label: t('master.restore'), variant: 'secondary', onClick: () => act.restoreProgram(p, { onDone: reload }), extra: { 'data-action': 'restore-program' } })]
      : [button({ label: t('master.change_status'), variant: 'primary', onClick: () => act.openProgramStatus(p, { onDone: reload }), extra: { 'data-action': 'change-status' } }),
        button({ label: t('action.edit'), variant: 'secondary', onClick: () => act.openProgramForm(p, { onDone: reload }), extra: { 'data-action': 'edit-program' } }),
        button({ label: t('master.archive'), variant: 'ghost', onClick: () => act.archiveProgram(p, { onDone: reload }), extra: { 'data-action': 'archive-program' } })];
    const head = h('header', { class: 'card adetail__head' }, h('div', { class: 'card__body' },
      h('h2', { class: 'odetail__title', 'data-testid': 'program-name' }, p.program),
      h('p', {}, [p.school, p.city].filter(Boolean).join(' · ')),
      h('div', { class: 'odetail__badges' }, h('span', { 'data-testid': 'program-status' }, badge(lbl(act.STATUS, p.status), act.STATUS_TONE[p.status] ?? 'neutral')),
        badge(lbl(act.LEVEL, p.degree_level), 'neutral'), badge(t(alt), 'neutral'), p.field ? badge(lbl(act.FIELD, p.field), 'neutral') : null,
        p.is_archived ? badge(t('master.archived'), 'neutral') : null),
      h('div', { class: 'row' }, actions, site ? h('a', { class: 'btn btn--secondary', href: site, target: '_blank', rel: 'noopener noreferrer' }, t('master.official_site')) : null)));

    const windowCard = card({ title: t('master.application_window'), children: [
      h('p', { 'data-testid': 'program-window', class: p.dates_to_verify ? 'notice notice--info' : null }, act.windowText(p)),
      p.window_state && !p.dates_to_verify ? h('p', {}, badge(lbl(act.WINDOW, p.window_state), act.WINDOW_TONE[p.window_state] ?? 'neutral'),
        p.days_to_close != null ? ` ${act.whenText(p.days_to_close)}` : '') : null,
      p.submitted_on ? h('p', { 'data-testid': 'program-submitted' }, t('master.submitted_on', { date: fmtDate(p.submitted_on) })) : null,
      !site ? h('p', { class: 'muted' }, t('master.no_link')) : null] });

    const docsCard = card({ title: t('master.docs.title'), children: [
      h('p', { class: 'muted', 'data-testid': 'program-docs' }, t('master.docs_progress', { done: formatNumber(p.documents_done), total: formatNumber(p.documents_total) }),
        p.documents_late > 0 ? [' · ', t('master.docs_late', { count: formatNumber(p.documents_late) })] : null),
      documents.length ? h('ul', { class: 'checklist' }, documents.map((d) => {
        const box = h('input', { type: 'checkbox', checked: d.is_done, disabled: p.is_archived, 'data-action': 'toggle-document' });
        box.addEventListener('change', () => act.toggleDocument(d, box.checked, { onDone: reload }));
        return h('li', { class: `checklist__item${d.is_late ? ' checklist__item--late' : ''}`, 'data-document': d.id, 'data-kind': d.kind },
          h('label', { class: 'choice choice--compact checklist__label' }, box, h('span', {}, act.docName(d))),
          h('span', { class: 'checklist__due', 'data-testid': 'doc-due' }, d.is_late ? badge(t('today.late'), 'high') : null, ' ', dueLine(d)),
          d.notes ? h('span', { class: 'muted' }, d.notes) : null,
          p.is_archived ? null : h('span', { class: 'row' },
            button({ label: t('action.edit'), variant: 'ghost', size: 'sm', onClick: () => act.openDocumentForm(p.id, d, { onDone: reload }), extra: { 'data-action': 'edit-document' } }),
            button({ label: t('master.docs.remove'), variant: 'ghost', size: 'sm', onClick: () => act.removeDocument(d, { onDone: reload }), extra: { 'data-action': 'remove-document' } })));
      })) : h('p', { class: 'muted' }, t('master.docs.empty')),
      p.is_archived ? null : h('div', { class: 'row' }, button({ label: t('master.docs.add'), variant: 'secondary', onClick: () => act.openDocumentForm(p.id, null, { onDone: reload }), extra: { 'data-action': 'add-document' } }))] });

    const deadlinesCard = card({ title: t('master.deadlines.title'), children: [deadlines.length ? deadlineList(deadlines, { withSubject: false })
      : h('p', { class: 'muted', 'data-testid': 'deadlines-empty' }, t('master.deadlines.empty'))] });

    const contactsCard = card({ title: t('master.contacts.title'), children: [
      contacts.length ? h('ul', { class: 'clinks' }, contacts.map((c) => h('li', { class: 'clinks__item', 'data-contact': c.id },
        h('div', { class: 'clinks__main' }, h('a', { class: 'acard__title', href: href(`/contacts/detail?id=${c.id}`) }, displayName(c)),
          h('span', { class: 'acard__company' }, [c.role_title, c.company].filter(Boolean).join(' · '))),
        button({ label: t('contacts.unlink'), variant: 'ghost', size: 'sm', onClick: () => unlinkContact(c.link_id, { onDone: reload }), extra: { 'data-action': 'unlink-contact' } }))))
        : h('p', { class: 'muted' }, t('master.contacts.empty')),
      p.is_archived ? null : linkable.length
        ? h('div', { class: 'row' }, button({ label: t('master.contacts.link'), variant: 'secondary', extra: { 'data-action': 'link-contact' },
          onClick: () => act.openContactLink({ programId: p.id, choices: linkable.map((c) => ({ value: c.id, label: [c.full_name, c.company].filter(Boolean).join(' — ') })), onDone: reload }) }))
        : h('p', { class: 'muted', 'data-testid': 'no-school-contact' }, t('master.contacts.none_available'))] });

    const offersCard = card({ title: t('master.linked_offers'), children: [offers.length ? h('ul', { class: 'clinks' }, offers.map((o) => h('li', { class: 'clinks__item', 'data-offer': o.id },
      h('div', { class: 'clinks__main' }, h('a', { class: 'acard__title', href: href(`/offers/detail?id=${o.id}`), lang: o.offer_lang || null }, o.title),
        h('span', { class: 'acard__company' }, o.company, o.application_status ? ` · ${lbl(APP_STATUS, o.application_status)}` : '')))))
      : h('p', { class: 'muted' }, t('master.offers.none_linked'))] });

    const notesCard = card({ title: t('field.notes'), children: [p.notes ? h('p', { class: 'desc' }, p.notes) : h('p', { class: 'muted' }, t('contacts.no_notes'))] });

    return [head, h('div', { class: 'grid-2' }, windowCard, deadlinesCard), docsCard, h('div', { class: 'grid-2' }, contactsCard, offersCard), notesCard];
  }

  return load();
}
