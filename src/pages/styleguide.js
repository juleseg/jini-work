import { h } from '../dom.js';
import { t } from '../i18n.js';
import { card } from '../components/card.js';
import { button } from '../components/button.js';
import { priorityBadge, languageRiskBadge } from '../components/badge.js';
import { field } from '../components/field.js';
import { tabs } from '../components/tabs.js';
import { openModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { loadingState, emptyState, errorState } from '../components/states.js';

/** Page de contrôle du système de design (#/styleguide, non liée dans la navigation). */
export function renderStyleguide(body) {
  const err = field({ label: t('dev.sample_label'), hint: t('dev.sample_hint') });
  const bad = field({ label: t('dev.sample_label') });
  bad.setError(t('dev.sample_error'));
  const trigger = button({ label: t('dev.open_modal'), variant: 'secondary', onClick: () => openModal({ title: t('dev.modal'), body: h('p', {}, t('dev.modal_text')), actions: [{ label: t('action.cancel'), variant: 'secondary', onClick: (close) => close() }, { label: t('action.save'), onClick: (close) => close() }] }) });
  body.append(
    card({ title: t('dev.buttons'), children: [h('div', { class: 'row' },
      button({ label: t('dev.primary') }), button({ label: t('dev.secondary'), variant: 'secondary' }), button({ label: t('dev.ghost'), variant: 'ghost' }),
      button({ label: t('dev.danger'), variant: 'danger' }), button({ label: t('dev.disabled'), disabled: true }))] }),
    card({ title: t('dev.badges'), children: [
      h('div', { class: 'row' }, priorityBadge('A'), priorityBadge('B'), priorityBadge('C'), priorityBadge('A', { full: true }), priorityBadge('B', { full: true }), priorityBadge('C', { full: true })),
      h('div', { class: 'row' }, languageRiskBadge('low'), languageRiskBadge('medium'), languageRiskBadge('high'), languageRiskBadge('blocking'))] }),
    card({ title: t('dev.fields'), children: [err.root, bad.root] }),
    card({ title: t('dev.tabs'), children: [tabs({ label: t('dev.tabs'), tabs: [
      { id: 'new', label: t('offers.tab.new'), render: () => h('p', {}, t('state.empty.text')) },
      { id: 'kept', label: t('offers.tab.kept'), render: () => h('p', {}, t('dev.card_text')) },
      { id: 'excluded', label: t('offers.tab.excluded'), render: () => h('p', {}, t('dev.sample_hint')) }] })] }),
    card({ title: t('dev.modal'), children: [h('div', { class: 'row' }, trigger)] }),
    card({ title: t('dev.toast'), children: [h('div', { class: 'row' },
      button({ label: t('dev.toast_info'), variant: 'secondary', onClick: () => showToast(t('dev.toast_info')) }),
      button({ label: t('dev.toast_success'), variant: 'secondary', onClick: () => showToast(t('dev.toast_success'), { kind: 'success' }) }),
      button({ label: t('dev.toast_error'), variant: 'secondary', onClick: () => showToast(t('dev.toast_error'), { kind: 'error' }) }))] }),
    h('div', { class: 'grid-2' }, loadingState(), emptyState(), errorState({ info: { messageKey: 'error.rls', code: '42501' }, onRetry: () => {} })),
  );
}
