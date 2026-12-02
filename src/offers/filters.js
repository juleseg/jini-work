// État des filtres de la liste, mémorisé dans le navigateur (localStorage) entre deux visites.
import { getStored, setStored } from '../prefs.js';

export const PAGE_SIZE = 50;
export const GRADES = ['A', 'B', 'C', 'D'];
export const RISKS = ['low', 'medium', 'high', 'blocking'];
export const CONTRACT_FILTERS = ['cdi', 'alternance'];
// Types de lieu proposés → valeurs de offers.location_zone
export const ZONE_GROUPS = { idf: ['idf'], big_city: ['big_city'], field_france: ['field_france'], remote: ['remote_fr', 'remote_eu'] };
export const STATUSES = ['new', 'kept', 'applied', 'excluded', 'ignored'];
export const SORTS = ['score', 'deadline', 'newest'];
export const SECTORS = ['automotive_aftermarket', 'automotive_oem', 'mobility_ev', 'tech_saas', 'robotics_industrial', 'industrial_equipment', 'telecom_security', 'consumer', 'other'];
export const SOURCES = ['company_site', 'ats_teamtailor', 'ats_personio', 'ats_lever', 'ats_greenhouse', 'ats_workday', 'ats_other', 'wttj', 'linkedin', 'indeed', 'apec', 'france_travail', 'jobleads', 'arbeitsagentur', 'recruiter', 'referral', 'other'];

export const defaults = () => ({ q: '', grades: [], risks: [], contracts: [], zones: [], sector: '', source: '', tag: '', statuses: ['new', 'kept'], closingSoon: false, sort: 'score', sort2: '', pageSize: PAGE_SIZE, page: 0 });

const pick = (v, allowed) => (Array.isArray(v) ? allowed.filter((x) => v.includes(x)) : []);

/** Valide une valeur lue du stockage (jamais de confiance dans ce qu'on relit). */
export function sanitize(raw) {
  const d = defaults();
  if (!raw || typeof raw !== 'object') return d;
  return {
    q: typeof raw.q === 'string' ? raw.q.slice(0, 100) : '',
    grades: pick(raw.grades, GRADES), risks: pick(raw.risks, RISKS), contracts: pick(raw.contracts, CONTRACT_FILTERS),
    zones: pick(raw.zones, Object.keys(ZONE_GROUPS)),
    sector: SECTORS.includes(raw.sector) ? raw.sector : '', source: SOURCES.includes(raw.source) ? raw.source : '',
    statuses: Array.isArray(raw.statuses) ? pick(raw.statuses, STATUSES) : d.statuses,
    tag: typeof raw.tag === 'string' ? raw.tag.trim().toLowerCase().slice(0, 24) : '', // étape 13b : étiquette (table tags)
    closingSoon: raw.closingSoon === true, sort: SORTS.includes(raw.sort) ? raw.sort : 'score', page: 0,
    // étape 13 : second tri et taille de page (affichage seulement)
    sort2: ['score', 'deadline', 'newest', 'company', 'title'].includes(raw.sort2) ? raw.sort2 : '', pageSize: [25, 50, 100].includes(raw.pageSize) ? raw.pageSize : PAGE_SIZE,
  };
}
export function loadFilters() {
  try { return sanitize(JSON.parse(getStored('offerFilters') || 'null')); } catch { return defaults(); }
}
export function saveFilters(f) {
  const { page, ...rest } = f; // la page n'est pas mémorisée
  setStored('offerFilters', JSON.stringify(rest));
}
/** Nombre de filtres différents des valeurs par défaut (pour le résumé du panneau). */
export function activeCount(f) {
  const d = defaults();
  let n = 0;
  for (const k of ['grades', 'risks', 'contracts', 'zones']) if (f[k].length) n++;
  if (f.q.trim()) n++;
  if (f.sector) n++;
  if (f.source) n++;
  if (f.closingSoon) n++;
  if (f.tag) n++;
  if (JSON.stringify(f.statuses) !== JSON.stringify(d.statuses)) n++;
  return n;
}
