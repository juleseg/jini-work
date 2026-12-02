// Étiquettes (D64, étape 13b) : rangées en base (migration 0023). Lecture par les vues v_tag_links, v_tags et
// v_stats_tags ; écriture uniquement par les fonctions de la base (set_item_tags, add_tag_to_items, rename_tag,
// archive_tag, restore_tag, import_tag_prefs). Ici : un index en mémoire pour l'affichage, rien de calculé.
import { getClient } from '../supabase.js';
import { get as getPref, set as setPref } from '../ui/store.js';

const must = ({ data, error }) => { if (error) throw error; return data; };
async function rpc(name, args) { const c = await getClient(); return must(await c.rpc(name, args)); }

/** Types d'éléments : noms du site → noms de la base. */
export const KINDS = { offer: 'offer', app: 'application', application: 'application', contact: 'contact' };
const kindOf = (k) => KINDS[k] ?? k;
const MAX_AGE = 60_000;

let index = null;   // { at, byItem: Map('<kind>:<id>' → [noms]), names: [noms actifs] }
let loading = null;
const listeners = new Set();
export function onTagsChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const notify = () => listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });

/** Reprise des étiquettes encore rangées dans les préférences du navigateur (étape 13), une seule fois. */
async function importLegacy() {
  const legacy = getPref('tags');
  if (!legacy || typeof legacy !== 'object' || !Object.keys(legacy).length) return null;
  const res = await rpc('import_tag_prefs', { p_tags: legacy });
  setPref({ tags: {} });
  return res;
}

/** Charge l'index (60 s de cache). En cas d'échec, l'index reste vide : l'affichage continue sans étiquettes. */
export function loadTagIndex(force = false) {
  if (!force && index && Date.now() - index.at < MAX_AGE) return Promise.resolve(index);
  if (loading) return loading;
  loading = (async () => {
    try {
      try { await importLegacy(); } catch { /* reprise retentée au prochain chargement */ }
      const c = await getClient();
      const [links, tags] = await Promise.all([
        c.from('v_tag_links').select('tag_id,name,kind,target_id').order('name').limit(5000).then(must),
        c.from('v_tags').select('id,name,archived').eq('archived', false).order('name').limit(1000).then(must),
      ]);
      const byItem = new Map();
      for (const l of links) {
        const k = `${l.kind}:${l.target_id}`;
        if (!byItem.has(k)) byItem.set(k, []);
        byItem.get(k).push(l.name);
      }
      index = { at: Date.now(), byItem, names: tags.map((x) => x.name) };
    } catch {
      index = index ?? { at: 0, byItem: new Map(), names: [] };
    } finally { loading = null; }
    notify();
    return index;
  })();
  return loading;
}
export const invalidateTags = () => { if (index) index.at = 0; };

/** Étiquettes d'un élément (depuis l'index déjà chargé). */
export const tagsOf = (kind, id) => index?.byItem.get(`${kindOf(kind)}:${id}`) ?? [];
/** Noms des étiquettes actives (suggestions, filtres). */
export const allTags = () => index?.names ?? [];

/** Identifiants des éléments d'un type portant une étiquette (filtre fait sur la table, pas sur la page affichée). */
export async function idsWithTag(kind, name) {
  const c = await getClient();
  const rows = must(await c.from('v_tag_links').select('target_id').eq('kind', kindOf(kind)).eq('name', name).limit(5000));
  return rows.map((r) => r.target_id);
}

/** Étiquettes actives d'UN élément, relues dans la table (jamais depuis le cache) : base de toute modification. */
export async function itemTags(kind, id) {
  const c = await getClient();
  const rows = must(await c.from('v_tag_links').select('name').eq('kind', kindOf(kind)).eq('target_id', id).order('name').limit(50));
  const names = rows.map((r) => r.name);
  if (index) index.byItem.set(`${kindOf(kind)}:${id}`, names);
  return names;
}

export async function setItemTags(kind, id, names) {
  const r = await rpc('set_item_tags', { p_kind: kindOf(kind), p_id: id, p_names: names });
  if (index) { index.byItem.set(`${kindOf(kind)}:${id}`, r.tags ?? []); r.tags?.forEach((n) => { if (!index.names.includes(n)) index.names = [...index.names, n].sort(); }); }
  invalidateTags(); notify();
  return r;
}
export async function addTagToItems(kind, ids, name) {
  const r = await rpc('add_tag_to_items', { p_kind: kindOf(kind), p_ids: ids, p_name: name });
  await loadTagIndex(true);
  return r;
}
export async function renameTag(id, name) { const r = await rpc('rename_tag', { p_tag_id: id, p_name: name }); await loadTagIndex(true); return r; }
export async function archiveTag(id) { const r = await rpc('archive_tag', { p_tag_id: id }); await loadTagIndex(true); return r; }
export async function restoreTag(id) { const r = await rpc('restore_tag', { p_tag_id: id }); await loadTagIndex(true); return r; }

/** Liste pour les réglages (comptes par type, archivées comprises). */
export async function listTags() {
  const c = await getClient();
  return must(await c.from('v_tags').select('id,name,archived,archived_at,offers,applications,contacts,total').order('archived').order('name').limit(1000));
}
/** Statistiques par étiquette (calculées par la base, seuil d'observations compris). */
export async function loadTagStats() {
  const c = await getClient();
  return must(await c.from('v_stats_tags').select('tag_id,name,offers,contacts,tracked,applied,eligible,responses,interviews,enough,response_rate_pct,interview_rate_pct').order('name').limit(1000));
}
/** Pour les exports : étiquettes de chaque élément d'un type, lues dans la table (toutes, pas seulement la page). */
export async function tagMap(kind) {
  const c = await getClient();
  const rows = must(await c.from('v_tag_links').select('target_id,name').eq('kind', kindOf(kind)).order('name').limit(20000));
  const m = new Map();
  rows.forEach((r) => { if (!m.has(r.target_id)) m.set(r.target_id, []); m.get(r.target_id).push(r.name); });
  return m;
}
