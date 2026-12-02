// Mise en forme pour l'affichage. Aucune règle métier : uniquement du formatage.
import { t, formatNumber, formatDate } from '../i18n.js';
import { PERIOD, ZONE, SOURCE, lbl } from './labels.js';

/** Date « AAAA-MM-JJ » de la base → Date locale (évite le décalage de fuseau). */
export function dateOnly(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}
export const fmtDate = (s) => { const d = dateOnly(s); return d ? formatDate(d) : null; };
export const fmtDateTime = (s) => (s ? formatDate(new Date(s), { dateStyle: 'medium', timeStyle: 'short' }) : null);

/** Salaire affiché, à titre d'information (jamais un filtre). */
export function salaryText(o) {
  const a = o.salary_min; const b = o.salary_max;
  if (a == null && b == null) return null;
  const cur = (o.salary_currency ?? 'EUR').trim() || 'EUR';
  const f = (n) => formatNumber(n, { style: 'currency', currency: cur, maximumFractionDigits: 0 });
  const range = a != null && b != null && a !== b ? `${f(a)} – ${f(b)}` : f(a ?? b);
  return `${range} ${t(PERIOD[o.salary_period] ?? PERIOD.year)}`;
}

/** Lieu : télétravail → type de lieu ; sinon la ville, à défaut le type de lieu. */
export function locationText(o) {
  if (o.location_zone === 'remote_fr' || o.location_zone === 'remote_eu') return t(ZONE[o.location_zone]);
  return o.city || t(ZONE[o.location_zone] ?? 'field.unknown');
}

export function experienceText(o) {
  if (o.exp_min_years == null && o.exp_max_years == null) return t('field.unknown');
  if (o.exp_max_years != null) return t('field.experience_years', { min: o.exp_min_years ?? 0, max: o.exp_max_years });
  return t('field.experience_min', { min: o.exp_min_years });
}

/** Lien externe sûr : http(s) uniquement. */
export function safeUrl(u) {
  try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; }
}

/** Nom d'une source : type traduit, suivi de l'étiquette libre si elle existe. */
export function sourceName(s) {
  const kind = lbl(SOURCE, s.source_kind);
  return s.source_label ? `${kind} · ${s.source_label}` : kind;
}
