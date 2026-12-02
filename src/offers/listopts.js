// Options d'affichage de la liste des offres (étape 13) : second tri, taille de page, regroupement, colonnes,
// vues enregistrées, sélection multiple et actions groupées. L'ordre et le filtrage restent faits par la base
// (requête) ; le regroupement ne fait que poser des intertitres sur la page affichée, sans rien compter de nouveau.
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { button } from '../components/button.js';
import { selectField, checkGroup } from '../components/form.js';
import { openModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { get as getPref, set as setPref } from '../ui/store.js';
import { allTags, addTagToItems, tagMap } from '../tags/api.js';
import { lbl, CONTRACT, SECTOR, SOURCE, EXCLUSION } from './labels.js';
import { downloadCsv } from '../ui/exports.js';
import * as api from './api.js';
import { showDbError } from './actions.js';

export const SORT2 = ['', 'score', 'deadline', 'newest', 'company', 'title'];
export const PAGE_SIZES = [25, 50, 100];
export const GROUPS = ['', 'grade', 'contract_type', 'primary_source_kind', 'sector', 'lang_risk'];
export const COLUMNS = ['location', 'contract', 'risk', 'salary', 'source', 'deadline']; // colonnes masquables (3 à 8)
const SORT2_KEYS = { '': 'ui.list.sort2_none', score: 'offers.sort.score', deadline: 'offers.sort.deadline', newest: 'offers.sort.newest', company: 'ui.list.sort_company', ['ti' + 'tle']: 'ui.list.sort_title' };
const GROUP_KEYS = { '': 'ui.list.group_none', grade: 'filter.grade', contract_type: 'filter.contract', primary_source_kind: 'filter.source', sector: 'filter.sector', lang_risk: 'filter.lang_risk' };
const COL_KEYS = { location: 'offers.col.location', contract: 'offers.col.contract', risk: 'offers.col.risk', salary: 'offers.col.salary', source: 'offers.col.source', deadline: 'offers.col.deadline' };
const RISK_KEYS = { low: 'risk.low', medium: 'risk.medium', high: 'risk.high', blocking: 'risk.blocking' };
const BULK_REASONS = ['manual', 'location', 'contract', 'experience_too_high', 'french_level', 'closed'];

export function listPrefs() {
  const p = getPref('offersList') || {};
  return { group: GROUPS.includes(p.group) ? p.group : '', hidden: Array.isArray(p.hidden) ? p.hidden.filter((c) => COLUMNS.includes(c)) : [] };
}
const saveList = (patch) => setPref({ offersList: { ...listPrefs(), ...patch } });

/** Libellé d'un groupe (valeurs codées → textes traduits). */
export function groupLabel(key, row) {
  const v = row[key];
  if (v == null || v === '') return t('ui.list.group_empty');
  if (key === 'contract_type') return lbl(CONTRACT, v);
  if (key === 'sector') return lbl(SECTOR, v);
  if (key === 'primary_source_kind') return lbl(SOURCE, v);
  if (key === 'lang_risk') return t(RISK_KEYS[v] ?? 'ui.list.group_empty');
  return String(v);
}

/** Panneau « Affichage » : renvoie l'élément ; `onChange(kind)` relance la liste ('query' ou 'display'). */
export function displayPanel(f, { onChange, getFilters, applyFilters }) {
  const lp = listPrefs();
  const sort2 = selectField({ label: t('ui.list.sort2'), value: f.sort2 ?? '', options: SORT2.map((s) => ({ value: s, label: t(SORT2_KEYS[s]) })), onChange: (v) => { getFilters().sort2 = v; onChange('query'); } });
  sort2.select.dataset.list = 'sort2';
  const size = selectField({ label: t('ui.list.page_size'), value: String(f.pageSize ?? 50), options: PAGE_SIZES.map((n) => ({ value: String(n), label: String(n) })), onChange: (v) => { getFilters().pageSize = Number(v); onChange('query'); } });
  size.select.dataset.list = 'page-size';
  const group = selectField({ label: t('ui.list.group'), value: lp.group, options: GROUPS.map((g) => ({ value: g, label: t(GROUP_KEYS[g]) })), onChange: (v) => { saveList({ group: v }); onChange('display'); } });
  group.select.dataset.list = 'group';
  const cols = checkGroup({ legend: t('ui.list.columns'), values: COLUMNS.filter((c) => !lp.hidden.includes(c)), options: COLUMNS.map((c) => ({ value: c, label: t(COL_KEYS[c]) })),
    onChange: (vals) => { saveList({ hidden: COLUMNS.filter((c) => !vals.includes(c)) }); onChange('display'); } });
  cols.root.dataset.list = 'columns';

  // vues enregistrées
  const views = () => getPref('offersViews') || [];
  const viewSel = h('select', { class: 'field__input', id: 'offers-view', 'data-list': 'view' });
  const paintViews = () => viewSel.replaceChildren(h('option', { value: '' }, t('ui.list.views_choose')), ...views().map((v, i) => h('option', { value: String(i) }, v.name)));
  paintViews();
  viewSel.addEventListener('change', () => { const v = views()[Number(viewSel.value)]; if (v) applyFilters(v.filters); });
  const saveView = button({ label: t('ui.list.view_save'), variant: 'secondary', size: 'sm', extra: { 'data-action': 'save-view' }, onClick: () => {
    const name = h('input', { class: 'field__input', id: 'view-name', maxlength: 40 });
    openModal({ title: t('ui.list.view_save'), body: [h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'view-name' }, t('ui.list.view_name')), name)],
      actions: [{ label: t('action.cancel'), variant: 'secondary', onClick: (close) => close() },
        { label: t('action.save'), variant: 'primary', extra: { 'data-action': 'confirm-save-view' }, onClick: (close) => {
          const n = name.value.trim(); if (!n) { name.focus(); return; }
          const { page, ...rest } = getFilters();
          setPref({ offersViews: [...views().filter((v) => v.name !== n), { name: n, filters: rest }].slice(-12) }); paintViews(); close(); showToast(t('ui.list.view_saved', { name: n }), { kind: 'info' });
        } }] });
  } });
  const delView = button({ label: t('ui.list.view_delete'), variant: 'ghost', size: 'sm', extra: { 'data-action': 'delete-view' }, onClick: () => {
    const i = Number(viewSel.value); if (viewSel.value === '') return;
    setPref({ offersViews: views().filter((_, j) => j !== i) }); paintViews();
  } });

  const select = button({ label: t('ui.list.select_mode'), variant: 'secondary', size: 'sm', extra: { 'data-action': 'toggle-select', 'aria-pressed': 'false' }, onClick: () => {
    const on = select.getAttribute('aria-pressed') !== 'true'; select.setAttribute('aria-pressed', String(on)); onChange(on ? 'select-on' : 'select-off');
  } });

  return h('details', { class: 'card offers__display', 'data-testid': 'offers-display' },
    h('summary', { class: 'offers__summary' }, t('ui.list.display')),
    h('div', { class: 'card__body' },
      h('div', { class: 'offers__grid' }, sort2.root, size.root, group.root),
      cols.root,
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'offers-view' }, t('ui.list.views')), viewSel),
      h('div', { class: 'row' }, saveView, delView, select)));
}

/** Barre d'actions groupées pour les offres cochées. */
export function bulkBar(getSelected, rowsById, { onDone, clear }) {
  const count = h('span', { class: 'bulk__count', 'aria-live': 'polite', 'data-testid': 'bulk-count' });
  const paint = () => { const n = getSelected().length; count.textContent = t('ui.bulk.selected', { count: n }); bar.querySelectorAll('button[data-bulk]').forEach((b) => { b.disabled = n === 0; }); };
  const ids = () => getSelected();
  const exportSel = async () => {
    let tags = new Map(); try { tags = await tagMap('offer'); } catch { /* export sans étiquettes plutôt que pas d'export */ }
    downloadCsv(`offers-selection`, ids().map((id) => rowsById[id]).filter(Boolean).map((r) => ({ ...r, tags: (tags.get(r.id) ?? []).join(' | ') })),
      'title company city contract_type grade score lang_risk deadline_at triage tags'.split(' '));
  };
  const tag = () => {
    const input = h('input', { class: 'field__input', id: 'bulk-tag', maxlength: 24, list: 'bulk-tags' });
    openModal({ title: t('ui.tags.add'), body: [h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'bulk-tag' }, t('ui.tags.name')), input, h('datalist', { id: 'bulk-tags' }, allTags().map((x) => h('option', { value: x }))))],
      actions: [{ label: t('action.cancel'), variant: 'secondary', onClick: (c) => c() }, { label: t('action.save'), variant: 'primary', extra: { 'data-action': 'confirm-bulk-tag' }, onClick: async (c) => {
        const v = input.value.trim(); if (!v) return; c();
        try {
          const r = await addTagToItems('offer', ids(), v);
          showToast(t('ui.tags.added', { count: r.added }) + (r.full ? ` ${t('ui.tags.skipped_full', { count: r.full })}` : ''), { kind: 'info' });
        } catch (err) { showDbError(err, { 22023: 'ui.tags.error_invalid' }); }
        onDone('display');
      } }] });
  };
  const exclude = () => {
    const reason = selectField({ label: t('offers.excl.reason'), value: 'manual', options: BULK_REASONS.map((r) => ({ value: r, label: lbl(EXCLUSION, r) })) });
    const list = ids();
    openModal({ title: t('ui.bulk.exclude_title', { count: list.length }), body: [h('p', { class: 'muted' }, t('ui.bulk.exclude_hint')), reason.root],
      actions: [{ label: t('action.cancel'), variant: 'secondary', onClick: (c) => c() }, { label: t('offers.exclude'), variant: 'danger', extra: { 'data-action': 'confirm-bulk-exclude' }, onClick: async (c) => {
        c(); const done = [];
        for (const id of list) { try { await api.excludeOffer(id, reason.value, null); done.push(id); } catch (err) { showDbError(err); break; } }
        clear(); onDone('query');
        if (done.length) showToast(t('ui.bulk.excluded', { count: done.length }), { kind: 'success', timeout: 12000, action: { label: t('action.undo'), onClick: async () => {
          let back = 0;
          for (const id of done) { try { await api.restoreOffer(id); back++; } catch (err) { showDbError(err); break; } }
          onDone('query');
          if (back) showToast(t('offers.toast.undone'), { kind: 'info' });
        } } });
      } }] });
  };
  const bar = h('div', { class: 'bulk', role: 'region', 'aria-label': t('ui.bulk.label'), 'data-testid': 'bulk-bar' }, count,
    h('div', { class: 'row' },
      button({ label: t('ui.bulk.tag'), variant: 'secondary', size: 'sm', iconName: 'tag', onClick: tag, extra: { 'data-bulk': 'tag' } }),
      button({ label: t('ui.bulk.export'), variant: 'secondary', size: 'sm', iconName: 'download', onClick: exportSel, extra: { 'data-bulk': 'export' } }),
      button({ label: t('ui.bulk.exclude'), variant: 'danger', size: 'sm', onClick: exclude, extra: { 'data-bulk': 'exclude' } }),
      button({ label: t('ui.bulk.clear'), variant: 'ghost', size: 'sm', onClick: () => { clear(); paint(); }, extra: { 'data-action': 'bulk-clear' } })));
  paint();
  return { root: bar, paint };
}
