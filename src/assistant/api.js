// Assistant : accès base uniquement. Aucun modèle n'est appelé depuis le site et aucune clé d'API n'existe : la
// propriétaire dépose une demande (ai_ask) ; la réponse arrive soit par la tâche programmée, soit par elle-même, qui
// copie la consigne préparée par la base (ai_prompt) dans une conversation Claude puis colle la réponse (ai_answer).
// Limites, contexte, nettoyage et garde-fous sont calculés par la base.
import { getClient } from '../supabase.js';

const must = ({ data, error }) => { if (error) throw error; return data; };
async function rpc(name, args) { const c = await getClient(); return must(await c.rpc(name, args)); }

/** Page : conversations (ordre list_rank de la base), offres proposées, texte du CV enregistré. */
export async function loadAssistant({ archived = false } = {}) {
  const c = await getClient();
  let conv = c.from('v_ai_conversations').select('*').gt('messages_count', 0);
  if (!archived) conv = conv.eq('is_archived', false);
  const [conversations, offers, settings] = await Promise.all([
    conv.order('list_rank', { ascending: true }).limit(50).then(must),
    // offres à trier, retenues ou déjà postulées (préparer un entretien concerne surtout ces dernières), hors doublons
    c.from('offers').select('id,company,title,score,triage').in('triage', ['new', 'kept', 'applied']).is('duplicate_of', null)
      .order('score', { ascending: false }).order('company', { ascending: true }).limit(150).then(must),
    c.from('settings').select('cv_reference_text').maybeSingle().then(must),
  ]);
  return { conversations: conversations ?? [], offers: offers ?? [], cvText: settings?.cv_reference_text ?? '' };
}

/** Une conversation : ses messages, sa demande en attente éventuelle, l'historique des notes de simulation. */
export async function getConversation(id) {
  const c = await getClient();
  const [conversation, pending, scores] = await Promise.all([
    c.from('ai_conversations').select('id,kind,offer_id,language,title,messages,archived_at').eq('id', id).maybeSingle().then(must),
    c.from('ai_requests').select('id,created_at').eq('conversation_id', id).eq('status', 'pending').maybeSingle().then(must),
    c.from('v_ai_interview_scores').select('answer_no,score,scored_at').eq('conversation_id', id).order('answer_no', { ascending: true }).then(must),
  ]);
  return { conversation, pending, scores: scores ?? [] };
}

/** Ce qui partirait pour ce mode et cette offre, et l'état des limites (calculés par la base). */
export const preview = (kind, offerId) => rpc('ai_preview', { p_kind: kind, p_offer_id: offerId || null });
/** Dépose une demande. Renvoie { ok: true, … } ou { ok: false, error: 'refused_input' | 'refused_limit', limits }. */
export const ask = ({ kind, message, offerId, conversationId, language }) => rpc('ai_ask', {
  p_kind: kind, p_user_text: message, p_offer_id: conversationId ? null : (offerId || null), p_conversation_id: conversationId || null, p_language: language });
/** Consigne complète d'une demande en attente : c'est exactement le texte qui sort de l'appli. */
export const prompt = (requestId) => rpc('ai_prompt', { p_request_id: requestId });
export const answer = (requestId, reply) => rpc('ai_answer', { p_request_id: requestId, p_reply: reply });
export const cancelRequest = (requestId) => rpc('ai_cancel_request', { p_request_id: requestId });
export const archiveConversation = (id, archived = true) => rpc('archive_ai_conversation', { p_conversation_id: id, p_archived: archived });
export const saveLetter = (conversationId, messageNo) => rpc('ai_save_letter', { p_conversation_id: conversationId, p_message_no: messageNo });
export const setCvText = (text) => rpc('set_cv_reference_text', { p_text: text });
