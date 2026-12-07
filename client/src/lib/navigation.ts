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

export const MAIN_NAV: NavEntry[] = [
  { href: "/", labelKey: "nav.home", icon: House, tour: "nav-home" },
  { href: "/clients", labelKey: "nav.clients", icon: Building2, tour: "nav-clients" },
  { href: "/supervision", labelKey: "nav.supervision", icon: Activity, tour: "nav-supervision" },
  { href: "/procedures", labelKey: "nav.procedures", icon: BookText, tour: "nav-procedures" },
  { href: "/bulk-operations", labelKey: "nav.bulkOperations", icon: Layers, tour: "nav-bulk" },
  { href: "/comparator", labelKey: "nav.comparator", icon: GitCompareArrows, tour: "nav-comparator" },
  { href: "/toolbox", labelKey: "nav.toolbox", icon: Wrench, tour: "nav-toolbox" },
];

/**
 * Section « APIs » : les quatre écrans qui décrivent une plateforme et ses appels — une
 * solution porte ses URL et sa méthode d'authentification, le catalogue ses requêtes, les
 * capabilities leur contrat de sortie. On ne travaille jamais sur l'un sans les autres, d'où
 * leur propre section, au même titre qu'Administration.
 */
export const API_NAV: NavEntry[] = [
  { href: "/admin/solutions", labelKey: "nav.solutions", icon: Puzzle },
  { href: "/admin/auth-methods", labelKey: "nav.authMethods", icon: KeyRound },
  { href: "/admin/api-catalog", labelKey: "nav.apiCatalog", icon: Send, tour: "nav-api-catalog" },
  { href: "/admin/api-capabilities", labelKey: "nav.apiCapabilities", icon: Blocks },
];

export const ADMIN_NAV: NavEntry[] = [
  { href: "/admin/settings", labelKey: "nav.settings", icon: SlidersHorizontal },
  { href: "/admin/assistant", labelKey: "nav.assistant", icon: Bot },
  { href: "/admin/dashboards", labelKey: "nav.dashboards", icon: LayoutDashboard, tour: "nav-dashboards" },
  { href: "/admin/flow-matrix-templates", labelKey: "nav.flowMatrixTemplates", icon: LayoutTemplate },
  { href: "/admin/import-export", labelKey: "nav.importExport", icon: PackageOpen, tour: "nav-import-export" },
];

/**
 * Section « Visualiseurs » : des lectures d'ensemble d'une plateforme (le modèle d'identité
 * SailPoint ISC d'abord), construites à partir des capabilities du catalogue.
 */
export const VISUALIZERS_NAV: NavEntry[] = [
  { href: "/visualizers/isc-identity", labelKey: "nav.iscIdentity", icon: Network, tour: "nav-isc-identity" },
  { href: "/visualizers/schedules", labelKey: "nav.schedules", icon: CalendarClock },
];

/** Guide d'aide : en bas de la barre latérale, au-dessus du thème. */
export const GUIDE_NAV: NavEntry = { href: "/guide", labelKey: "nav.guide", icon: LifeBuoy, tour: "nav-guide" };
