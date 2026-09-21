import {
  Activity,
  Blocks,
  BookText,
  Building2,
  FileSpreadsheet,
  House,
  KeyRound,
  LayoutDashboard,
  LayoutTemplate,
  LifeBuoy,
  PackageOpen,
  Palette,
  Puzzle,
  Send,
  SlidersHorizontal,
  Workflow,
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
  { href: "/csv-runner", labelKey: "nav.csvRunner", icon: FileSpreadsheet, tour: "nav-csv-runner" },
  { href: "/toolbox", labelKey: "nav.toolbox", icon: Wrench, tour: "nav-toolbox" },
];

export const ADMIN_NAV: NavEntry[] = [
  { href: "/admin/branding", labelKey: "nav.branding", icon: Palette },
  { href: "/admin/execution", labelKey: "nav.executionSettings", icon: SlidersHorizontal },
  { href: "/admin/solutions", labelKey: "nav.solutions", icon: Puzzle },
  { href: "/admin/auth-methods", labelKey: "nav.authMethods", icon: KeyRound },
  { href: "/admin/api-catalog", labelKey: "nav.apiCatalog", icon: Send, tour: "nav-api-catalog" },
  { href: "/admin/api-capabilities", labelKey: "nav.apiCapabilities", icon: Blocks },
  { href: "/admin/csv-flows", labelKey: "nav.csvFlows", icon: Workflow, tour: "nav-csv-flows" },
  { href: "/admin/dashboards", labelKey: "nav.dashboards", icon: LayoutDashboard, tour: "nav-dashboards" },
  { href: "/admin/flow-matrix-templates", labelKey: "nav.flowMatrixTemplates", icon: LayoutTemplate },
  { href: "/admin/import-export", labelKey: "nav.importExport", icon: PackageOpen, tour: "nav-import-export" },
];

/** Guide d'aide : en bas de la barre latérale, au-dessus du thème. */
export const GUIDE_NAV: NavEntry = { href: "/guide", labelKey: "nav.guide", icon: LifeBuoy, tour: "nav-guide" };
