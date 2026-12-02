// Accès base des contacts. Lectures : vues v_contacts et v_contact_links, journal des interactions (application_events).
// Écritures : uniquement les fonctions de la migration 0016 (la base vérifie, calcule la relance et journalise).
import { getClient } from '../supabase.js';
import { idsWithTag } from '../tags/api.js';

const must = ({ data, error }) => { if (error) throw error; return data; };
const cleanTerm = (s) => s.replace(/[,()%*\\"]/g, ' ').replace(/\s+/g, ' ').trim();
async function rpc(name, args) {
  const c = await getClient();
  return must(await c.rpc(name, args));
}

/** Liste filtrée (filtres appliqués par la base) ; ordre = list_rank calculé par la base (relances dues d'abord). */
export async function listContacts({ q = '', type = '', company = '', due = false, archived = false, tag = '' } = {}) {
  const c = await getClient();
  let query = c.from('v_contacts').select('*');
  if (tag) { // étape 13b : étiquette lue dans la table (v_tag_links)
    const ids = await idsWithTag('contact', tag);
    if (!ids.length) return [];
    query = query.in('id', ids);
  }
  if (!archived) query = query.eq('is_archived', false);
  if (type) query = query.eq('contact_type', type);
  if (company) query = query.eq('company_norm', company);
  if (due) query = query.eq('needs_follow_up', true);
  const term = cleanTerm(q);
  if (term) query = query.or(`full_name.ilike.*${term}*,company.ilike.*${term}*,role_title.ilike.*${term}*`);
  return must(await query.order('list_rank', { ascending: true }));
}

/** Entreprises présentes (pour le filtre) : nom normalisé par la base + nom affiché. */
export async function listCompanies() {
  const c = await getClient();
  const rows = must(await c.from('v_contacts').select('company,company_norm').not('company_norm', 'is', null).order('company', { ascending: true }));
  const seen = new Map();
  rows.forEach((r) => { if (!seen.has(r.company_norm)) seen.set(r.company_norm, r.company); });
  return [...seen].map(([value, label]) => ({ value, label }));
}

/** Relances de contacts pour « À faire aujourd'hui » : dues, et notées aujourd'hui (annulables). */
export async function loadContactToday() {
  const c = await getClient();
  const [due, done] = await Promise.all([
    c.from('v_contacts').select('*').eq('needs_follow_up', true).order('list_rank', { ascending: true }).then(must),
    c.from('v_contacts').select('*').eq('follow_up_logged_today', true).order('list_rank', { ascending: true }).then(must),
  ]);
  return { due, done };
}

export async function getContact(id) {
  const c = await getClient();
  const contact = must(await c.from('v_contacts').select('*').eq('id', id).maybeSingle());
  if (!contact) return null;
  const [events, links, settings] = await Promise.all([
    c.from('application_events').select('id,event_type,channel,occurred_at,note,cancelled_at,created_at')
      .eq('contact_id', id).order('occurred_at', { ascending: false }).order('created_at', { ascending: false }).then(must),
    c.from('v_contact_links').select('*').eq('contact_id', id).order('created_at', { ascending: false }).then(must),
    c.from('settings').select('contact_follow_up_days').maybeSingle().then(must),
  ]);
  return { contact, events, links, defaultDays: settings?.contact_follow_up_days ?? null };
}

/** Candidatures et offres que l'on peut lier (fenêtre « Lier »). */
export async function loadLinkTargets() {
  const c = await getClient();
  const [apps, offers] = await Promise.all([
    c.from('v_pipeline').select('id,company,title,status').order('company', { ascending: true }).then(must),
    c.from('offers').select('id,company,title,triage').in('triage', ['new', 'kept', 'applied']).order('company', { ascending: true }).then(must),
  ]);
  return { apps, offers };
}

export const createContact = (p) => rpc('create_contact', { p });
export const updateContact = (id, p) => rpc('update_contact', { p_contact_id: id, p });
export const linkContact = (id, { offerId = null, applicationId = null }) => rpc('link_contact', { p_contact_id: id, p_offer_id: offerId, p_application_id: applicationId });
export const unlinkContact = (linkId) => rpc('unlink_contact', { p_link_id: linkId });
export const logInteraction = (id, channel, note = null, at = null) => rpc('log_contact_interaction', { p_contact_id: id, p_channel: channel, p_note: note, p_occurred_at: at });
export const logFollowUp = (id, channel = null, note = null, at = null) => rpc('log_contact_follow_up', { p_contact_id: id, p_channel: channel, p_note: note, p_occurred_at: at });
export const undoFollowUp = (id) => rpc('undo_contact_follow_up', { p_contact_id: id });
export const archiveContact = (id) => rpc('archive_contact', { p_contact_id: id });
export const restoreContact = (id) => rpc('restore_contact', { p_contact_id: id });
export const anonymizeContact = (id) => rpc('anonymize_contact', { p_contact_id: id, p_confirm: true });
