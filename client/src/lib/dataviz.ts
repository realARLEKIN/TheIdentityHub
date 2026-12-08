/**
 * Paramètres de visualisation des dashboards.
 *
 * La palette est celle validée par le script du guide dataviz (cf. le bloc `.viz-root`
 * dans index.css). Deux règles en découlent, appliquées par les composants :
 *  - **4 emplacements catégoriels au maximum** : au-delà, on replie sur « Autres » (gris de
 *    retrait), jamais une 5e teinte générée — indistinguable sous déficience de vision des
 *    couleurs et cassant toutes les vérifications.
 *  - **jamais la couleur seule** : chaque part / barre porte un libellé direct, une légende
 *    existe dès 2 séries, et une vue tableau est toujours accessible.
 */

/** Emplacements catégoriels, dans un ordre FIXE : la couleur suit l'entité, jamais son rang. */
export const CATEGORICAL_SLOTS = 4;

/**
 * Rôles de couleur proposés pour une correspondance de valeur. Ce sont des couleurs de
 * STATUT : elles ne s'emploient que lorsque la couleur signifie réellement un état
 * (bon / attention / sérieux / critique), jamais pour distinguer une « série 5 ».
 */
export const STATUS_ROLES = ["good", "warning", "serious", "critical", "neutral"] as const;
export type StatusRole = (typeof STATUS_ROLES)[number];

const STATUS_VARS: Record<StatusRole, string> = {
  good: "var(--viz-good)",
  warning: "var(--viz-warning)",
  serious: "var(--viz-serious)",
  critical: "var(--viz-critical)",
  neutral: "var(--viz-other)",
};

/** Alias tolérés côté configuration (saisie libre historique). */
const ALIASES: Record<string, StatusRole> = {
  success: "good",
  ok: "good",
  danger: "critical",
  error: "critical",
  warn: "warning",
};

/**
 * Couleur d'une part/barre : le rôle de statut déclaré dans la correspondance s'il existe,
 * sinon l'emplacement catégoriel correspondant à la position (au-delà de 4 → « Autres »).
 */
export function resolveColor(couleur: string | undefined, index: number): string {
  if (couleur) {
    const role = (ALIASES[couleur] ?? couleur) as StatusRole;
    if (role in STATUS_VARS) return STATUS_VARS[role];
  }
  if (index >= CATEGORICAL_SLOTS) return "var(--viz-other)";
  return `var(--viz-cat-${index + 1})`;
}

export function isStatusRole(value: string): value is StatusRole {
  return (STATUS_ROLES as readonly string[]).includes(ALIASES[value] ?? value);
}

/**
 * Rang d'une couleur de statut dans l'ordre `STATUS_ROLES` (bon → critique, neutre en dernier),
 * pour trier une colonne de sévérité comme n'importe quelle autre — même résolution d'alias
 * que `resolveColor`. `null` pour une couleur absente/inconnue (trié en fin, comme une cellule vide).
 */
export function statusRoleRank(couleur: string | undefined): number | null {
  if (!couleur) return null;
  const role = ALIASES[couleur] ?? couleur;
  const rank = (STATUS_ROLES as readonly string[]).indexOf(role);
  return rank === -1 ? null : rank;
}

/** Formatte un entier avec séparateurs, sans chasse fixe (réservée aux colonnes alignées). */
export function formatValue(value: number): string {
  return new Intl.NumberFormat().format(value);
}

export function formatPercent(value: number, total: number): string {
  if (!total) return "—";
  return `${Math.round((value / total) * 100)} %`;
}

/**
 * Replie la queue d'une série au-delà de 4 catégories dans un unique « Autres ».
 * Jamais de teinte générée : c'est la règle non négociable de la palette.
 */
export function foldSeries<T extends { key: string; label: string; value: number; couleur?: string }>(
  points: T[],
  autresLabel: string
): { key: string; label: string; value: number; couleur?: string }[] {
  if (points.length <= CATEGORICAL_SLOTS) return points;
  const head = points.slice(0, CATEGORICAL_SLOTS);
  const tail = points.slice(CATEGORICAL_SLOTS);
  return [
    ...head,
    {
      key: "__autres",
      label: autresLabel,
      value: tail.reduce((total, p) => total + p.value, 0),
      couleur: "neutral",
    },
  ];
}
