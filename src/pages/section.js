import { renderWithStates } from '../components/states.js';

/** Page vide propre pour les sections dont la logique arrive plus tard.
 *  Passe par renderWithStates : chargement → vide, avec erreur + « Réessayer » si le chargement échoue. */
export function sectionPage() {
  return (body, ctx) => renderWithStates(body, { load: async () => [], isEmpty: (rows) => rows.length === 0, render: () => document.createDocumentFragment(), ctx });
}
