/**
 * Transforms ISC de texte recalculés hors du tenant : iso3166 et normalizeNames,
 * d'après la documentation SailPoint des transforms.
 */
import { COUNTRIES } from "./countries";

const byKey = new Map<string, readonly string[]>();
for (const c of COUNTRIES) {
  // Premier pays gagnant : « Congo » reste CG (nom court ISO), la RDC a ses propres noms.
  for (const k of [c[0], c[1], ...c.slice(3)]) if (!byKey.has(k.toLowerCase())) byKey.set(k.toLowerCase(), c);
  byKey.set(String(Number(c[2])), c);
}

/**
 * iso3166 : code alpha2, alpha3 ou numérique, nom anglais ou natif → code au format demandé
 * (alpha2 par défaut). Null pour un pays inconnu, comme ISC.
 */
export function iso3166(text: string, format = "alpha2"): string | null {
  const s = text.trim();
  const c = /^\d{1,3}$/.test(s) ? byKey.get(String(Number(s))) : byKey.get(s.toLowerCase());
  if (!c) return null;
  return format === "alpha3" ? c[1] : format === "numeric" ? c[2] : c[0];
}

const PARTICLES = new Set(["von", "del", "of", "de", "la", "y"]);
const ROMAN = /^(?=[ivx]{2,}$)x{0,3}(ix|iv|v?i{0,3})$/;

/**
 * normalizeNames : capitale en tête de chaque morceau (séparé par espace, tiret ou apostrophe),
 * particules en minuscules (sauf en tête), chiffres romains en majuscules, « Mc » suivi d'une
 * capitale. Null quand un nom commence par « Mac » : la règle d'ISC (MacDonald ou Macdonald,
 * Mack) n'est pas documentée assez précisément pour comparer.
 */
export function normalizeNames(text: string): string | null {
  let first = true;
  let uncertain = false;
  const out = text.replace(/[^\s'-]+/g, (word) => {
    const w = word.toLowerCase();
    const head = first;
    first = false;
    if (!head && PARTICLES.has(w)) return w;
    if (ROMAN.test(w)) return w.toUpperCase();
    if (/^mac[a-z]/.test(w)) uncertain = true;
    if (/^mc[a-z]/.test(w)) return "Mc" + w.charAt(2).toUpperCase() + w.slice(3);
    return w.charAt(0).toUpperCase() + w.slice(1);
  });
  return uncertain ? null : out;
}
