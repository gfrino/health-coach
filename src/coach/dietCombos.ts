import type { Diet } from '@/config/settingsSchema';

/**
 * Quali diete non si possono seguire insieme. Si contraddicono quando una mette alla base ciò che
 * l'altra esclude (vegana e carnivora), quando danno limiti diversi per gli stessi carboidrati
 * (chetogenica e low-carb) o quando una è già una variante dell'altra (vegetariana e vegana).
 * Tutto il resto si combina: digiuno intermittente, low-FODMAP e senza lectine stanno con tutte.
 */
const CONFLICTS: readonly (readonly [Diet, Diet])[] = [
  // Stessa famiglia, limiti di carboidrati diversi: se ne sceglie una.
  ['keto', 'healthyKeto'],
  ['keto', 'lowCarb'],
  ['healthyKeto', 'lowCarb'],
  // Cereali, legumi e frutta alla base contro la loro esclusione.
  ['mediterranean', 'keto'],
  ['mediterranean', 'healthyKeto'],
  ['mediterranean', 'paleo'],
  // La carnivora esclude ogni alimento vegetale.
  ['carnivore', 'mediterranean'],
  ['carnivore', 'healthyKeto'],
  ['carnivore', 'lowCarb'],
  ['carnivore', 'vegetarian'],
  ['carnivore', 'vegan'],
  // La vegana è già vegetariana, più stretta.
  ['vegetarian', 'vegan'],
  // La paleo toglie legumi e latticini: senza carne e pesce restano troppo poche proteine.
  ['paleo', 'vegetarian'],
  ['paleo', 'vegan'],
];

export function dietsConflict(a: Diet, b: Diet): boolean {
  return CONFLICTS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

/**
 * Tocco su una dieta: la toglie se c'era, altrimenti la aggiunge al posto di quelle che la
 * contraddicono (`replaced`, da dire all'utente). "none" azzera la scelta.
 */
export function toggleDiet(
  current: readonly Diet[],
  tapped: Diet | 'none',
): { diets: Diet[]; replaced: Diet[] } {
  if (tapped === 'none') return { diets: [], replaced: [] };
  if (current.includes(tapped)) return { diets: current.filter((d) => d !== tapped), replaced: [] };
  const replaced = current.filter((d) => dietsConflict(d, tapped));
  return { diets: [...current.filter((d) => !replaced.includes(d)), tapped], replaced };
}
