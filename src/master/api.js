// Accès base « Master & français ». Lectures : vues v_master_programs, v_master_documents, v_master_offers,
// v_french_test_status, v_deadlines. Écritures : uniquement les fonctions de la migration 0018 (la base vérifie et calcule).
import { getClient } from '../supabase.js';

const must = ({ data, error }) => { if (error) throw error; return data; };
async function rpc(name, args) {
  const c = await getClient();
  return must(await c.rpc(name, args));
}

/** Page principale : formations (ordre = list_rank calculé par la base), tests, échéances triées, offres en alternance. */
export async function loadMaster({ archived = false } = {}) {
  const c = await getClient();
  let programs = c.from('v_master_programs').select('*');
  if (!archived) programs = programs.eq('is_archived', false);
  const [p, tests, deadlines, offers] = await Promise.all([
    programs.order('list_rank', { ascending: true }).then(must),
    c.from('v_french_test_status').select('*').eq('is_archived', false).order('created_at', { ascending: true }).then(must),
    c.from('v_deadlines').select('*').order('sort_rank', { ascending: true }).then(must),
    c.from('v_master_offers').select('*').order('score', { ascending: false }).then(must),
  ]);
  return { programs: p, tests, deadlines, offers };
}

/** Échéances à 14 jours ou moins, retards compris (le seuil est appliqué par la base : is_soon). */
export async function loadDeadlinesSoon() {
  const c = await getClient();
  return must(await c.from('v_deadlines').select('*').eq('is_soon', true).order('sort_rank', { ascending: true }));
}

export async function getProgram(id) {
  const c = await getClient();
  const program = must(await c.from('v_master_programs').select('*').eq('id', id).maybeSingle());
  if (!program) return null;
  const [documents, deadlines, offers, links, schoolContacts] = await Promise.all([
    c.from('v_master_documents').select('*').eq('master_project_id', id).order('kind_rank', { ascending: true }).order('created_at', { ascending: true }).then(must),
    c.from('v_deadlines').select('*').eq('master_project_id', id).order('sort_rank', { ascending: true }).then(must),
    c.from('v_master_offers').select('*').eq('master_project_id', id).order('score', { ascending: false }).then(must),
    c.from('v_contact_links').select('id,contact_id,master_project_id,created_at').eq('master_project_id', id).then(must),
    c.from('v_contacts').select('id,full_name,company,role_title,is_archived,is_anonymized').eq('contact_type', 'school').order('list_rank', { ascending: true }).then(must),
  ]);
  const byId = new Map(schoolContacts.map((x) => [x.id, x]));
  return { program, documents, deadlines, offers, contacts: links.map((l) => ({ link_id: l.id, ...(byId.get(l.contact_id) ?? { id: l.contact_id }) })),
    linkable: schoolContacts.filter((x) => !x.is_archived && !x.is_anonymized && !links.some((l) => l.contact_id === x.id)) };
}

/** Formations actives (pour lier un contact « École / université » depuis sa fiche). */
export async function listActivePrograms() {
  const c = await getClient();
  return must(await c.from('v_master_programs').select('id,school,program').eq('is_archived', false).order('list_rank', { ascending: true }));
}

export const createProgram = (p) => rpc('create_master_program', { p, p_with_documents: true });
export const updateProgram = (id, p) => rpc('update_master_program', { p_program_id: id, p });
export const setProgramStatus = (id, status, on = null) => rpc('set_master_status', { p_program_id: id, p_status: status, p_on: on });
export const archiveProgram = (id) => rpc('archive_master_program', { p_program_id: id });
export const restoreProgram = (id) => rpc('restore_master_program', { p_program_id: id });
export const addDocument = (programId, kind, label = null, due = null) => rpc('add_master_document', { p_program_id: programId, p_kind: kind, p_label: label, p_due_date: due });
export const updateDocument = (id, p) => rpc('update_master_document', { p_document_id: id, p });
export const setDocumentDone = (id, done) => rpc('set_master_document_done', { p_document_id: id, p_done: done });
export const archiveDocument = (id, archived = true) => rpc('archive_master_document', { p_document_id: id, p_archived: archived });
export const createFrenchTest = (p) => rpc('create_french_test', { p });
export const updateFrenchTest = (id, p) => rpc('update_french_test', { p_test_id: id, p });
export const archiveFrenchTest = (id, archived = true) => rpc('archive_french_test', { p_test_id: id, p_archived: archived });
export const linkOffer = (offerId, programId) => rpc('link_offer_to_master', { p_offer_id: offerId, p_program_id: programId });
export const linkContactProgram = (contactId, programId) => rpc('link_contact_program', { p_contact_id: contactId, p_program_id: programId });
