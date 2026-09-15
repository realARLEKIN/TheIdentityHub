/**
 * Agrégation « Santé des sources » à partir de la sortie EXTRAITE d'une capability
 * `sources.list` (contrat : `[{ id, name, status?, type? }]`).
 *
 * Fonctions PURES et testables : aucune dépendance à Prisma ni au réseau.
 */

/**
 * Un statut de source est considéré « en erreur » s'il contient l'un de ces marqueurs
 * (insensible à la casse). Les statuts des connecteurs sont propres à chaque éditeur ;
 * cette heuristique reste volontairement conservatrice — une source SANS statut n'est
 * jamais comptée en erreur, seulement une source dont le statut exprime un échec.
 */
const ERROR_MARKERS = [
  "error",
  "fail",
  "disconnect",
  "unreachable",
  "down",
  "unhealthy",
  "critical",
  "ko",
];

export function isSourceErrored(status: unknown): boolean {
  if (typeof status !== "string") return false;
  const normalized = status.trim().toLowerCase();
  if (!normalized) return false;
  return ERROR_MARKERS.some((marker) => normalized.includes(marker));
}

/**
 * Compte les sources totales et « en erreur » à partir d'une sortie extraite.
 * Tolère une sortie non-tableau (retourne 0/0) : la robustesse prime, pas d'exception.
 */
export function countSourcesHealth(extracted: unknown): { total: number; errored: number } {
  if (!Array.isArray(extracted)) return { total: 0, errored: 0 };
  let errored = 0;
  for (const item of extracted) {
    const status = item && typeof item === "object" ? (item as Record<string, unknown>).status : undefined;
    if (isSourceErrored(status)) errored += 1;
  }
  return { total: extracted.length, errored };
}
