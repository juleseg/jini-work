// Session, connexion par lien magique, contrôle du propriétaire, déconnexion.
import { getClient, classifyError, setSessionExpiredHandler } from './supabase.js';

// status : 'loading' | 'signed_out' | 'signed_in' | 'error'
// notice : { kind: 'info' | 'error', key } affiché sur l'écran de connexion
let state = { status: 'loading', session: null, notice: null, error: null };
const listeners = new Set();
let userInitiated = false;
let verifiedUser = null;

export const getState = () => state;
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function setState(next) { state = { ...state, ...next }; listeners.forEach((fn) => fn(state)); }

/** Erreurs dans l'URL au retour d'un lien magique (lien expiré ou déjà utilisé). */
function consumeUrlError() {
  const params = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const err = params.get('error') || hash.get('error');
  if (!err) return null;
  const code = params.get('error_code') || hash.get('error_code');
  history.replaceState(null, '', window.location.pathname);
  return { kind: 'error', key: code === 'otp_expired' || err === 'access_denied' ? 'auth.error.link_expired' : 'auth.error.generic' };
}

export const redirectUrl = () => window.location.origin + window.location.pathname;

async function verifyOwner(client, session) {
  if (verifiedUser === session.user.id) return true;
  const { data, error } = await client.rpc('claim_ownership');
  if (error) throw error;
  if (data === true) verifiedUser = session.user.id;
  return data === true;
}

async function adopt(client, session) {
  setState({ status: 'loading' });
  try {
    if (await verifyOwner(client, session)) { setState({ status: 'signed_in', session, notice: null, error: null }); return; }
    userInitiated = true;
    // L'état est posé AVANT la déconnexion : l'événement SIGNED_OUT qui suit est alors ignoré (déjà traité).
    setState({ status: 'signed_out', session: null, notice: { kind: 'error', key: 'auth.not_owner_hint' } });
    await client.auth.signOut();
  } catch (err) {
    const kind = classifyError(err);
    if (kind === 'session') { await expireSession(); return; }
    setState({ status: 'error', error: err });
  }
}

export async function init() {
  try {
    const client = await getClient();
    const urlNotice = consumeUrlError();
    if (!init.subscribed) {
      init.subscribed = true;
      client.auth.onAuthStateChange((event, session) => {
        if (event === 'INITIAL_SESSION') return;
        // Pas d'appel Supabase asynchrone directement dans ce rappel : on diffère.
        setTimeout(() => onAuthEvent(client, event, session), 0);
      });
    }
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    if (data.session) await adopt(client, data.session);
    else setState({ status: 'signed_out', session: null, notice: urlNotice ?? state.notice, error: null });
  } catch (err) {
    setState({ status: 'error', error: err });
  }
}

function onAuthEvent(client, event, session) {
  if (event === 'SIGNED_IN' && session) {
    if (state.status === 'signed_in' && state.session?.user.id === session.user.id) { state.session = session; return; }
    try { localStorage.removeItem('jw.signout.reason'); } catch { /* ignoré */ }
    adopt(client, session);
  } else if (event === 'SIGNED_OUT') {
    verifiedUser = null;
    if (state.status === 'signed_out') { userInitiated = false; return; } // déjà traité (ex. compte non autorisé)
    // Déconnexion pour inactivité venue d'un autre onglet : même message (raison partagée, 2 minutes au plus).
    const idle = signOutReason === 'idle' || idleSignOutRecent();
    const expired = !userInitiated && !idle;
    userInitiated = false; signOutReason = null;
    setState({ status: 'signed_out', session: null, notice: idle ? { kind: 'info', key: 'ui.privacy.signed_out_idle' }
      : expired ? { kind: 'error', key: 'auth.session_expired' } : { kind: 'info', key: 'auth.signed_out' } });
  } else if ((event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') && session) {
    state.session = session; // pas de nouveau rendu
  }
}

export async function signInWithEmail(email) {
  const client = await getClient();
  const { error } = await client.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: redirectUrl() } });
  return error ? { ok: false, key: authErrorKey(error) } : { ok: true };
}

export function authErrorKey(error) {
  const code = String(error?.code ?? '');
  const status = Number(error?.status ?? 0);
  if (['otp_disabled', 'signup_disabled', 'user_not_found'].includes(code)) return 'auth.error.not_authorized';
  if (code === 'email_address_not_authorized') return 'auth.error.email_delivery';
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || status === 429) return 'auth.error.rate_limit';
  if (code === 'validation_failed' || code === 'email_address_invalid') return 'auth.error.invalid_email';
  if (classifyError(error) === 'network') return 'auth.error.network';
  return 'auth.error.generic';
}

/** Raison de la déconnexion en cours : 'idle' (étape 13b, D71 : inactivité) change seulement le message affiché. */
let signOutReason = null;
export const lastSignOutReason = () => signOutReason;
const REASON_KEY = 'jw.signout.reason';
/** Vrai si une déconnexion pour inactivité a eu lieu dans ce navigateur (n'importe quel onglet) il y a moins de 2 min. */
export function idleSignOutRecent() {
  try { const d = JSON.parse(localStorage.getItem(REASON_KEY) || 'null'); return d?.reason === 'idle' && Date.now() - d.at < 120_000; } catch { return false; }
}
export async function signOut({ reason = null } = {}) {
  userInitiated = true; signOutReason = reason;
  try { if (reason) localStorage.setItem(REASON_KEY, JSON.stringify({ reason, at: Date.now() })); else localStorage.removeItem(REASON_KEY); } catch { /* ignoré */ }
  const client = await getClient();
  // Inactivité (D71) : seule la session de ce navigateur est fermée ; les autres appareils restent connectés.
  const { error } = await client.auth.signOut(reason === 'idle' ? { scope: 'local' } : undefined);
  if (error) { // déconnexion locale forcée si le serveur ne répond pas
    await client.auth.signOut({ scope: 'local' });
  }
}

/** Étape 13 : déconnecte toutes les sessions (tous les appareils), puis celle-ci. */
export async function signOutEverywhere() {
  userInitiated = true;
  const client = await getClient();
  const { error } = await client.auth.signOut({ scope: 'global' });
  if (error) { await client.auth.signOut({ scope: 'local' }); throw error; }
}

/** Session expirée détectée par une requête (JWT expiré) : déconnexion locale + message clair. */
export async function expireSession() {
  userInitiated = false;
  verifiedUser = null;
  try { const client = await getClient(); await client.auth.signOut({ scope: 'local' }); } catch { /* ignore */ }
  if (state.status !== 'signed_out') setState({ status: 'signed_out', session: null, notice: { kind: 'error', key: 'auth.session_expired' } });
}

setSessionExpiredHandler(() => { expireSession(); });
