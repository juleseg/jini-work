// Accès base du suivi de candidatures. Lectures : vues v_pipeline et v_today, tables du journal.
// Écritures : uniquement les fonctions de la migration 0013 (la base vérifie, calcule et journalise).
import { getClient } from '../supabase.js';

const must = ({ data, error }) => { if (error) throw error; return data; };
async function rpc(name, args) {
  const c = await getClient();
  return must(await c.rpc(name, args));
}

export async function listPipeline() {
  const c = await getClient();
  return must(await c.from('v_pipeline').select('*')
    .order('next_follow_up_at', { ascending: true, nullsFirst: false })
    .order('status_changed_at', { ascending: false }));
}

export async function getApplication(id) {
  const c = await getClient();
  const app = must(await c.from('v_pipeline').select('*').eq('id', id).maybeSingle());
  if (!app) return null;
  const [events, interviews, letters] = await Promise.all([
    c.from('application_events').select('id,event_type,occurred_at,from_status,to_status,note,reverts_event,cancelled_at,created_at')
      .eq('application_id', id).order('occurred_at', { ascending: false }).order('created_at', { ascending: false }).then(must),
    c.from('interviews').select('*').eq('application_id', id).order('scheduled_at', { ascending: true }).then(must),
    c.from('cover_letters').select('id,version,language,body,source,status,is_current,forbidden_hits,created_at')
      .eq('offer_id', app.offer_id).order('version', { ascending: false }).then(must),
  ]);
  return { app, events, interviews, letters };
}

/** Lettre courante d'une offre (brouillon de l'alerte, etc.), pour la fiche offre. */
export async function getCurrentLetter(offerId) {
  const c = await getClient();
  return must(await c.from('cover_letters').select('id,version,language,body,source,status,forbidden_hits')
    .eq('offer_id', offerId).eq('is_current', true).maybeSingle());
}

export async function loadToday() {
  const c = await getClient();
  return must(await c.from('v_today').select('*').order('kind_order').order('due_on', { ascending: true, nullsFirst: false }));
}

export const weeklyProgress = (weeks = 8) => rpc('weekly_progress', { p_weeks: weeks });
export async function loadGoalSettings() {
  const c = await getClient();
  return must(await c.from('settings').select('default_weekly_target,default_weekly_follow_ups').maybeSingle())
    ?? { default_weekly_target: 3, default_weekly_follow_ups: 0 };
}
export const setWeeklyGoal = (applications, followUps) => rpc('set_weekly_goal', { p_target_applications: applications, p_target_follow_ups: followUps });

export const createApplication = (offerId, { status = 'to_apply', appliedOn = null, channel = null, notes = null } = {}) =>
  rpc('create_application', { p_offer_id: offerId, p_status: status, p_applied_on: appliedOn, p_channel: channel, p_notes: notes });
export const setStatus = (id, status, { reason = null, by = null, note = null, appliedOn = null } = {}) =>
  rpc('set_application_status', { p_application_id: id, p_status: status, p_outcome_reason: reason, p_outcome_by: by, p_note: note, p_applied_on: appliedOn });
export const revertStatus = (id) => rpc('revert_application_status', { p_application_id: id });
export const updateApplication = (id, patch) => rpc('update_application', { p_application_id: id, p: patch });
export const logFollowUp = (id, note = null) => rpc('log_follow_up', { p_application_id: id, p_note: note });
export const undoFollowUp = (id) => rpc('undo_follow_up', { p_application_id: id });
export const logEvent = (id, type, note = null) => rpc('log_application_event', { p_application_id: id, p_event_type: type, p_note: note });
export const scheduleInterview = (id, { stage, at, format, interviewer, notes }) =>
  rpc('schedule_interview', { p_application_id: id, p_stage: stage, p_scheduled_at: at, p_format: format, p_interviewer: interviewer || null, p_notes: notes || null });
export const updateInterview = (iid, { at, format, interviewer, notes }) =>
  rpc('update_interview', { p_interview_id: iid, p_scheduled_at: at, p_format: format, p_interviewer: interviewer ?? '', p_notes: notes ?? '' });
export const completeInterview = (iid) => rpc('complete_interview', { p_interview_id: iid });
export const cancelInterview = (iid) => rpc('cancel_interview', { p_interview_id: iid });
export const setLetterStatus = (lid, status) => rpc('set_letter_status', { p_letter_id: lid, p_status: status });
