// Assistant : cinq modes (analyser une offre, adapter le CV, simuler un entretien, coach, lettre), sans API payante.
// La propriétaire dépose une demande ; la réponse arrive par la tâche programmée (matin et soir) ou tout de suite si elle
// copie la consigne dans une conversation Claude puis colle la réponse ici. L'écran montre ce qui sort de l'appli AVANT le
// dépôt (ai_preview) et le texte exact de la consigne ensuite (ai_prompt). Les avertissements (formules interdites,
// chiffres non vérifiés) sont calculés par la base. Aucune règle ici ; aucun appel en boucle : rien n'est relancé ni
// interrogé automatiquement, et en cas d'échec le texte saisi reste dans le champ.
import { h } from '../dom.js';
import { t, formatNumber } from '../i18n.js';
import { href, currentQuery } from '../router.js';
import { card } from '../components/card.js';
import { button, setBusy } from '../components/button.js';
import { badge } from '../components/badge.js';
import { selectField, textareaField, checkGroup } from '../components/form.js';
import { showToast } from '../components/toast.js';
import { loadingState, errorState } from '../components/states.js';
import { describeError, reportError } from '../supabase.js';
import * as api from '../assistant/api.js';
import { showDbError } from '../offers/actions.js';
import { fmtDateTime } from '../offers/format.js';

const KINDS = ['offer_analysis', 'cv_tailoring', 'interview_sim', 'coach', 'cover_letter'];
const KIND = { offer_analysis: 'ai.mode.offer_analysis', cv_tailoring: 'ai.mode.cv_tailoring', interview_sim: 'ai.mode.interview_sim', coach: 'ai.mode.coach', cover_letter: 'ai.mode.cover_letter' };
const HELP = { offer_analysis: 'ai.help.offer_analysis', cv_tailoring: 'ai.help.cv_tailoring', interview_sim: 'ai.help.interview_sim', coach: 'ai.help.coach', cover_letter: 'ai.help.cover_letter' };
const NEEDS_OFFER = ['cv_tailoring', 'interview_sim', 'cover_letter'];
const REFUSAL = { refused_limit: 'ai.error.limit', refused_input: 'ai.error.too_long' };
// refus levés par la base, par code
const ASK_ERROR = { 22023: 'ai.error.invalid', 23505: 'ai.error.pending', P0002: 'error.not_found', 42501: 'error.rls' };
const ANSWER_ERROR = { 22023: 'ai.error.answer_invalid', P0002: 'error.not_found', 42501: 'error.rls' };
const BY = { task: 'ai.by.task', manual: 'ai.by.manual' };
const num = (n) => formatNumber(n ?? 0);

export function renderAssistant(body, ctx) {
  const state = { kind: 'offer_analysis', offerId: ctx.offerId ?? currentQuery().get('offer') ?? '', language: 'en', conversation: null, pending: null, scores: [],
    archived: false, draft: '', answerDraft: '', promptText: null, limits: null };
  const box = h('div', { class: 'stack' });
  let data = null;

  async function load({ keep = false } = {}) {
    if (!keep) box.replaceChildren(loadingState());
    try {
      data = await api.loadAssistant({ archived: state.archived });
      if (!ctx.isCurrent()) return;
      if (state.offerId && !data.offers.some((o) => o.id === state.offerId)) state.offerId = '';
      render();
    } catch (err) {
      if (!ctx.isCurrent()) return;
      const info = describeError(err);
      if (info.kind === 'session') { reportError(err); return; }
      box.replaceChildren(errorState({ info, onRetry: load }));
    }
  }

  async function openConversation(id, { keepAnswer = false } = {}) {
    try {
      const r = await api.getConversation(id);
      if (!ctx.isCurrent() || !r.conversation) return false;
      Object.assign(state, { conversation: r.conversation, pending: r.pending, scores: r.scores, kind: r.conversation.kind, offerId: r.conversation.offer_id ?? '',
        language: r.conversation.language?.trim() || 'en', promptText: null, answerDraft: keepAnswer ? state.answerDraft : '' });
      render();
      return true;
    } catch (err) { showDbError(err); return false; }
  }
  function closeConversation() { Object.assign(state, { conversation: null, pending: null, scores: [], draft: '', answerDraft: '', promptText: null }); }

  // ---------- ce qui sort de l'appli + limites (calculés par la base) ----------
  const limitsLine = (l) => t('ai.limits', { day: num(l.day_requests), day_max: num(l.day_limit), pending: num(l.pending) });
  function previewCard(target) {
    const kind = state.kind; const offerId = state.offerId;
    if (NEEDS_OFFER.includes(kind) && !offerId) { target.replaceChildren(h('p', { class: 'muted', 'data-testid': 'need-offer' }, t('ai.need_offer'))); return; }
    target.replaceChildren(h('p', { class: 'muted' }, t('app.loading')));
    api.preview(kind, offerId).then((p) => {
      if (!ctx.isCurrent() || kind !== state.kind || offerId !== state.offerId) return;
      const d = p.data_sent; const l = p.limits;
      state.limits = l;
      target.replaceChildren(...[
        h('ul', { class: 'ai__sent', 'data-testid': 'data-sent' },
          h('li', {}, t('ai.sent.message')),
          d.offer ? h('li', { 'data-sent': 'offer' }, d.offer_text_missing ? t('ai.sent.offer_missing') : t('ai.sent.offer', { chars: num(d.offer_chars) })) : null,
          h('li', { 'data-sent': 'facts' }, t('ai.sent.facts', { count: num(d.facts) })),
          h('li', { 'data-sent': 'cv' }, d.cv_chars > 0 ? t('ai.sent.cv', { chars: num(d.cv_chars) }) : t('ai.sent.cv_none')),
          d.pipeline_counts ? h('li', { 'data-sent': 'pipeline' }, t('ai.sent.pipeline')) : null),
        h('p', { class: 'ai__never', 'data-testid': 'never-sent' }, t('ai.sent.never')),
        h('p', { class: 'muted', 'data-testid': 'where-sent' }, t('ai.sent.where')),
        h('p', { class: 'muted', 'data-testid': 'limits' }, limitsLine(l)),
        l.refusal ? h('p', { class: 'notice notice--warn', role: 'status', 'data-testid': 'refusal' }, t(REFUSAL[l.refusal] ?? 'ai.error.limit')) : null].filter(Boolean));
      syncSend();
    }).catch((err) => { if (ctx.isCurrent()) target.replaceChildren(h('p', { class: 'notice notice--error' }, t(describeError(err).messageKey ?? 'error.generic'))); });
  }

  // ---------- conversation ----------
  function message(m, conv) {
    const mine = m.role === 'user';
    const warn = [];
    if (m.forbidden_hits?.length) warn.push(h('p', { class: 'notice notice--error', 'data-warning': 'forbidden' }, t('ai.warn.forbidden', { phrases: m.forbidden_hits.join(', ') })));
    if (m.unverified_figures?.length) warn.push(h('p', { class: 'notice notice--warn', 'data-warning': 'figures' }, t('ai.warn.figures', { figures: m.unverified_figures.join(', ') })));
    const actions = [];
    if (!mine) {
      actions.push(button({ label: t('action.copy'), variant: 'ghost', size: 'sm', extra: { 'data-action': 'copy-message' }, onClick: async () => {
        try { await navigator.clipboard.writeText(m.content); showToast(t('action.copied'), { kind: 'success' }); } catch { showToast(t('letter.copy_failed'), { kind: 'error' }); } } }));
      if (conv.kind === 'cover_letter') actions.push(button({ label: t('ai.save_letter'), variant: 'secondary', size: 'sm', disabled: !!m.forbidden_hits?.length,
        extra: { 'data-action': 'save-letter' }, onClick: async () => {
          try { const r = await api.saveLetter(conv.id, m.no); showToast(t('ai.letter_saved', { version: r.version }), { kind: 'success' }); }
          catch (err) { showDbError(err, { P0001: 'letter.forbidden_blocked' }); } } }));
    }
    return h('li', { class: `ai__msg ai__msg--${mine ? 'user' : 'assistant'}${m.flagged ? ' ai__msg--flagged' : ''}`, 'data-message': m.no, 'data-role': m.role },
      h('div', { class: 'ai__who' }, h('strong', {}, t(mine ? 'ai.you' : 'ai.assistant')),
        !mine && BY[m.answered_by] ? h('span', { class: 'muted', 'data-by': m.answered_by }, t(BY[m.answered_by])) : null,
        m.flagged ? badge(t('ai.flagged'), 'high') : null, m.score ? badge(t('ai.score', { score: m.score }), 'neutral') : null),
      h('div', { class: 'ai__text', lang: conv.language?.trim() || null }, m.content), warn, actions.length ? h('div', { class: 'row' }, actions) : null);
  }

  // ---------- demande en attente : copier la consigne, coller la réponse, annuler ----------
  function pendingCard(conv, pending) {
    const promptBox = h('div', { class: 'stack' });
    const showPrompt = (text) => {
      const ta = h('textarea', { class: 'field__input field__input--area ai__prompt', readonly: true, rows: 10, 'data-testid': 'prompt-text', 'aria-label': t('ai.pending.prompt_label') });
      ta.value = text;
      promptBox.replaceChildren(h('p', { class: 'muted' }, t('ai.pending.prompt_note', { chars: num(text.length) })), ta);
    };
    if (state.promptText) showPrompt(state.promptText);
    const fetchPrompt = async () => { if (!state.promptText) state.promptText = await api.prompt(pending.id); return state.promptText; };
    const copyBtn = button({ label: t('ai.pending.copy'), variant: 'primary', extra: { 'data-action': 'copy-prompt' }, onClick: async () => {
      setBusy(copyBtn, true);
      try {
        const text = await fetchPrompt();
        try { await navigator.clipboard.writeText(text); showToast(t('ai.pending.copied'), { kind: 'success' }); }
        catch { showPrompt(text); showToast(t('ai.pending.copy_failed'), { kind: 'error' }); }
      } catch (err) { showDbError(err, { P0002: 'error.not_found' }); }
      setBusy(copyBtn, false);
    } });
    const viewBtn = button({ label: t('ai.pending.view'), variant: 'ghost', extra: { 'data-action': 'view-prompt' }, onClick: async () => {
      try { showPrompt(await fetchPrompt()); } catch (err) { showDbError(err, { P0002: 'error.not_found' }); } } });

    const reply = textareaField({ label: t('ai.pending.answer_label'), value: state.answerDraft, rows: 8, hint: t('ai.pending.answer_hint') });
    reply.input.dataset.field = 'answer';
    reply.input.addEventListener('input', () => { state.answerDraft = reply.input.value; });
    const errorBox = h('div', { 'aria-live': 'assertive' });
    const saveBtn = button({ label: t('ai.pending.save'), variant: 'secondary', type: 'submit', extra: { 'data-action': 'save-answer' } });
    const form = h('form', { class: 'form', novalidate: true, 'data-form': 'answer' }, reply.root, errorBox, h('div', { class: 'row' }, saveBtn));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorBox.replaceChildren();
      if (!reply.input.value.trim()) { reply.setError(t('error.required')); reply.input.focus(); return; }
      reply.setError(null);
      setBusy(saveBtn, true);
      try {
        const r = await api.answer(pending.id, reply.input.value);
        if (!ctx.isCurrent()) return;
        state.answerDraft = '';
        showToast(t(r.flagged ? 'ai.pending.saved_flagged' : 'ai.pending.saved'), { kind: r.flagged ? 'info' : 'success' });
        await openConversation(conv.id);
        load({ keep: true });
      } catch (err) {
        // le texte collé reste dans le champ ; rien n'est relancé
        setBusy(saveBtn, false);
        if (!ctx.isCurrent()) return;
        const info = describeError(err);
        if (info.kind === 'session') { reportError(err); return; }
        errorBox.replaceChildren(h('p', { class: 'notice notice--error', role: 'alert', 'data-testid': 'answer-error', 'data-error': String(err?.code ?? info.kind) },
          t(ANSWER_ERROR[String(err?.code)] ?? info.messageKey ?? 'ai.error.generic'), ' ', t('ai.error.answer_kept')));
      }
    });

    const refreshBtn = button({ label: t('ai.pending.refresh'), variant: 'ghost', extra: { 'data-action': 'refresh' }, onClick: async () => {
      setBusy(refreshBtn, true);
      const ok = await openConversation(conv.id, { keepAnswer: true });
      if (ok && state.pending) showToast(t('ai.pending.still'), { kind: 'info' });
      if (ok) load({ keep: true }); else setBusy(refreshBtn, false);
    } });
    const cancelBtn = button({ label: t('ai.pending.cancel'), variant: 'ghost', extra: { 'data-action': 'cancel-request' }, onClick: async () => {
      setBusy(cancelBtn, true);
      try { await api.cancelRequest(pending.id); showToast(t('ai.pending.cancelled'), { kind: 'success' }); await openConversation(conv.id); load({ keep: true }); }
      catch (err) { setBusy(cancelBtn, false); showDbError(err, { 22023: 'ai.error.already_answered', P0002: 'error.not_found' }); }
    } });

    return card({ title: t('ai.pending.title'), class: 'ai__pending', children: [
      h('p', { class: 'notice notice--info', role: 'status', 'data-testid': 'pending', 'data-request': pending.id }, t('ai.pending.note', { date: fmtDateTime(pending.created_at) })),
      h('ol', { class: 'ai__steps' }, h('li', {}, t('ai.pending.step1')), h('li', {}, t('ai.pending.step2')), h('li', {}, t('ai.pending.step3'))),
      h('div', { class: 'row' }, copyBtn, viewBtn),
      promptBox, form,
      h('div', { class: 'row' }, refreshBtn, cancelBtn)] });
  }

  let sendBtn = null; let input = null; let errorBox = null;
  function syncSend() {
    if (!sendBtn) return;
    sendBtn.disabled = (NEEDS_OFFER.includes(state.kind) && !state.offerId) || !!state.limits?.refusal;
  }

  async function submit() {
    const text = input.input.value;
    errorBox.replaceChildren();
    if (!text.trim()) { input.setError(t('error.required')); input.input.focus(); return; }
    input.setError(null);
    const fail = (code, key) => errorBox.replaceChildren(h('p', { class: 'notice notice--error', role: 'alert', 'data-testid': 'send-error', 'data-error': code }, t(key), ' ', t('ai.error.kept')));
    setBusy(sendBtn, true);
    let r;
    try { r = await api.ask({ kind: state.kind, message: text, offerId: state.offerId, conversationId: state.conversation?.id, language: state.language }); }
    catch (err) {
      // le texte saisi reste dans le champ ; aucun nouvel essai n'est lancé
      setBusy(sendBtn, false);
      if (!ctx.isCurrent()) return;
      const info = describeError(err);
      if (info.kind === 'session') { reportError(err); return; }
      fail(String(err?.code ?? info.kind), ASK_ERROR[String(err?.code)] ?? info.messageKey ?? 'ai.error.generic');
      return;
    }
    setBusy(sendBtn, false);
    if (!ctx.isCurrent()) return;
    if (!r.ok) {
      if (r.limits) state.limits = r.limits;
      fail(r.error, REFUSAL[r.error] ?? 'ai.error.generic');
      syncSend();
      return;
    }
    state.draft = '';
    showToast(t('ai.sent_ok'), { kind: 'success' });
    await openConversation(r.conversation_id);
    load({ keep: true });
  }

  function render() {
    const { conversations, offers, cvText } = data;
    const conv = state.conversation;
    const pending = conv ? state.pending : null;
    const archived = !!conv?.archived_at;
    const locked = !!conv; // une conversation ouverte garde son mode et son offre
    const sentBox = h('div', { class: 'stack' });
    const kind = selectField({ label: t('ai.mode_label'), value: state.kind, options: KINDS.map((k) => ({ value: k, label: t(KIND[k]) })), hint: t(HELP[state.kind]),
      onChange: (v) => { state.kind = v; state.draft = input?.input.value ?? ''; render(); } });
    kind.select.dataset.field = 'kind'; kind.select.disabled = locked;
    const offer = selectField({ label: t('ai.pick_offer'), value: state.offerId,
      options: [{ value: '', label: t(NEEDS_OFFER.includes(state.kind) ? 'ai.offer_choose' : 'ai.offer_none') }, ...offers.map((o) => ({ value: o.id, label: `${o.company} — ${o.title}` }))],
      onChange: (v) => { state.offerId = v; previewCard(sentBox); syncSend(); } });
    offer.select.dataset.field = 'offer'; offer.select.disabled = locked;
    const lang = selectField({ label: t('ai.language'), value: state.language, options: [{ value: 'en', label: t('settings.language.en') }, { value: 'fr', label: t('settings.language.fr') }],
      hint: t('ai.language_hint'), onChange: (v) => { state.language = v; } });
    lang.select.dataset.field = 'language'; lang.select.disabled = locked;

    const newBtn = () => button({ label: t('ai.new_conversation'), variant: 'ghost', extra: { 'data-action': 'new-conversation' }, onClick: () => { closeConversation(); render(); } });
    // le champ de saisie n'est proposé que si la conversation peut recevoir une demande (ni archivée, ni en attente)
    let compose = null; sendBtn = null; input = null;
    if (!archived && !pending) {
      input = textareaField({ label: t('ai.message_label'), value: state.draft, rows: 5, hint: t('ai.message_hint') });
      input.input.dataset.field = 'message'; input.input.placeholder = t('ai.input_placeholder');
      sendBtn = button({ label: t('ai.send'), variant: 'primary', type: 'submit', extra: { 'data-action': 'send' } });
      errorBox = h('div', { 'aria-live': 'assertive' });
      const form = h('form', { class: 'form', novalidate: true, 'data-form': 'assistant' }, input.root, errorBox,
        h('p', { class: 'muted', 'data-testid': 'how' }, t('ai.how')), h('div', { class: 'row' }, ...[sendBtn, conv ? newBtn() : null].filter(Boolean)));
      form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
      compose = card({ title: t(conv ? 'ai.continue_title' : 'ai.compose_title'), class: 'ai__compose', children: [form] });
    }

    const transcript = conv ? card({ title: conv.title || t(KIND[conv.kind]), class: 'ai__conversation', children: [
      archived ? h('p', { class: 'notice notice--info', 'data-testid': 'archived-note' }, t('ai.archived_note')) : null,
      h('ol', { class: 'ai__messages', 'data-testid': 'messages' }, (conv.messages ?? []).map((m) => message(m, conv))),
      state.scores.length ? h('div', { 'data-testid': 'scores' }, h('h3', { class: 'card__subtitle' }, t('ai.scores_title')),
        h('ol', { class: 'ai__scores' }, state.scores.map((s) => h('li', { 'data-answer': s.answer_no }, t('ai.score_line', { n: s.answer_no, score: s.score }))))) : null,
      archived || pending ? h('div', { class: 'row' }, newBtn()) : null].filter(Boolean) }) : null;

    const cv = textareaField({ label: t('ai.cv.label'), value: cvText, rows: 8, hint: t('ai.cv.hint') });
    cv.input.dataset.field = 'cv';
    const cvSave = button({ label: t('action.save'), variant: 'secondary', extra: { 'data-action': 'save-cv' }, onClick: async () => {
      setBusy(cvSave, true);
      try { const r = await api.setCvText(cv.input.value); data.cvText = cv.input.value; showToast(t('ai.cv.saved', { chars: num(r.cv_chars), sent: num(r.sent_chars) }), { kind: 'success' }); previewCard(sentBox); }
      catch (err) { showDbError(err, { 22023: 'ai.cv.too_long' }); }
      setBusy(cvSave, false);
    } });

    const list = conversations.length ? h('ul', { class: 'todo', 'data-testid': 'conversations' }, conversations.map((c) => h('li', { class: 'todo__item', 'data-conversation': c.id },
      h('div', { class: 'todo__main' },
        h('button', { type: 'button', class: 'linklike acard__title', 'data-action': 'open-conversation', onclick: () => openConversation(c.id) }, c.title || t(KIND[c.kind])),
        h('span', { class: 'acard__company' }, [t(KIND[c.kind]), c.last_message_at ? fmtDateTime(c.last_message_at) : null, t('ai.messages_count', { count: num(c.messages_count) })].filter(Boolean).join(' · ')),
        h('span', { class: 'todo__line' }, ...[c.pending_request_id ? badge(t('ai.waiting'), 'medium') : null, c.is_archived ? badge(t('contacts.archived'), 'neutral') : null,
          c.flagged_count > 0 ? badge(t('ai.flagged_count', { count: num(c.flagged_count) }), 'high') : null,
          c.scores_count > 0 ? badge(t('ai.average_score', { score: formatNumber(Number(c.average_score), { minimumFractionDigits: 1, maximumFractionDigits: 1 }), count: num(c.scores_count) }), 'neutral') : null].filter(Boolean))),
      h('div', { class: 'todo__actions' }, button({ label: t(c.is_archived ? 'contacts.restore' : 'contacts.archive'), variant: 'ghost', size: 'sm', extra: { 'data-action': c.is_archived ? 'restore-conversation' : 'archive-conversation' },
        onClick: async () => { try { await api.archiveConversation(c.id, !c.is_archived); if (state.conversation?.id === c.id) closeConversation(); load({ keep: true }); } catch (err) { showDbError(err); } } })))))
      : h('p', { class: 'muted', 'data-testid': 'conversations-empty' }, t('ai.no_conversations'));
    const archivedToggle = checkGroup({ legend: t('ai.filter_more'), values: state.archived ? ['archived'] : [], options: [{ value: 'archived', label: t('ai.show_archived') }],
      onChange: (v) => { state.archived = v.includes('archived'); load({ keep: true }); } });

    box.replaceChildren(...[
      h('p', { class: 'notice notice--info', 'data-testid': 'disclaimer' }, t('ai.disclaimer')),
      card({ title: t('ai.setup_title'), class: 'ai__setup', children: [kind.root, offer.root, lang.root] }),
      card({ title: t('ai.sent.title'), class: 'ai__preview', children: [sentBox] }),
      transcript,
      pending && !archived ? pendingCard(conv, pending) : null,
      compose,
      card({ title: t('ai.conversations_title'), class: 'ai__list', children: [list, archivedToggle.root] }),
      card({ title: t('ai.cv.title'), class: 'ai__cv', children: [h('details', {}, h('summary', {}, t('ai.cv.summary', { chars: num(cvText.length) })), cv.root, h('div', { class: 'row' }, cvSave))] }),
      h('p', { class: 'muted' }, h('a', { href: href('/settings') }, t('nav.settings'))),
    ].filter(Boolean));
    previewCard(sentBox);
    syncSend();
  }

  body.append(box);
  return load();
}
