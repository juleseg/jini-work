// Accès base de la section Offres. La base calcule tout (score, risque langue, doublons, exclusions) ;
// ici on lit, on filtre, on trie, et chaque action passe par une fonction de la base (étape 05, branchée à l'étape 06).
import { getClient } from '../supabase.js';
import { PAGE_SIZE, ZONE_GROUPS } from './filters.js';
import { idsWithTag } from '../tags/api.js';
import { idsInStates, MAX_IDS } from './verify-api.js';

const LIST_COLS = 'id,company,title,city,location_zone,work_mode,contract_type,score,grade,lang_risk,salary_min,salary_max,salary_currency,salary_period,salary_note,deadline_at,triage,exclusion_reason,sector,role_family,open_state,last_verified_at,possible_duplicate_of,duplicate_of,reposted_from,first_seen_at,posted_at,fr_required,offer_lang';
export const STATE_COLS = 'triage,exclusion_reason,exclusion_auto,exclusion_overridden,exclusion_note,skip_list_id,duplicate_of,possible_duplicate_of';

const must = ({ data, error }) => { if (error) throw error; return data; };
const cleanTerm = (s) => s.replace(/[,()%*\\"]/g, ' ').replace(/\s+/g, ' ').trim();
async function rpc(name, args) {
  const c = await getClient();
  return must(await c.rpc(name, args));
}

/** Liste paginée (50 max). Offres « nouvelles/retenues » : vue v_offers_ranked (ordre = rang calculé par la base) ;
 *  autres statuts : table offers. */
export async function listOffers(f) {
  const c = await getClient();
  let ids = null;
  if (f.closingSoon) { // « clôture bientôt » : décidé par la base (vue v_offer_alerts, réglage deadline_warning_days)
    const rows = must(await c.from('v_offer_alerts').select('id').in('alert_kind', ['deadline_1d', 'deadline_3d', 'deadline_7d']).gte('days_left', 0).limit(1000));
    ids = rows.map((r) => r.id);
    if (!ids.length) return { rows: [], count: 0 };
  }
  if (f.tag) { // étape 13b : étiquette lue dans la table (v_tag_links), sur toutes les offres et pas seulement la page
    const tagged = new Set(await idsWithTag('offer', f.tag));
    ids = ids ? ids.filter((id) => tagged.has(id)) : [...tagged];
    if (!ids.length) return { rows: [], count: 0 };
  }
  // étape 11c : vérification. « Peut être fermée » (cachée par défaut) et l'état choisi sont lus dans v_offer_verification,
  // limités aux statuts choisis ; « fermée » = open_state posé par la base (même définition que la vue). Si la vue est
  // illisible ou la liste d'exclusion trop longue, la liste s'affiche sans le filtre des 14 jours, avec un avis (verifyError).
  const statuses = f.statuses; const all = !statuses.length;
  const hideStale = f.hideStale && f.verify !== 'may_close';
  let verifyError = null; let exclude = [];
  if (hideStale || f.verify) {
    let vr = null;
    try { vr = await idsInStates([...(hideStale ? ['may_close'] : []), ...(f.verify ? [f.verify] : [])], statuses); }
    catch (e) { if (f.verify) throw e; verifyError = 'unavailable'; }
    if (vr && f.verify) { const only = vr.filter((r) => r.verify_state === f.verify).map((r) => r.offer_id); ids = ids ? ids.filter((id) => only.includes(id)) : only; if (!ids.length) return { rows: [], count: 0, verifyError }; }
    if (vr && hideStale) { exclude = vr.filter((r) => r.verify_state === 'may_close').map((r) => r.offer_id); if (exclude.length > MAX_IDS) { exclude = []; verifyError = 'too_many'; } }
  }
  const addClosed = f.showClosed && !all; // clôturées AJOUTÉES aux statuts choisis (D95)
  const useView = !all && !addClosed && statuses.every((s) => s === 'new' || s === 'kept');
  let q;
  if (useView) {
    q = c.from('v_offers_ranked').select(`${LIST_COLS},score_rank,source_count,primary_source_kind,primary_source_label`, { count: 'exact' });
  } else {
    q = c.from('offers').select(`${LIST_COLS},sources:offer_sources(source_kind,source_label,is_primary)${f.source ? ',src_filter:offer_sources!inner(source_kind,is_primary)' : ''}`, { count: 'exact' });
  }
  const term = cleanTerm(f.q ?? '');
  const termOr = term ? `title.ilike.*${term}*,company.ilike.*${term}*,city.ilike.*${term}*` : '';
  if (addClosed) { const st = `triage.in.(${statuses.join(',')})`; q = q.or(termOr ? `and(${st},or(${termOr})),and(open_state.eq.closed,or(${termOr}))` : `${st},open_state.eq.closed`); }
  else { if (!all) q = q.in('triage', statuses); if (termOr) q = q.or(termOr); }
  if (!f.showClosed) q = q.neq('open_state', 'closed');
  if (exclude.length) q = q.not('id', 'in', `(${exclude.join(',')})`);
  if (f.grades.length) q = q.in('grade', f.grades);
  if (f.risks.length) q = q.in('lang_risk', f.risks);
  if (f.contracts.length) q = q.in('contract_type', f.contracts);
  if (f.zones.length) q = q.in('location_zone', f.zones.flatMap((z) => ZONE_GROUPS[z]));
  if (f.sector) q = q.eq('sector', f.sector);
  if (f.source) q = useView ? q.eq('primary_source_kind', f.source) : q.eq('src_filter.source_kind', f.source).eq('src_filter.is_primary', true);
  if (ids) q = q.in('id', ids);
  if (f.sort === 'deadline') q = q.order('deadline_at', { ascending: true, nullsFirst: false }).order('score', { ascending: false, nullsFirst: false });
  else if (f.sort === 'newest') q = q.order('first_seen_at', { ascending: false }).order('score', { ascending: false, nullsFirst: false });
  else if (useView) q = q.order('score_rank', { ascending: true }); // départage D20/D22 fait par la base
  else q = q.order('score', { ascending: false, nullsFirst: false }); // offres écartées : rang non calculé par la base
  // étape 13 : second critère de tri choisi par la propriétaire (appliqué par la base, avant le départage par id)
  const SORT2 = { score: ['score', false], deadline: ['deadline_at', true], newest: ['first_seen_at', false], company: ['company', true], title: ['title', true] };
  if (f.sort2 && SORT2[f.sort2] && f.sort2 !== f.sort) q = q.order(SORT2[f.sort2][0], { ascending: SORT2[f.sort2][1], nullsFirst: false });
  const size = f.pageSize || PAGE_SIZE;
  q = q.order('id', { ascending: true }).range(f.page * size, f.page * size + size - 1);
  const { data, error, count } = await q;
  if (error) throw error;
  const rows = (data ?? []).map((r) => {
    if (r.sources) { // chemin « table » : on dérive source principale et nombre de sources
      const p = r.sources.find((s) => s.is_primary);
      return { ...r, source_count: r.sources.length, primary_source_kind: p?.source_kind ?? null, primary_source_label: p?.source_label ?? null };
    }
    return r;
  });
  return { rows, count: count ?? rows.length, verifyError };
}

/** Alertes de date limite / revérification calculées par la base pour les lignes affichées. Échec toléré. */
export async function loadAlerts(ids) {
  if (!ids.length) return {};
  try {
    const c = await getClient();
    const rows = must(await c.from('v_offer_alerts').select('id,alert_kind,days_left').in('id', ids));
    return Object.fromEntries(rows.filter((r) => r.alert_kind).map((r) => [r.id, r]));
  } catch { return {}; }
}

export async function loadOfferSettings() {
  const c = await getClient();
  const data = must(await c.from('settings').select('french_filter_mode,linkedin_searches,deadline_warning_days').maybeSingle());
  return data ?? { french_filter_mode: 'tolerant', linkedin_searches: [], deadline_warning_days: 7 };
}

export async function getOffer(id) {
  const c = await getClient();
  const offer = must(await c.from('offers').select('*,sources:offer_sources(*)').eq('id', id).maybeSingle());
  if (!offer) return null;
  const sources = [...(offer.sources ?? [])].sort((a, b) => (b.is_primary - a.is_primary) || String(a.first_seen_at).localeCompare(String(b.first_seen_at)));
  const application = must(await c.from('applications').select('id,status').eq('offer_id', id).maybeSingle());
  const relIds = [offer.duplicate_of, offer.possible_duplicate_of, offer.reposted_from].filter(Boolean);
  const related = relIds.length ? must(await c.from('offers').select('id,company,title').in('id', relIds)) : [];
  // Fusion manuelle encore active où cette offre a été absorbée (pour « Annuler la fusion »).
  const merge = offer.duplicate_of
    ? must(await c.from('offer_merges').select('id,kind').eq('absorbed_offer_id', id).is('undone_at', null).order('merged_at', { ascending: false }).limit(1)).at(0) ?? null
    : null;
  return { offer, sources, application, related, merge };
}

// ---------- actions : uniquement des fonctions de la base (aucune écriture directe de colonnes) ----------
export const excludeOffer = (id, reason, note) => rpc('exclude_offer', { p_offer_id: id, p_reason: reason, p_note: note ?? null });
export const restoreOffer = (id, disableRule = false) => rpc('restore_offer', { p_offer_id: id, p_disable_skip_rule: disableRule });
export const skipOffer = (id, { matchType, reason, keyword, note, applyToExisting }) => rpc('skip_offer', {
  p_offer_id: id, p_match_type: matchType, p_reason: reason, p_keyword: keyword ?? null, p_note: note ?? null, p_apply_to_existing: !!applyToExisting,
});
export const mergeOffers = (duplicateId, keepId, note) => rpc('merge_offers', { p_duplicate_id: duplicateId, p_keep_id: keepId, p_note: note ?? null });
export const notDuplicate = (id) => rpc('not_duplicate', { p_offer_id: id });
export const undoMerge = (mergeId) => rpc('undo_merge', { p_merge_id: mergeId });
export const ingestOffer = (p) => rpc('ingest_offer', { p });

/** Revue des doublons : offres signalées, offres marquées doublon, fusions automatiques journalisées (annulables). */
export async function loadDuplicateReview() {
  const c = await getClient();
  const cols = `id,company,title,city,score,grade,triage,${STATE_COLS}`;
  const flagged = must(await c.from('offers').select(cols).not('possible_duplicate_of', 'is', null).is('duplicate_of', null).order('first_seen_at', { ascending: false }));
  const marked = must(await c.from('offers').select(cols).not('duplicate_of', 'is', null).order('first_seen_at', { ascending: false }));
  const merges = must(await c.from('offer_merges').select('id,kind,rule,similarity,kept_offer_id,absorbed_offer_id,source_ids,merged_at').is('undone_at', null).order('merged_at', { ascending: false }));
  const srcIds = [...new Set(merges.flatMap((m) => m.source_ids ?? []))];
  const sources = srcIds.length ? must(await c.from('offer_sources').select('id,offer_id,source_kind,source_label,url,first_seen_at').in('id', srcIds)) : [];
  const ids = [...new Set([...flagged.map((o) => o.possible_duplicate_of), ...marked.map((o) => o.duplicate_of), ...merges.map((m) => m.kept_offer_id)])];
  const targets = ids.length ? must(await c.from('offers').select('id,company,title,city,score,grade').in('id', ids)) : [];
  return {
    flagged, marked,
    merges: merges.filter((m) => m.kind === 'auto'),
    manualMerges: Object.fromEntries(merges.filter((m) => m.kind === 'manual').map((m) => [m.absorbed_offer_id, m])),
    sources: Object.fromEntries(sources.map((s) => [s.id, s])),
    targets: Object.fromEntries(targets.map((o) => [o.id, o])),
  };
}
