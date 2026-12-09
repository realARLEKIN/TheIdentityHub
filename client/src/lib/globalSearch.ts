/**
 * Filtrage de la palette de recherche (Ctrl K) : pur, pour être testé sans React.
 *
 * Les résultats sont GROUPÉS par type, dans un ordre fixe (le travail courant d'abord), et
 * bornés par groupe : un type très peuplé (les requêtes d'API) ne doit pas masquer les autres.
 */
export const SEARCH_GROUPS = [
  "client",
  "environnement",
  "page",
  "action",
  "solution",
  "apiRequest",
  "procedure",
  "toolboxTool",
  "authMethod",
] as const;
export type SearchGroup = (typeof SEARCH_GROUPS)[number];

export type Searchable = { group: SearchGroup; key: string; title: string; subtitle?: string };

export function filtrerRecherche<T extends Searchable>(
  entries: readonly T[],
  query: string,
  parGroupe = 5
): { group: SearchGroup; items: T[] }[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return SEARCH_GROUPS.map((group) => ({
    group,
    items: entries
      .filter((e) => e.group === group && `${e.title} ${e.subtitle ?? ""}`.toLowerCase().includes(q))
      // Le titre qui COMMENCE par la saisie passe devant celui qui la contient seulement.
      .map((e) => ({ e, rang: e.title.toLowerCase().startsWith(q) ? 0 : 1 }))
      .sort((a, b) => a.rang - b.rang || a.e.title.localeCompare(b.e.title))
      .slice(0, parGroupe)
      .map(({ e }) => e),
  })).filter((g) => g.items.length > 0);
}

/** Dernières entrées ouvertes, la plus récente d'abord, sans doublon. */
export function ajouterRecent(recents: readonly string[], key: string, max = 5): string[] {
  return [key, ...recents.filter((k) => k !== key)].slice(0, max);
}
