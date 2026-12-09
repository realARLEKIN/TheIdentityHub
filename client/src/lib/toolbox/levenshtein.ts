/**
 * Distance de Levenshtein classique (programmation dynamique, deux lignes de tampon).
 * Opère sur des tableaux de code points (`Array.from`), pas des indices UTF-16 bruts, pour que
 * les caractères Unicode multi-unités (émoji, certains accents) comptent pour un seul caractère.
 */
export function levenshteinDistance(a: string, b: string): number {
  const s = Array.from(a);
  const t = Array.from(b);
  if (s.length === 0) return t.length;
  if (t.length === 0) return s.length;

  let previous = Array.from({ length: t.length + 1 }, (_, i) => i);
  let current = new Array<number>(t.length + 1);

  for (let i = 1; i <= s.length; i++) {
    current[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      current[j] = Math.min(
        previous[j] + 1, // suppression
        current[j - 1] + 1, // insertion
        previous[j - 1] + cost // substitution
      );
    }
    [previous, current] = [current, previous];
  }
  return previous[t.length];
}

/** Score de similarité normalisé dans [0, 1] : 1 = identiques, 0 = totalement différents. */
export function similarityScore(a: string, b: string): number {
  if (a === b) return 1;
  const maxLen = Math.max(Array.from(a).length, Array.from(b).length);
  if (maxLen === 0) return 1;
  return 1 - levenshteinDistance(a, b) / maxLen;
}

/** Normalisation appliquée UNIQUEMENT au calcul du score — la valeur affichée/substituée reste
 *  toujours la forme originale de chaque variante (docs/archive/PLAN-toolbox.md Lot E.1). */
export function normalizeForComparison(value: string, options: { ignoreCase: boolean; ignorePunctuation: boolean }): string {
  let result = value.trim();
  if (options.ignorePunctuation) result = result.replace(/[\s\p{P}]+/gu, " ").trim();
  if (options.ignoreCase) result = result.toLowerCase();
  return result;
}
