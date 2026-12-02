// Actions sur une offre : chacune appelle une fonction de la base (exclude_offer, restore_offer, skip_offer, merge_offers,
// not_duplicate, undo_merge). Aucune règle métier ici : la base décide et refuse (code 22023) ce qui n'est pas permis.
// « Annuler l'action » appelle la fonction inverse quand la base en propose une ; sinon le bouton n'est pas proposé.
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { openModal } from '../components/modal.js';
import { selectField, textareaField, checkGroup } from '../components/form.js';
import { field } from '../components/field.js';
import { showToast } from '../components/toast.js';
import { reportError, getClient } from '../supabase.js';
import * as api from './api.js';
import { lbl, EXCLUSION, SKIP_MATCH, SKIP_REASON } from './labels.js';

// Motifs proposés pour une exclusion manuelle : ceux qu'accepte exclude_offer (les autres sont posés par la base).
const MANUAL_REASONS = ['manual', 'french_level', 'language_unsupported', 'experience_too_high', 'contract', 'location'];
const SKIP_SCOPES = ['company_title', 'company', 'url', 'keyword'];
const SKIP_REASONS = ['not_interested', 'already_applied', 'bad_fit', 'location', 'other'];
const DB_ERRORS = { 22023: 'error.not_allowed', 23505: 'error.already_exists', P0002: 'error.not_found' };

/** Erreur de la base → message traduit (règle refusée, doublon…) ; sinon gestion centrale (session, RLS, réseau). */
export function showDbError(err, extra = {}) {
  const key = extra[String(err?.code)] ?? DB_ERRORS[String(err?.code)];
  if (key) showToast(t(key), { kind: 'error' }); else reportError(err);
}

/** Exécute, notifie (avec « Annuler l'action » si une fonction inverse existe), rafraîchit. */
export async function perform({ doIt, undo, doneKey, onDone, errorKeys }) {
  let result;
  try { result = await doIt(); } catch (err) { showDbError(err, errorKeys); return null; }
  onDone?.(result);
  showToast(t(doneKey), {
    kind: 'success', timeout: undo ? 12000 : 5000,
    action: undo ? { label: t('action.undo'), onClick: async () => {
      try { await undo(result); showToast(t('offers.toast.undone'), { kind: 'info' }); } catch (err) { showDbError(err); }
      onDone?.();
    },
    // « Rétablir » (étape 13) : rejoue la même fonction de la base, puis rend l'annulation à nouveau possible.
    redo: async () => {
      let again;
      try { again = await doIt(); } catch (err) { showDbError(err, errorKeys); return undefined; }
      onDone?.(again);
      return async () => { try { await undo(again); } catch (err) { showDbError(err); } onDone?.(); };
    } } : undefined,
  });
  return result ?? true;
}

export async function restore(offer, { onDone, disableRule = false } = {}) {
  let rule = null;
  if (offer.triage === 'ignored' && offer.skip_list_id) { // pour pouvoir réactiver la même règle si l'on annule
    try {
      const c = await getClient();
      const { data } = await c.from('skip_list').select('match_type,reason,keyword').eq('id', offer.skip_list_id).maybeSingle();
      rule = data;
    } catch { rule = null; }
  }
  const undo = offer.triage === 'ignored'
    ? (rule ? () => api.skipOffer(offer.id, { matchType: rule.match_type, reason: rule.reason, keyword: rule.keyword }) : null)
    : () => api.excludeOffer(offer.id, offer.exclusion_reason, offer.exclusion_note);
  return perform({ doIt: () => api.restoreOffer(offer.id, disableRule), undo, doneKey: 'offers.toast.restored', onDone });
}

/** Restaurer une offre « toujours ignorée » : propose aussi de désactiver la règle (jamais supprimée). */
export function openRestoreIgnored(offer, { onDone } = {}) {
  const opt = checkGroup({ legend: t('offers.restore'), options: [{ value: 'disable', label: t('offers.restore_disable_rule') }] });
  openModal({
    title: t('offers.restore'), body: [h('p', { class: 'muted' }, t('offers.restore_ignored_help')), opt.root],
    actions: [
      { label: t('action.cancel'), variant: 'secondary', onClick: (close) => close() },
      { label: t('offers.restore'), variant: 'primary', onClick: (close) => { close(); restore(offer, { onDone, disableRule: opt.getValues().includes('disable') }); } },
    ],
  });
}

export function notDuplicate(offer, { onDone } = {}) {
  // Annulation possible seulement pour une offre déjà fusionnée (on refusionne) ; la base ne sait pas re-signaler un doublon probable.
  const undo = offer.duplicate_of ? () => api.mergeOffers(offer.id, offer.duplicate_of) : null;
  return perform({ doIt: () => api.notDuplicate(offer.id), undo, doneKey: 'offers.toast.not_duplicate', onDone });
}

/** « Fusionner » : l'offre signalée devient doublon de l'offre citée ; ses sources passent sur l'offre gardée. */
export function merge(offer, { onDone } = {}) {
  return perform({
    doIt: () => api.mergeOffers(offer.id, offer.possible_duplicate_of),
    undo: (r) => api.undoMerge(r.merge_id),
    doneKey: 'offers.toast.merged', onDone,
  });
}

/** Annuler une fusion (automatique : l'offre absorbée est recréée avec sa source et sa lettre). */
export function undoMerge(mergeId, { onDone } = {}) {
  return perform({
    doIt: () => api.undoMerge(mergeId),
    undo: (r) => api.mergeOffers(r.offer_id, r.kept?.offer_id),
    doneKey: 'offers.toast.unmerged', onDone,
  });
}

export function openExclude(offer, { onDone } = {}) {
  const reason = selectField({ label: t('offers.excl.reason'), value: 'manual', options: MANUAL_REASONS.map((r) => ({ value: r, label: lbl(EXCLUSION, r) })) });
  const note = textareaField({ label: t('offers.excl.note'), rows: 3 });
  openModal({
    title: t('offers.excl.title'), body: [reason.root, note.root],
    actions: [
      { label: t('action.cancel'), variant: 'secondary', onClick: (close) => close() },
      { label: t('offers.exclude'), variant: 'danger', onClick: async (close) => {
        close();
        await perform({
          doIt: () => api.excludeOffer(offer.id, reason.value, note.input.value.trim() || null),
          undo: () => api.restoreOffer(offer.id),
          doneKey: 'offers.toast.excluded', onDone,
        });
      } },
    ],
  });
}

export function openSkip(offer, { onDone } = {}) {
  const scope = selectField({ label: t('offers.skip.scope'), value: 'company_title', options: SKIP_SCOPES.map((s) => ({ value: s, label: lbl(SKIP_MATCH, s) })) });
  const reason = selectField({ label: t('offers.skip.reason'), value: 'not_interested', options: SKIP_REASONS.map((s) => ({ value: s, label: lbl(SKIP_REASON, s) })) });
  const keyword = field({ label: t('offers.skip.keyword') });
  keyword.root.hidden = true;
  scope.select.addEventListener('change', () => { keyword.root.hidden = scope.value !== 'keyword'; });
  const note = textareaField({ label: t('offers.excl.note'), rows: 2 });
  const existing = checkGroup({ legend: t('offers.skip.existing_legend'), options: [{ value: 'yes', label: t('offers.skip.apply_existing') }] });
  openModal({
    title: t('offers.skip.title'), body: [h('p', { class: 'muted' }, t('offers.skip.help')), scope.root, keyword.root, reason.root, note.root, existing.root],
    actions: [
      { label: t('action.cancel'), variant: 'secondary', onClick: (close) => close() },
      { label: t('offers.skip_always'), variant: 'danger', onClick: async (close) => {
        const kind = scope.value;
        if (kind === 'keyword' && !keyword.input.value.trim()) { keyword.setError(t('error.required')); return; }
        close();
        const applyToExisting = existing.getValues().includes('yes');
        await perform({
          doIt: () => api.skipOffer(offer.id, { matchType: kind, reason: reason.value, keyword: kind === 'keyword' ? keyword.input.value.trim() : null, note: note.input.value.trim() || null, applyToExisting }),
          // Annulation : l'offre revient et la règle est désactivée (jamais supprimée). Pas d'annulation globale si d'autres offres ont été écartées.
          undo: applyToExisting ? null : () => api.restoreOffer(offer.id, true),
          doneKey: applyToExisting ? 'offers.toast.skipped_many' : 'offers.toast.skipped', onDone,
        });
      } },
    ],
  });
}
