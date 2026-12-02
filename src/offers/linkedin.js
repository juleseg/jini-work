// Liste B : liens de recherche LinkedIn (Easy Apply). Aucune lecture de LinkedIn : on fabrique seulement des liens
// que l'utilisatrice ouvre elle-même. Gabarit : conception.md §5.11 (paramètres non documentés par LinkedIn).

// Recherches par défaut, utilisées seulement si settings.linkedin_searches est vide.
export const DEFAULT_SEARCHES = [
  { id: 'kam-paris', labelKey: 'linkedin.search.kam_paris', keywords: 'Key Account Manager', location: 'Paris, Île-de-France, France', contract: 'cdi', easyApply: true },
  { id: 'bd-english', labelKey: 'linkedin.search.bd_english', keywords: 'Business Developer English', location: 'France', contract: 'cdi', easyApply: true },
  { id: 'partnership', labelKey: 'linkedin.search.partnership', keywords: 'Partnership Manager OR Channel Manager', location: 'France', contract: 'cdi', easyApply: true },
  { id: 'aftermarket', labelKey: 'linkedin.search.aftermarket', keywords: 'automotive aftermarket', location: 'France', contract: 'cdi', easyApply: true },
  { id: 'korean', labelKey: 'linkedin.search.korean', keywords: 'Korean speaking', location: 'European Union', contract: 'cdi', easyApply: true },
];

/** Accepte les champs de settings.linkedin_searches (snake_case ou camelCase) ; ignore les entrées inutilisables. */
export function normalizeSearches(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((s) => s && typeof s === 'object' && typeof s.keywords === 'string' && s.keywords.trim()).map((s, i) => ({
    id: String(s.id ?? `s${i}`), label: typeof s.label === 'string' ? s.label : null, labelKey: s.labelKey ?? null,
    keywords: s.keywords.trim(), location: typeof s.location === 'string' ? s.location : '',
    contract: s.contract === 'alternance' ? 'alternance' : 'cdi', remote: s.remote === true,
    easyApply: (s.easyApply ?? s.easy_apply) !== false,
  }));
}

export function buildLinkedinUrl(s, period = 'week') {
  const p = new URLSearchParams();
  // alternance : mot-clé « alternance », sans filtre de type d'emploi
  p.set('keywords', s.contract === 'alternance' ? `${s.keywords} alternance` : s.keywords);
  if (s.location) p.set('location', s.location);
  if (s.easyApply) p.set('f_AL', 'true');
  p.set('f_TPR', period === '24h' ? 'r86400' : 'r604800');
  if (s.contract !== 'alternance') p.set('f_JT', 'F');
  p.set('f_E', '2,3,4');
  if (s.remote) p.set('f_WT', '2');
  p.set('sortBy', 'DD');
  return `https://www.linkedin.com/jobs/search/?${p.toString()}`;
}
