// Client Supabase (clé publique uniquement) et gestion centrale des erreurs.
import { CONFIG } from '../config.js';
import { t } from './i18n.js';
import { showToast } from './components/toast.js';

// supabase-js : version épinglée, chargée depuis un CDN (pas d'étape de compilation).
export const SUPABASE_JS_VERSION = '2.119.2';
const SUPABASE_JS_URL = `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@${SUPABASE_JS_VERSION}/+esm`;

// Flux « implicite » : le lien magique fonctionne même s'il est ouvert dans un autre navigateur que celui
// qui l'a demandé (cas courant : e-mail ouvert dans l'application Mail du téléphone). Accès protégé par la RLS.
const AUTH_FLOW = 'implicit';

function jwtRole(key) {
  try { return JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role; } catch { return null; }
}

export function isConfigured() {
  const { supabaseUrl: u, supabasePublishableKey: k } = CONFIG;
  return /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(u ?? '') && typeof k === 'string' && k.length > 20 && !/^YOUR_|^<|^TODO/i.test(k);
}

let clientPromise;
export function getClient() {
  clientPromise ??= (async () => {
    const key = CONFIG.supabasePublishableKey;
    // Garde-fou : refuser toute clé privée dans le navigateur.
    if (key.startsWith('sb_secret_') || jwtRole(key) === 'service_role') throw new Error('Forbidden key in browser config');
    const { createClient } = await import(/* webpackIgnore: true */ SUPABASE_JS_URL);
    return createClient(CONFIG.supabaseUrl, key, {
      auth: { flowType: AUTH_FLOW, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
  })();
  clientPromise.catch(() => { clientPromise = undefined; }); // permet de réessayer
  return clientPromise;
}

/** Classe une erreur Supabase : 'session' | 'rls' | 'network' | 'unknown'. */
export function classifyError(err) {
  const code = String(err?.code ?? '');
  const status = Number(err?.status ?? err?.statusCode ?? 0);
  const msg = String(err?.message ?? '').toLowerCase();
  if (code === '42501') return status === 401 ? 'session' : 'rls'; // 401 = rôle anon (session absente/expirée)
  if (status === 401 || ['PGRST301', 'PGRST303', 'bad_jwt', 'session_not_found', 'refresh_token_not_found'].includes(code)
      || msg.includes('jwt expired') || msg.includes('invalid jwt')) return 'session';
  if (status === 403 || msg.includes('row-level security') || msg.includes('permission denied')) return 'rls';
  if (err?.name === 'AuthRetryableFetchError' || err?.name === 'TypeError' || msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('load failed')) return 'network';
  return 'unknown';
}

/** Décrit une erreur pour l'interface (aucun texte en dur : clés i18n). */
export function describeError(err) {
  const kind = classifyError(err);
  const messageKey = { session: 'auth.session_expired', rls: 'error.rls', network: 'error.network', unknown: 'error.generic' }[kind];
  return { kind, messageKey, code: err?.code ? String(err.code) : null };
}

let onSessionExpired = () => {};
export function setSessionExpiredHandler(fn) { onSessionExpired = fn; }

/** Gestionnaire central : notification + réaction à une session expirée. À appeler pour toute action échouée. */
export function reportError(err, { toast = true } = {}) {
  const info = describeError(err);
  if (info.kind === 'session') onSessionExpired();
  else if (toast) showToast(t(info.messageKey), { kind: 'error' });
  return info;
}
