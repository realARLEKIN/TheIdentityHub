/**
 * Préférences Toolbox — favoris et compteur d'utilisation par outil, identifiés par leur `href`
 * (ex. `/toolbox/format`). Stockage **client uniquement** (`localStorage`), comme la préférence de
 * langue déjà persistée ailleurs dans l'app : il ne s'agit ici que de méta-données de navigation
 * (quel outil, combien de fois), jamais du contenu traité par l'outil — l'invariant « Toolbox ne
 * persiste rien » ne porte que sur les données collées/importées par l'utilisateur, pas sur ces
 * préférences d'interface.
 *
 * Prévu pour être réutilisé tel quel par la future page d'accueil (section « recommandés ») —
 * cf. PLAN, sans dépendre de React : fonctions pures + un hook séparé (`useToolboxPreferences.ts`).
 */

const STORAGE_KEY = "toolbox.preferences.v1";

export type ToolboxSortMode = "mostUsed" | "alphabetical";
const DEFAULT_SORT_MODE: ToolboxSortMode = "mostUsed";

export type ToolboxPreferences = {
  favorites: string[];
  /** Nombre d'accès enregistrés, par `href` d'outil. */
  usage: Record<string, number>;
  /** Ordre d'affichage choisi sur `/toolbox` — persisté comme le reste (cf. en-tête du fichier). */
  sortMode: ToolboxSortMode;
};

const EMPTY: ToolboxPreferences = { favorites: [], usage: {}, sortMode: DEFAULT_SORT_MODE };

function load(): ToolboxPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...EMPTY };
    const parsed = JSON.parse(raw) as Partial<ToolboxPreferences>;
    return {
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites.filter((h) => typeof h === "string") : [],
      usage: parsed.usage && typeof parsed.usage === "object" ? parsed.usage : {},
      sortMode: parsed.sortMode === "alphabetical" ? "alphabetical" : DEFAULT_SORT_MODE,
    };
  } catch {
    // localStorage indisponible (navigation privée restrictive) ou JSON corrompu : on dégrade en
    // silence vers l'état vide plutôt que de faire planter l'écran Toolbox pour une préférence.
    return { ...EMPTY };
  }
}

function save(prefs: ToolboxPreferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Idem : une préférence non sauvegardée n'est jamais bloquante.
  }
}

export function getToolboxPreferences(): ToolboxPreferences {
  return load();
}

export function isFavoriteTool(href: string): boolean {
  return load().favorites.includes(href);
}

/** Bascule le statut favori et renvoie le nouvel état (pratique pour l'aria-label du bouton). */
export function toggleFavoriteTool(href: string): boolean {
  const prefs = load();
  const idx = prefs.favorites.indexOf(href);
  if (idx >= 0) prefs.favorites.splice(idx, 1);
  else prefs.favorites.push(href);
  save(prefs);
  return idx < 0;
}

export function getToolUsageCount(href: string): number {
  return load().usage[href] ?? 0;
}

/** Incrémente le compteur d'un outil — appelé une fois par accès (cf. `useRecordToolboxUsage`). */
export function recordToolboxUsage(href: string): void {
  const prefs = load();
  prefs.usage[href] = (prefs.usage[href] ?? 0) + 1;
  save(prefs);
}

export function setToolboxSortMode(mode: ToolboxSortMode): void {
  const prefs = load();
  prefs.sortMode = mode;
  save(prefs);
}
