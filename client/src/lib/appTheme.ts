import { useSyncExternalStore } from "react";

/**
 * Style d'ambiance (menu Affichage) : une préférence PERSONNELLE, gardée sur ce poste, distincte
 * de la couleur principale du Branding (qui reste celle de l'organisation). Le style est posé sur
 * `<html data-app-theme>` ; ses surfaces et effets vivent dans index.css.
 */
export const APP_THEMES = ["midnight", "aurora", "terminal", "synthwave"] as const;
export type AppTheme = (typeof APP_THEMES)[number];

/** Couleur principale imposée (null : celle du Branding) et mode sombre conseillé à la sélection. */
export const THEME_PRESETS: Record<AppTheme, { primary: string | null; dark?: boolean }> = {
  midnight: { primary: null },
  aurora: { primary: "#14b8a6" },
  terminal: { primary: "#22c55e", dark: true },
  synthwave: { primary: "#d946ef", dark: true },
};

const KEY = "ih.appTheme";
const listeners = new Set<() => void>();

export function readAppTheme(): AppTheme {
  try {
    const v = localStorage.getItem(KEY);
    return (APP_THEMES as readonly string[]).includes(v ?? "") ? (v as AppTheme) : "midnight";
  } catch {
    return "midnight";
  }
}

export function setAppTheme(theme: AppTheme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* stockage indisponible : le choix vaut pour la session */
  }
  document.documentElement.dataset.appTheme = theme;
  listeners.forEach((fn) => fn());
}

export function useAppTheme(): AppTheme {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    readAppTheme
  );
}
