// Statistiques : lecture seule de trois vues. Tous les chiffres (effectifs, taux, moyennes, seuil des 5 observations,
// semaines, ordre des lignes) sont calculés par la base ; rien n'est recalculé ici.
import { getClient } from '../supabase.js';

const must = ({ data, error }) => { if (error) throw error; return data; };

export async function loadStats() {
  const c = await getClient();
  const [overview, weeks, breakdown] = await Promise.all([
    c.from('v_stats_overview').select('*').maybeSingle().then(must),
    c.from('v_stats_weekly').select('*').order('week_start', { ascending: true }).then(must),
    c.from('v_stats_breakdown').select('*').order('dimension', { ascending: true }).order('sort_rank', { ascending: true }).then(must),
  ]);
  // étape 13b : statistiques par étiquette (v_stats_tags, même seuil d'observations) ; un échec n'empêche pas le reste
  const tags = await c.from('v_stats_tags').select('*').order('name', { ascending: true }).then(must, () => []);
  return { overview, weeks: weeks ?? [], breakdown: breakdown ?? [], tags: tags ?? [] };
}
