// Accès aux données communes : réglages, recalcul des scores.
// Les fonctions des sections sont dans src/offers/api.js et src/applications/api.js.
import { getClient } from './supabase.js';

/** Nombre d'offres lisibles par la RLS (preuve de connexion à la base). */
export async function countOffers() {
  const c = await getClient();
  const { count, error } = await c.from('offers').select('id', { count: 'exact', head: true });
  if (error) throw error;
  return count ?? 0;
}

export async function loadSettings() {
  const c = await getClient();
  const { data, error } = await c.from('settings').select('ui_language, french_filter_mode, contact_follow_up_days').maybeSingle();
  if (error) throw error;
  return data ?? { ui_language: null, french_filter_mode: 'tolerant', contact_follow_up_days: null };
}

export async function saveSettings(patch) {
  const c = await getClient();
  const { data: { session } } = await c.auth.getSession();
  if (!session) { const e = new Error('No session'); e.status = 401; throw e; }
  const { error } = await c.from('settings').upsert({ user_id: session.user.id, ...patch }, { onConflict: 'user_id' });
  if (error) throw error;
}

/** Délai de relance par défaut des contacts (D34) : la base contrôle la borne 1–120 et recalcule les relances. */
export async function setContactFollowUpDefault(days) {
  const c = await getClient();
  const { data, error } = await c.rpc('set_contact_follow_up_default', { p_days: days });
  if (error) throw error;
  return data;
}

/** Demande à la base de recalculer score, risque langue et exclusions (après changement du filtre français). */
export async function recomputeScores() {
  const c = await getClient();
  const { data, error } = await c.rpc('recompute_scores');
  if (error) throw error;
  return data;
}
