// Liste des contacts : tableau sur ordinateur, cartes sur téléphone (même contenu, mise en page CSS).
// Filtres appliqués par la base (type, entreprise, relance due, archivés) ; ordre = list_rank calculé par la base.
import { h } from '../dom.js';
import { t, formatNumber, formatDate } from '../i18n.js';
import { href } from '../router.js';
import { button } from '../components/button.js';
import { badge } from '../components/badge.js';
import { loadingState, emptyState, errorState } from '../components/states.js';
import { selectField, checkGroup } from '../components/form.js';
import { describeError, reportError } from '../supabase.js';
import { listContacts, listCompanies } from '../contacts/api.js';
import * as act from '../contacts/actions.js';
import { lbl } from '../offers/labels.js';
import { loadTagIndex, allTags, tagsOf } from '../tags/api.js';

const COLS = ['contacts.col.name', 'contacts.col.company', 'contacts.col.role', 'contacts.col.type', 'contacts.col.last', 'contacts.col.next', 'contacts.col.apps', 'contacts.col.actions'];

function lastText(c) {
  if (!c.last_interaction_at) return t('contacts.never');
  const day = formatDate(new Date(c.last_interaction_at));
  return c.last_interaction_kind ? `${day} · ${lbl(act.CHANNEL, c.last_interaction_kind)}` : day;
}

function row(c, reload) {
  const due = c.needs_follow_up;
  return h('tr', { class: `ctable__row${due ? ' ctable__row--due' : ''}`, 'data-contact': c.id },
    h('td', { class: 'ctable__main', 'data-label': t('contacts.col.name') },
      h('a', { class: 'ctable__name', href: href(`/contacts/detail?id=${c.id}`) }, act.displayName(c)),
      c.is_archived ? badge(t(c.is_anonymized ? 'contacts.anonymised' : 'contacts.archived'), 'neutral') : null,
      tagsOf('contact', c.id).length ? h('span', { class: 'otable__flags' }, tagsOf('contact', c.id).map((g) => h('span', { class: 'tag', 'data-tag': g }, `#${g}`))) : null),
    h('td', { class: 'ctable__cell', 'data-label': t('contacts.col.company') }, c.company ?? '—'),
    h('td', { class: 'ctable__cell', 'data-label': t('contacts.col.role') }, c.role_title ?? '—'),
    h('td', { class: 'ctable__cell', 'data-label': t('contacts.col.type') }, lbl(act.CONTACT_TYPE, c.contact_type)),
    h('td', { class: 'ctable__cell', 'data-label': t('contacts.col.last'), 'data-testid': 'last' }, lastText(c)),
    h('td', { class: `ctable__cell${due ? ' ctable__due' : ''}`, 'data-label': t('contacts.col.next'), 'data-testid': 'next' },
      act.followUpLine(c)),
    h('td', { class: 'ctable__cell ctable__num', 'data-label': t('contacts.col.apps'), 'data-testid': 'apps' }, formatNumber(c.linked_applications ?? 0)),
    h('td', { class: 'ctable__cell ctable__actions' },
      due ? button({ label: t('contacts.follow_up_done'), variant: 'primary', size: 'sm', onClick: () => act.followUpDone(c, { onDone: reload }), extra: { 'data-action': 'contact-follow-up' } }) : null));
}

export function renderContacts(body, ctx) {
  const f = { q: '', type: '', company: '', due: false, archived: false, tag: '' };
  const tagBox = h('div', {});
  const results = h('div', { class: 'contacts__results', 'aria-live': 'polite' });
  const companyBox = h('div', {});
  let seq = 0; let timer;

  const q = h('input', { type: 'search', class: 'field__input', id: 'contacts-q', 'aria-label': t('contacts.search'), placeholder: t('contacts.search'), maxlength: 100, autocomplete: 'off' });
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { f.q = q.value; refresh(); }, 300); });
  const type = selectField({ label: t('contacts.filter.type'), value: '', options: [{ value: '', label: t('filter.any') }, ...act.TYPES.map((v) => ({ value: v, label: lbl(act.CONTACT_TYPE, v) }))],
    onChange: (v) => { f.type = v; refresh(); } });
  type.select.dataset.filter = 'type';
  const flags = checkGroup({ legend: t('contacts.filter.more'), options: [{ value: 'due', label: t('contacts.filter.due') }, { value: 'archived', label: t('contacts.filter.archived') }],
    onChange: (v) => { f.due = v.includes('due'); f.archived = v.includes('archived'); refresh(); } });

  async function loadCompanies() {
    try {
      const list = await listCompanies();
      if (!ctx.isCurrent()) return;
      const sel = selectField({ label: t('contacts.filter.company'), value: f.company, options: [{ value: '', label: t('filter.any') }, ...list],
        onChange: (v) => { f.company = v; refresh(); } });
      sel.select.dataset.filter = 'company';
      companyBox.replaceChildren(sel.root);
    } catch { companyBox.replaceChildren(); } // filtre secondaire : la liste reste utilisable
  }

  async function refresh() {
    const mine = ++seq;
    results.replaceChildren(loadingState());
    try {
      const [rows] = await Promise.all([listContacts(f), loadTagIndex()]);
      if (mine !== seq || !ctx.isCurrent()) return;
      const filtered = f.q.trim() || f.type || f.company || f.due || f.archived || f.tag;
      if (!rows.length) {
        results.replaceChildren(filtered ? emptyState({ title: t('contacts.no_match'), text: null })
          : emptyState({ title: t('contacts.empty_title'), text: t('contacts.empty_text'), action: button({ label: t('contacts.add'), variant: 'primary', onClick: () => act.openContactForm(null, { onDone: reloadAll }) }) }));
        return;
      }
      results.replaceChildren(h('p', { class: 'muted', 'data-testid': 'contact-count' }, t('contacts.count', { count: formatNumber(rows.length) })),
        h('div', { class: 'ctable-wrap' }, h('table', { class: 'ctable' }, h('caption', { class: 'sr-only' }, t('contacts.title')),
          h('thead', {}, h('tr', {}, COLS.map((k) => h('th', { scope: 'col' }, t(k))))),
          h('tbody', {}, rows.map((c) => row(c, refresh))))));
    } catch (err) {
      if (mine !== seq || !ctx.isCurrent()) return;
      const info = describeError(err);
      if (info.kind === 'session') { reportError(err); return; }
      results.replaceChildren(errorState({ info, onRetry: refresh }));
    }
  }
  const reloadAll = () => { loadCompanies(); refresh(); };

  body.append(
    h('div', { class: 'row' }, button({ label: t('contacts.add'), variant: 'primary', onClick: () => act.openContactForm(null, { onDone: reloadAll }), extra: { 'data-action': 'add-contact' } })),
    h('div', { class: 'card contacts__filters' }, h('div', { class: 'card__body' },
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'contacts-q' }, t('contacts.search')), q),
      h('div', { class: 'offers__grid' }, type.root, companyBox, tagBox), flags.root)),
    results);
  loadCompanies();
  loadTagIndex().then(() => { // filtre par étiquette, seulement s'il existe des étiquettes
    if (!ctx.isCurrent() || !allTags().length) return;
    const sel = selectField({ label: t('ui.tags.filter'), value: f.tag, options: [{ value: '', label: t('filter.any') }, ...allTags().map((x) => ({ value: x, label: `#${x}` }))],
      onChange: (v) => { f.tag = v; refresh(); } });
    sel.select.dataset.filter = 'tag';
    tagBox.replaceChildren(sel.root);
  });
  return refresh();
}
