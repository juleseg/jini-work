import { h } from '../dom.js';
import { t } from '../i18n.js';

// Clés littérales (pas de construction dynamique) pour que le contrôle i18n les voie.
const GRADE_KEYS = { A: 'score.grade.A', B: 'score.grade.B', C: 'score.grade.C', D: 'score.grade.D' };
const RISK_KEYS = { low: 'risk.low', medium: 'risk.medium', high: 'risk.high', blocking: 'risk.blocking' };

/** Badge de priorité A/B/C (D accepté). Lettre visible ; libellé complet pour les lecteurs d'écran. */
export function priorityBadge(grade, { full = false } = {}) {
  const key = GRADE_KEYS[grade];
  if (!key) throw new Error(`Unknown grade: ${grade}`);
  const label = t(key);
  return full
    ? h('span', { class: `badge badge--prio badge--${grade.toLowerCase()}` }, label)
    : h('span', { class: `badge badge--prio badge--${grade.toLowerCase()}`, title: label },
        h('span', { 'aria-hidden': 'true' }, grade), h('span', { class: 'sr-only' }, label));
}

/** Badge de risque langue : low | medium | high | blocking. Le texte porte le sens, pas seulement la couleur. */
export function languageRiskBadge(level) {
  const key = RISK_KEYS[level];
  if (!key) throw new Error(`Unknown risk: ${level}`);
  return h('span', { class: `badge badge--${level}` }, t(key));
}

export function badge(label, tone = 'success') { return h('span', { class: `badge badge--${tone}` }, label); }
