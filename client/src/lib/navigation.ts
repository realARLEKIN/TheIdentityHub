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
  PackageOpen,
  Puzzle,
  Send,
  SlidersHorizontal,
  Wrench,
  type LucideIcon,
} from "lucide-react";

/**
 * Entrées de navigation — décrites UNE fois, lues par la barre latérale, les raccourcis de
 * l'accueil et la visite guidée.
 *
 * `tour` est la valeur posée en `data-tour` sur l'élément : c'est ce que désignent les
 * métadonnées `tour=` du guide Markdown. Renommer une valeur ici impose de la renommer dans
 * le guide, sinon l'étape correspondante se centrerait faute de trouver sa cible.
 */
export type NavEntry = { href: string; labelKey: string; icon: LucideIcon; tour?: string };

/** Travail courant, toujours visible et sans titre de section : le cœur de l'application. */
export const MAIN_NAV: NavEntry[] = [
  { href: "/", labelKey: "nav.home", icon: House, tour: "nav-home" },
  { href: "/clients", labelKey: "nav.clients", icon: Building2, tour: "nav-clients" },
  { href: "/supervision", labelKey: "nav.supervision", icon: Activity, tour: "nav-supervision" },
  { href: "/bulk-operations", labelKey: "nav.bulkOperations", icon: Layers, tour: "nav-bulk" },
  { href: "/comparator", labelKey: "nav.comparator", icon: GitCompareArrows, tour: "nav-comparator" },
  { href: "/procedures", labelKey: "nav.procedures", icon: BookText, tour: "nav-procedures" },
];

/** « Explorer » : lectures d'ensemble d'une plateforme et outils autonomes. */
export const EXPLORE_NAV: NavEntry[] = [
  { href: "/visualizers/isc-identity", labelKey: "nav.iscIdentity", icon: Network, tour: "nav-isc-identity" },
  { href: "/visualizers/schedules", labelKey: "nav.schedules", icon: CalendarClock },
  { href: "/toolbox", labelKey: "nav.toolbox", icon: Wrench, tour: "nav-toolbox" },
];

/**
 * « Configuration » : ce qu'on met en place une fois (plateformes, appels, tableaux de bord,
 * modèles) et qu'on retouche rarement. Section repliable, repliée par défaut, pour que le
 * travail courant ne se noie pas dans les écrans de paramétrage.
 */
export const CONFIG_NAV: NavEntry[] = [
  { href: "/admin/solutions", labelKey: "nav.solutions", icon: Puzzle },
  { href: "/admin/auth-methods", labelKey: "nav.authMethods", icon: KeyRound },
  { href: "/admin/api-catalog", labelKey: "nav.apiCatalog", icon: Send, tour: "nav-api-catalog" },
  { href: "/admin/api-capabilities", labelKey: "nav.apiCapabilities", icon: Blocks },
  { href: "/admin/dashboards", labelKey: "nav.dashboards", icon: LayoutDashboard, tour: "nav-dashboards" },
  { href: "/admin/flow-matrix-templates", labelKey: "nav.flowMatrixTemplates", icon: LayoutTemplate },
  { href: "/admin/assistant", labelKey: "nav.assistant", icon: Bot },
  { href: "/admin/import-export", labelKey: "nav.importExport", icon: PackageOpen, tour: "nav-import-export" },
];

/** Pied de la barre latérale : réglages de l'application et guide, toujours à portée. */
export const SETTINGS_NAV: NavEntry = { href: "/admin/settings", labelKey: "nav.settings", icon: SlidersHorizontal };
export const GUIDE_NAV: NavEntry = { href: "/guide", labelKey: "nav.guide", icon: LifeBuoy, tour: "nav-guide" };

export const ALL_NAV: NavEntry[] = [...MAIN_NAV, ...EXPLORE_NAV, ...CONFIG_NAV, SETTINGS_NAV, GUIDE_NAV];
