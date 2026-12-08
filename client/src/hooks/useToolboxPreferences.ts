import { useCallback, useEffect, useState } from "react";
import {
  getToolboxPreferences,
  recordToolboxUsage,
  setToolboxSortMode,
  toggleFavoriteTool,
  type ToolboxPreferences,
  type ToolboxSortMode,
} from "@/lib/toolbox/preferences";

/**
 * Pont React vers `lib/toolbox/preferences.ts` (favoris + compteur d'usage, `localStorage`).
 * Ré-écoute l'évènement `storage` : si un jour deux onglets Toolbox sont ouverts côte à côte, l'un
 * bascule un favori et l'autre se met à jour sans rechargement — gratuit à ajouter, jamais gênant.
 */
export function useToolboxPreferences() {
  const [prefs, setPrefs] = useState<ToolboxPreferences>(() => getToolboxPreferences());

  useEffect(() => {
    function onStorage() {
      setPrefs(getToolboxPreferences());
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const toggleFavorite = useCallback((href: string) => {
    toggleFavoriteTool(href);
    setPrefs(getToolboxPreferences());
  }, []);

  const setSortMode = useCallback((mode: ToolboxSortMode) => {
    setToolboxSortMode(mode);
    setPrefs(getToolboxPreferences());
  }, []);

  return { favorites: prefs.favorites, usage: prefs.usage, sortMode: prefs.sortMode, toggleFavorite, setSortMode };
}

/** Enregistre un accès à l'outil `href` une fois par montage — voir `ToolboxUsageTracker`. */
export function useRecordToolboxUsage(href: string) {
  useEffect(() => {
    recordToolboxUsage(href);
  }, [href]);
}
