import { useCallback, useState } from "react";
import { ALL_NAV, EXPLORE_NAV, GUIDE_NAV, MAIN_NAV, type NavEntry } from "@/lib/navigation";
import { TOOLBOX_TOOLS } from "@/lib/toolbox/tools";

const CLE = "home.shortcuts.v1";
const DEFAUT = ["/supervision", "/clients", "/toolbox", "/guide"];

export type ShortcutGroup = { key: "main" | "explore" | "configuration" | "toolbox" | "other"; entries: NavEntry[] };

/**
 * Cibles proposées comme raccourcis : la navigation (hors accueil, où l'on se trouve déjà),
 * les outils de la Toolbox et le guide. Un raccourci est identifié par son `href`, stable
 * d'une version à l'autre.
 */
export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  { key: "main", entries: MAIN_NAV.filter((e) => e.href !== "/") },
  // Mêmes sections que la barre latérale : on y retrouve un menu là où on l'a vu.
  { key: "explore", entries: EXPLORE_NAV },
  // Onglets compris : un raccourci vers « Méthodes d'authentification » reste possible.
  {
    key: "configuration",
    entries: ALL_NAV.filter((e) => !MAIN_NAV.includes(e) && !EXPLORE_NAV.includes(e) && e !== GUIDE_NAV),
  },
  {
    key: "toolbox",
    entries: TOOLBOX_TOOLS.map((tool) => ({ href: tool.href, labelKey: tool.titleKey, icon: tool.icon })),
  },
  { key: "other", entries: [GUIDE_NAV] },
];

const PAR_HREF = new Map(SHORTCUT_GROUPS.flatMap((g) => g.entries).map((e) => [e.href, e]));

function lire(): string[] {
  try {
    const brut = localStorage.getItem(CLE);
    if (!brut) return DEFAUT;
    const valeur = JSON.parse(brut);
    return Array.isArray(valeur) ? valeur.filter((h): h is string => typeof h === "string") : DEFAUT;
  } catch {
    // Stockage indisponible ou valeur corrompue : on retombe sur les raccourcis par défaut.
    return DEFAUT;
  }
}

/**
 * Raccourcis de l'accueil, persistés en `localStorage` : une préférence d'interface, comme la
 * langue ou les favoris de la Toolbox. Un raccourci vers une cible disparue est ignoré.
 */
export function useHomeShortcuts() {
  const [hrefs, setHrefs] = useState<string[]>(lire);

  const basculer = useCallback((href: string) => {
    setHrefs((prec) => {
      const suivant = prec.includes(href) ? prec.filter((h) => h !== href) : [...prec, href];
      try {
        localStorage.setItem(CLE, JSON.stringify(suivant));
      } catch {
        // Préférence non persistée : elle vaut au moins pour la session.
      }
      return suivant;
    });
  }, []);

  const raccourcis = hrefs.map((h) => PAR_HREF.get(h)).filter((e): e is NavEntry => !!e);
  return { raccourcis, hrefs, basculer };
}
