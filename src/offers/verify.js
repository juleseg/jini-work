// Étape 11c (ETAPE 18) : affichage de la vérification des offres (badges, fiche, rappels, widget d'accueil).
// Tout vient de la base (v_offer_verification, v_offer_verification_today, offer_verifications) ; les actions appellent
// request_offer_recheck, set_offer_url, clear_offer_verify_flag et restore_offer. Aucune écriture directe en table.
import { h } from '../dom.js';
import { t, formatNumber } from '../i18n.js';
import { href } from '../router.js';
import { card } from '../components/card.js';
import { button, setBusy } from '../components/button.js';
import { badge } from '../components/badge.js';
import { field } from '../components/field.js';
import { openModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { errorState, loadingState } from '../components/states.js';
import { describeError, reportError } from '../supabase.js';
import { showDbError } from './actions.js';
import { fmtDate, fmtDateTime } from './format.js';
import * as api from './verify-api.js';

// Clés littérales (contrôle i18n). Couleurs déjà vérifiées par le contrôle des contrastes ; le texte porte le sens.
export const STATE_KEYS = { verified: 'ui.verify.state.verified', never_verified: 'ui.verify.state.never_verified', reverify: 'ui.verify.state.reverify', may_close: 'ui.verify.state.may_close', to_confirm: 'ui.verify.state.to_confirm', missing_link: 'ui.verify.state.missing_link', closed: 'ui.verify.state.closed', closed_since: 'ui.verify.state.closed_since' };
const TONE = { reverify: 'medium', may_close: 'high', to_confirm: 'medium', missing_link: 'medium', closed: 'neutral', closed_since: 'high' };
const EXPLAIN = { verified: 'ui.verify.explain.verified', never_verified: 'ui.verify.explain.never_verified', reverify: 'ui.verify.explain.reverify', may_close: 'ui.verify.explain.may_close', to_confirm: 'ui.verify.explain.to_confirm', missing_link: 'ui.verify.explain.missing_link', closed: 'ui.verify.explain.closed', closed_since: 'ui.verify.explain.closed_since' };
const TRANS = { verified: 'ui.verify.tr.verified', unverifiable: 'ui.verify.tr.unverifiable', to_confirm: 'ui.verify.tr.to_confirm', closed_by_check: 'ui.verify.tr.closed_by_check', confirmed_closed: 'ui.verify.tr.confirmed_closed', closed_seen_application: 'ui.verify.tr.closed_seen_application', already_closed: 'ui.verify.tr.already_closed', reopened_by_owner: 'ui.verify.tr.reopened_by_owner', link_added: 'ui.verify.tr.link_added', stale_ignored: 'ui.verify.tr.stale_ignored', flag_cleared_by_owner: 'ui.verify.tr.flag_cleared_by_owner' };
const SRC = { task: 'ui.verify.src.task', sweep: 'ui.verify.src.sweep', manual: 'ui.verify.src.manual' };
const KIND = { http_404: 'ui.verify.kind.http_404', http_410: 'ui.verify.kind.http_410', filled_message: 'ui.verify.kind.filled_message', deadline_passed: 'ui.verify.kind.deadline_passed', redirect_to_list: 'ui.verify.kind.redirect_to_list', redirect_to_home: 'ui.verify.kind.redirect_to_home', apply_button_missing: 'ui.verify.kind.apply_button_missing', linkedin: 'ui.verify.kind.linkedin', robots_disallow: 'ui.verify.kind.robots_disallow', login_required: 'ui.verify.kind.login_required', blocked: 'ui.verify.kind.blocked', timeout: 'ui.verify.kind.timeout', http_5xx: 'ui.verify.kind.http_5xx', unreadable: 'ui.verify.kind.unreadable', other: 'ui.verify.kind.other' };
const TODAY_KEYS = { offer_may_close: 'ui.verify.today.may_close', offer_closed_since: 'ui.verify.today.closed_since', offer_to_confirm: 'ui.verify.today.to_confirm' };
const ERR = [['cannot be rechecked', 'ui.verify.err.closed'], ['has no link', 'ui.verify.err.no_link'], ['https address', 'ui.verify.err.https'], ['already has a link', 'ui.verify.err.has_link'], ['nothing to clear', 'ui.verify.err.nothing'], ['cannot be restored', 'ui.verify.err.not_restorable']];
const tr = (map, k) => (k && map[k] ? t(map[k]) : k ?? '');

/** Refus de la base (22023) → message clair ; sinon traitement commun (session, droits, réseau, introuvable). */
function dbError(err) {
  const m = `${err?.message ?? ''} ${err?.hint ?? ''}`;
  const hit = String(err?.code) === '22023' && ERR.find(([s]) => m.includes(s));
  if (hit) showToast(t(hit[1]), { kind: 'error' }); else showDbError(err);
  return String(err?.code) === 'P0002' || hit?.[1] === 'ui.verify.err.nothing' || hit?.[1] === 'ui.verify.err.has_link'; // état changé ailleurs : relire
}
const quote = (x) => t('ui.verify.quote', { text: x });

/** « Vérifiée il y a X jours » (X calculé par la base) ou « Jamais vérifiée ». */
export function ageText(v) {
  if (!v.last_verified_at || v.days_since_verified == null) return t('ui.verify.never');
  const d = Number(v.days_since_verified);
  if (d <= 0) return t('ui.verify.today_ago');
  return d === 1 ? t('ui.verify.yesterday') : t('ui.verify.days_ago', { days: formatNumber(d) });
}

/** Badges d'une offre : âge de la vérification, puis état (« À confirmer », « À revérifier », « Peut être fermée »…). */
export function verifyBadges(v) {
  if (!v) return null;
  const s = v.verify_state;
  const out = [];
  if (s === 'missing_link') out.push(badge(t(STATE_KEYS.missing_link), TONE.missing_link));
  else if (s === 'closed') { if (v.closed_by_check_at) out.push(badge(t('ui.verify.closed_by_check'), 'neutral')); }
  else {
    out.push(badge(ageText(v), s === 'verified' ? 'success' : 'neutral'));
    if (TONE[s]) out.push(badge(s === 'closed_since' && v.closed_seen_at ? t('ui.verify.closed_since_on', { date: fmtDate(v.closed_seen_at) }) : t(STATE_KEYS[s]), TONE[s]));
    if (v.priority_requested) out.push(badge(t('ui.verify.requested'), 'neutral'));
  }
  return out.length ? h('span', { class: 'vbadges', 'data-verify': s }, out) : null;
}

const evidenceText = (kind, ev, code) => [kind ? tr(KIND, kind) : null, code ? `HTTP ${code}` : null, ev ? quote(ev) : null].filter(Boolean).join(' · ') || '—';

function historyTable(rows) {
  if (!rows.length) return h('p', { class: 'muted', 'data-testid': 'verify-history-empty' }, t('ui.verify.history_empty'));
  return h('div', { class: 'otable-wrap' }, h('table', { class: 'vhist', 'data-testid': 'verify-history' },
    h('caption', { class: 'sr-only' }, t('ui.verify.history')),
    h('thead', {}, h('tr', {}, ['ui.verify.col.date', 'ui.verify.col.result', 'ui.verify.col.evidence', 'ui.verify.col.source'].map((k) => h('th', { scope: 'col' }, t(k))))),
    h('tbody', {}, rows.map((r) => h('tr', { 'data-transition': r.transition },
      h('td', { 'data-label': t('ui.verify.col.date') }, fmtDateTime(r.checked_at) ?? '—'),
      h('td', { 'data-label': t('ui.verify.col.result') }, tr(TRANS, r.transition)),
      h('td', { 'data-label': t('ui.verify.col.evidence') }, evidenceText(r.evidence_kind, r.evidence, r.http_status)),
      h('td', { 'data-label': t('ui.verify.col.source') }, tr(SRC, r.source)))))));
}

/** Fenêtre de confirmation commune (« Ce n'est pas fermé », « Lever la mention », « Restaurer »). */
function confirmThen(title, text, label, action, run) {
  openModal({ title, body: [h('p', {}, text)], actions: [{ label: t('action.cancel'), variant: 'secondary', onClick: (c) => c() },
    { label, variant: 'primary', extra: { 'data-action': `confirm-${action}` }, onClick: (c) => { c(); run(); } }] });
}
/** Bouton d'action confirmée : occupé dès la confirmation (pas de second envoi pendant l'appel). */
function confirmBtn(label, variant, action, title, text, run) {
  const b = button({ label, variant, extra: { 'data-action': action }, onClick: () => { if (b.getAttribute('aria-busy') !== 'true') confirmThen(title, text, label, action, () => run(b)); } });
  return b;
}

/** Carte « Vérification de l'annonce » de la fiche offre : état, preuve, actions, historique. */
export function verifyCard(offerId, { onChanged } = {}) {
  const box = h('section', { class: 'card', 'data-testid': 'verify-card' });
  const head = h('h2', { class: 'card__title' }, t('ui.verify.title'));
  const body = h('div', { class: 'card__body' });
  box.append(head, body);
  const done = (key) => { showToast(t(key), { kind: 'success' }); onChanged ? onChanged() : load(); };
  async function act(btn, fn, key) {
    if (btn) setBusy(btn, true);
    try { await fn(); done(key); } catch (err) { if (dbError(err)) { onChanged ? onChanged() : load(); } else if (btn?.isConnected) setBusy(btn, false); }
  }

  function paint(v, hist) {
    const s = v.verify_state;
    const kids = [verifyBadges(v), h('p', { 'data-testid': 'verify-explain' }, t(EXPLAIN[s] ?? EXPLAIN.verified))];
    if (v.last_check_at) kids.push(h('p', { class: 'muted', 'data-testid': 'verify-last' }, t('ui.verify.last_check', { date: fmtDateTime(v.last_check_at) }), ' · ', evidenceText(v.last_check_kind, v.last_check_evidence)));
    if (s === 'to_confirm' && (v.pending_evidence || v.pending_weak_kind)) kids.push(h('p', { 'data-testid': 'verify-evidence' }, t('ui.verify.pending_since', { date: fmtDate(v.pending_weak_since) ?? '—' }), ' ', evidenceText(v.pending_weak_kind, v.pending_evidence)));
    if ((s === 'closed' && v.closed_by_check_at) || s === 'closed_since') kids.push(h('p', { 'data-testid': 'verify-evidence' }, t(s === 'closed' ? 'ui.verify.closed_on' : 'ui.verify.seen_closed_on', { date: fmtDate(v.closed_by_check_at ?? v.closed_seen_at) ?? '—' }), ' ', evidenceText(v.closed_evidence_kind, v.closed_evidence)));
    if (v.priority_requested) kids.push(h('p', { class: 'muted', 'data-testid': 'verify-requested' }, t('ui.verify.requested_on', { date: fmtDateTime(v.priority_requested_at) ?? '—' })));
    const actions = [];
    if (v.has_link && v.open_state !== 'closed') {
      const b = button({ label: t('ui.verify.recheck'), variant: 'secondary', extra: { 'data-action': 'recheck' }, onClick: () => act(b, () => api.requestRecheck(offerId), 'ui.verify.recheck_done') });
      actions.push(b);
    }
    if (s === 'to_confirm') actions.push(confirmBtn(t('ui.verify.not_closed'), 'secondary', 'clear-to-confirm', t('ui.verify.not_closed'), t('ui.verify.not_closed_text'), (b) => act(b, () => api.clearFlag(offerId, 'to_confirm'), 'ui.verify.cleared')));
    if (s === 'closed_since') actions.push(confirmBtn(t('ui.verify.clear_mention'), 'secondary', 'clear-closed-since', t('ui.verify.clear_mention'), t('ui.verify.clear_mention_text'), (b) => act(b, () => api.clearFlag(offerId, 'closed_since'), 'ui.verify.cleared')));
    if (s === 'closed' && v.closed_by_check_at) actions.push(confirmBtn(t('offers.restore'), 'primary', 'restore-verified', t('ui.verify.restore_title'), t('ui.verify.restore_text'), (b) => act(b, () => api.restoreVerified(offerId), 'ui.verify.restored')));
    if (actions.length) kids.push(h('div', { class: 'row' }, actions));
    if (s === 'missing_link') kids.push(linkForm());
    kids.push(h('h3', { class: 'vhist__title' }, t('ui.verify.history')), historyTable(hist));
    body.replaceChildren(...kids);
  }

  function linkForm() {
    const f = field({ label: t('ui.verify.link_label'), type: 'url', inputmode: 'url', hint: t('ui.verify.link_hint') });
    f.input.maxLength = 2000; f.input.dataset.verifyLink = '';
    const submit = button({ label: t('action.save'), variant: 'primary', type: 'submit', extra: { 'data-action': 'save-link' } });
    const form = h('form', { class: 'form', novalidate: true, 'data-form': 'offer-link' }, f.root, h('div', { class: 'row' }, submit));
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); f.setError(null);
      const v = f.input.value.trim();
      let ok = false; try { const u = new URL(v); ok = u.protocol === 'https:' && !/\s/.test(v); } catch { ok = false; }
      if (!ok) { f.setError(t('ui.verify.err.https')); f.input.focus(); return; } // la base refuse aussi (22023)
      setBusy(submit, true);
      try { await api.setOfferUrl(offerId, v); done('ui.verify.link_saved'); } catch (err) {
        setBusy(submit, false);
        if (String(err?.code) === '22023' && /https address/.test(err?.message ?? '')) { f.setError(t('ui.verify.err.https')); f.input.focus(); } else if (dbError(err)) (onChanged ? onChanged() : load());
      }
    });
    return form;
  }

  async function load() {
    body.replaceChildren(loadingState());
    try {
      const [v, hist] = await Promise.all([api.getVerify(offerId), api.getHistory(offerId)]);
      if (!v) { body.replaceChildren(h('p', { class: 'muted' }, t('ui.verify.none'))); return; }
      paint(v, hist);
    } catch (err) {
      const info = describeError(err);
      if (info.kind === 'session') { reportError(err); return; }
      body.replaceChildren(errorState({ info, onRetry: load }));
    }
  }
  load();
  return box;
}

/** Mention sur la fiche candidature : « clôturée depuis », « à confirmer », « peut être fermée » ou « fermée ». */
export function appVerifyNote(offerId) {
  const box = h('div', {});
  api.getVerify(offerId).then((v) => {
    if (!v || !['closed_since', 'to_confirm', 'may_close', 'closed'].includes(v.verify_state)) return;
    box.replaceChildren(card({ title: t('ui.verify.title'), children: [verifyBadges(v),
      h('p', { 'data-testid': 'app-verify-note' }, t(EXPLAIN[v.verify_state])),
      h('a', { href: href(`/offers/detail?id=${offerId}`) }, t('app.see_offer'))] }));
    box.dataset.verify = v.verify_state;
  }).catch(() => {}); // information secondaire : la fiche reste utilisable
  return box;
}

/** « À faire aujourd'hui » : candidatures « à postuler » dont l'annonce peut être fermée (v_offer_verification_today). */
export function todayVerifyCard(rows) {
  if (!rows.length) return null;
  return card({ title: `${t('ui.verify.today.title')} (${formatNumber(rows.length)})`, children: [h('ul', { class: 'todo' }, rows.map((r) => h('li', { class: 'todo__item', 'data-kind': r.kind, 'data-app': r.application_id },
    h('div', { class: 'todo__main' },
      h('a', { class: 'acard__title', href: href(`/applications/detail?id=${r.application_id}`) }, r.title),
      h('span', { class: 'acard__company' }, r.company),
      h('span', { class: 'todo__line' }, r.kind === 'offer_may_close' && r.days_since_verified == null ? t('ui.verify.today.may_close_never') : t(TODAY_KEYS[r.kind] ?? TODAY_KEYS.offer_may_close, { days: formatNumber(r.days_since_verified ?? 0) }), r.detail ? ` ${quote(r.detail)}` : '')),
    h('div', { class: 'todo__actions' }, h('a', { class: 'btn btn--secondary btn--sm', href: href(`/offers/detail?id=${r.offer_id}`), 'data-action': 'open-offer' }, t('ui.verify.open_offer'))))))] });
}

const WIDGET_STATES = ['may_close', 'to_confirm', 'reverify', 'missing_link', 'never_verified'];
/** Widget « Annonces à revérifier » : comptes par état (offres nouvelles ou retenues) et liste courte lus en base, liens vers la liste filtrée. */
export async function loadVerifyWidget(box, isCurrent) {
  box.replaceChildren(loadingState());
  try {
    const { counts, short } = await api.widgetData(WIDGET_STATES);
    if (!isCurrent()) return;
    const shown = counts.filter(([, n]) => n);
    box.replaceChildren(card({ title: t('ui.home.w.verify'), children: shown.length ? [
      h('ul', { class: 'vcounts' }, shown.map(([s, n]) => h('li', { 'data-verify-count': s }, h('a', { href: href(`/offers?verify=${s}`) }, t('ui.verify.count_line', { state: t(STATE_KEYS[s]), count: formatNumber(n) }))))),
      short.length ? h('ul', { class: 'todo' }, short.map((r) => h('li', { class: 'todo__item', 'data-verify-offer': r.offer_id },
        h('div', { class: 'todo__main' }, h('a', { class: 'acard__title', href: href(`/offers/detail?id=${r.offer_id}`) }, r.title),
          h('span', { class: 'acard__company' }, r.company), verifyBadges(r))))) : null,
      h('p', { class: 'field__hint' }, t('ui.verify.widget_hint'))] : [h('p', { class: 'muted', 'data-testid': 'verify-widget-empty' }, t('ui.verify.widget_empty'))] }));
  } catch (err) {
    if (!isCurrent()) return;
    box.replaceChildren(card({ title: t('ui.home.w.verify'), children: [errorState({ info: describeError(err), onRetry: () => loadVerifyWidget(box, isCurrent) })] }));
  }
}
