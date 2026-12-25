import {
  Activity,
  Blocks,
  BookText,
  Bot,
  Building2,
  GitCompareArrows,
  House,
  KeyRound,
  Layers,
  LayoutDashboard,
  LayoutTemplate,
  LifeBuoy,
  CalendarClock, Network,
  NotebookPen,
  PackageOpen,
  Puzzle,
  Send,
  SlidersHorizontal,
  Wrench,
  type LucideIcon,
  Store,
} from "lucide-react";

/**
 * Entrées de navigation — décrites UNE fois, lues par la barre latérale, les raccourcis de
 * l'accueil et la visite guidée.
 *
 * `tour` est la valeur posée en `data-tour` sur l'élément : c'est ce que désignent les
 * métadonnées `tour=` du guide Markdown. Renommer une valeur ici impose de la renommer dans
 * le guide, sinon l'étape correspondante se centrerait faute de trouver sa cible.
 */
/**
 * `also` : autres écrans que l'entrée couvre (ses onglets), pour qu'elle reste active et que sa
 * section reste dépliée quand on y navigue.
 */
export type NavEntry = { href: string; labelKey: string; icon: LucideIcon; tour?: string; also?: string[] };

/** Travail courant, toujours visible et sans titre de section : le cœur de l'application. */
export const MAIN_NAV: NavEntry[] = [
  { href: "/", labelKey: "nav.home", icon: House, tour: "nav-home" },
  { href: "/clients", labelKey: "nav.clients", icon: Building2, tour: "nav-clients" },
  { href: "/supervision", labelKey: "nav.supervision", icon: Activity, tour: "nav-supervision" },
  { href: "/bulk-operations", labelKey: "nav.bulkOperations", icon: Layers, tour: "nav-bulk" },
  { href: "/comparator", labelKey: "nav.comparator", icon: GitCompareArrows, tour: "nav-comparator" },
  { href: "/specifications", labelKey: "nav.specifications", icon: NotebookPen, tour: "nav-specifications" },
  { href: "/procedures", labelKey: "nav.procedures", icon: BookText, tour: "nav-procedures" },
];

/** « Explorer » : lectures d'ensemble d'une plateforme et outils autonomes. */
export const EXPLORE_NAV: NavEntry[] = [
  { href: "/visualizers/isc-identity", labelKey: "nav.iscIdentity", icon: Network, tour: "nav-isc-identity" },
  { href: "/visualizers/schedules", labelKey: "nav.schedules", icon: CalendarClock },
  { href: "/toolbox", labelKey: "nav.toolbox", icon: Wrench, tour: "nav-toolbox" },
];

/*
 * Écrans regroupés en onglets : ils n'ont de sens qu'ensemble (une méthode d'authentification
 * sert une solution, une capability est le contrat de sortie d'une requête). Chaque onglet garde
 * sa propre adresse : liens, favoris et raccourcis existants restent valides.
 */
const SOLUTIONS: NavEntry = { href: "/admin/solutions", labelKey: "nav.solutions", icon: Puzzle };
const AUTH_METHODS: NavEntry = { href: "/admin/auth-methods", labelKey: "nav.authMethods", icon: KeyRound };
const PACKS: NavEntry = { href: "/admin/packs", labelKey: "nav.packs", icon: Store };
const API_CATALOG: NavEntry = { href: "/admin/api-catalog", labelKey: "nav.apiCatalog", icon: Send, tour: "nav-api-catalog" };
const API_CAPABILITIES: NavEntry = { href: "/admin/api-capabilities", labelKey: "nav.apiCapabilities", icon: Blocks };
const GENERAL_SETTINGS: NavEntry = { href: "/admin/settings", labelKey: "nav.general", icon: SlidersHorizontal };
const ASSISTANT: NavEntry = { href: "/admin/assistant", labelKey: "nav.assistant", icon: Bot };
const IMPORT_EXPORT: NavEntry = { href: "/admin/import-export", labelKey: "nav.importExport", icon: PackageOpen };

export const SOLUTIONS_TABS: NavEntry[] = [SOLUTIONS, AUTH_METHODS, PACKS];
export const API_TABS: NavEntry[] = [API_CATALOG, API_CAPABILITIES];
export const SETTINGS_TABS: NavEntry[] = [GENERAL_SETTINGS, ASSISTANT, IMPORT_EXPORT];

/**
 * Clé de l'animation d'entrée de page (AppShell). Les onglets d'une même section partagent une
 * seule clé : changer d'onglet n'est pas changer de page, la barre d'onglets doit rester immobile
 * au lieu de rejouer le glissement avec le contenu. Toute autre adresse est sa propre clé.
 */
export function pageTransitionKey(pathname: string): string {
  const groupe = [SOLUTIONS_TABS, API_TABS, SETTINGS_TABS].find((onglets) => onglets.some((o) => o.href === pathname));
  return groupe ? groupe[0].href : pathname;
}

/**
 * « Configuration » : ce qu'on met en place une fois (plateformes, appels, tableaux de bord,
 * modèles) et qu'on retouche rarement. Section repliable, repliée par défaut, pour que le
 * travail courant ne se noie pas dans les écrans de paramétrage.
 */
export const CONFIG_NAV: NavEntry[] = [
  { ...SOLUTIONS, also: [AUTH_METHODS.href, PACKS.href] },
  { ...API_CATALOG, also: [API_CAPABILITIES.href] },
  { href: "/admin/dashboards", labelKey: "nav.dashboards", icon: LayoutDashboard, tour: "nav-dashboards" },
  { href: "/admin/flow-matrix-templates", labelKey: "nav.flowMatrixTemplates", icon: LayoutTemplate },
];

/** Pied de la barre latérale : réglages de l'application (avec l'assistant et l'import / export) et guide. */
export const SETTINGS_NAV: NavEntry = {
  href: "/admin/settings",
  labelKey: "nav.settings",
  icon: SlidersHorizontal,
  tour: "nav-settings",
  also: [ASSISTANT.href, IMPORT_EXPORT.href],
};
export const GUIDE_NAV: NavEntry = { href: "/guide", labelKey: "nav.guide", icon: LifeBuoy, tour: "nav-guide" };

/** Toutes les destinations, onglets compris (cartes et raccourcis de l'accueil). */
export const ALL_NAV: NavEntry[] = [
  ...MAIN_NAV,
  ...EXPLORE_NAV,
  ...SOLUTIONS_TABS,
  ...API_TABS,
  ...CONFIG_NAV.slice(2),
  SETTINGS_NAV,
  ASSISTANT,
  IMPORT_EXPORT,
  GUIDE_NAV,
];
