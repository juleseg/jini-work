// Étape 11c (ETAPE 18) : vérification des offres — lecture seule des vues de la base (migrations 0025 et 0026) et appels
// des fonctions de la propriétaire. L'état (verify_state), les jours écoulés et les transitions sont calculés par la base ;
// les comptes et les tris aussi (requêtes filtrées). Jamais de page d'annonce lue ici.
import { getClient } from '../supabase.js';

const must = ({ data, error }) => { if (error) throw error; return data; };
const V = 'v_offer_verification';
export const BADGE_COLS = 'offer_id,company,title,triage,verify_state,days_since_verified,last_verified_at,priority_requested,closed_by_check_at,closed_seen_at';
export const MAX_IDS = 150; // au-delà, l'adresse de la requête deviendrait trop longue : filtre non appliqué, avis affiché (D101)

/** Identifiants des offres dans les états demandés, limités aux statuts choisis (requête filtrée par la base). */
export async function idsInStates(states, statuses) {
  const c = await getClient();
  let q = c.from(V).select('offer_id,verify_state').in('verify_state', states);
  if (statuses.length) q = q.in('triage', statuses);
  return must(await q.order('offer_id').limit(1000)) ?? [];
}

/** États des offres affichées (badges), comme loadAlerts : par identifiants de la page. */
export async function statesFor(ids) {
  if (!ids.length) return {};
  const c = await getClient();
  return Object.fromEntries((must(await c.from(V).select(BADGE_COLS).in('offer_id', ids)) ?? []).map((v) => [v.offer_id, v]));
}

export async function getVerify(offerId) {
  const c = await getClient();
  return must(await c.from(V).select('*').eq('offer_id', offerId).maybeSingle());
}

export async function getHistory(offerId) {
  const c = await getClient();
  return must(await c.from('offer_verifications').select('id,checked_at,run_date,source,status,evidence_kind,evidence,http_status,transition,created_at')
    .eq('offer_id', offerId).order('checked_at', { ascending: false }).order('created_at', { ascending: false }).limit(50)) ?? [];
}

export async function verifyToday() {
  const c = await getClient();
  return must(await c.from('v_offer_verification_today').select('kind,application_id,offer_id,company,title,days_since_verified,detail')) ?? [];
}

/** Widget : compte par état (offres nouvelles ou retenues) fait par la base, et les 5 offres non vérifiées depuis le plus longtemps. */
export async function widgetData(states) {
  const c = await getClient();
  const base = () => c.from(V).select('offer_id', { count: 'exact', head: true }).in('triage', ['new', 'kept']);
  const counts = await Promise.all(states.map(async (s) => { const r = await base().eq('verify_state', s); if (r.error) throw r.error; return [s, r.count ?? 0]; }));
  const short = must(await c.from(V).select(BADGE_COLS).in('triage', ['new', 'kept']).in('verify_state', ['may_close', 'to_confirm', 'reverify'])
    .order('days_since_verified', { ascending: false, nullsFirst: true }).order('offer_id').limit(5)) ?? [];
  return { counts, short };
}

async function rpc(name, args) { const c = await getClient(); return must(await c.rpc(name, args)); }
export const requestRecheck = (id) => rpc('request_offer_recheck', { p_offer_id: id });
export const setOfferUrl = (id, url) => rpc('set_offer_url', { p_offer_id: id, p_url: url });
export const clearFlag = (id, flag) => rpc('clear_offer_verify_flag', { p_offer_id: id, p_flag: flag });
export const restoreVerified = (id) => rpc('restore_offer', { p_offer_id: id, p_disable_skip_rule: false });
