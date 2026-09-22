import {
  Activity,
  Blocks,
  BookText,
  Building2,
  House,
  KeyRound,
  Layers,
  LayoutDashboard,
  LayoutTemplate,
  LifeBuoy,
  PackageOpen,
  Plug,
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

/**
 * Entrée PARENTE : un libellé qui n'est pas une page, et ses entrées filles.
 *
 * Utilisée pour regrouper ce qui décrit une même chose sous des angles différents — la
 * définition des API d'une plateforme est éparpillée entre quatre écrans qui n'ont de sens
 * qu'ensemble. Le parent ne porte donc pas de `href` : il n'y a rien à afficher « au-dessus »
 * de ses enfants.
 */
export type NavGroup = { labelKey: string; icon: LucideIcon; tour?: string; children: NavEntry[] };

export type NavItem = NavEntry | NavGroup;

export function estGroupe(item: NavItem): item is NavGroup {
  return "children" in item;
}

/** Toutes les entrées atteignables, parents aplatis — pour chercher par `href`. */
export function aplatir(items: NavItem[]): NavEntry[] {
  return items.flatMap((item) => (estGroupe(item) ? item.children : [item]));
}

export const MAIN_NAV: NavEntry[] = [
  { href: "/", labelKey: "nav.home", icon: House, tour: "nav-home" },
  { href: "/clients", labelKey: "nav.clients", icon: Building2, tour: "nav-clients" },
  { href: "/supervision", labelKey: "nav.supervision", icon: Activity, tour: "nav-supervision" },
  { href: "/procedures", labelKey: "nav.procedures", icon: BookText, tour: "nav-procedures" },
  { href: "/bulk-operations", labelKey: "nav.bulkOperations", icon: Layers, tour: "nav-bulk" },
  { href: "/toolbox", labelKey: "nav.toolbox", icon: Wrench, tour: "nav-toolbox" },
];

export const ADMIN_NAV: NavItem[] = [
  { href: "/admin/settings", labelKey: "nav.settings", icon: SlidersHorizontal },
  {
    // Les quatre écrans qui décrivent une plateforme et ses appels : une solution porte ses URL
    // et sa méthode d'authentification, le catalogue ses requêtes, les capabilities leur contrat
    // de sortie. On ne travaille jamais sur l'un sans les autres.
    labelKey: "nav.apis",
    icon: Plug,
    tour: "nav-apis",
    children: [
      { href: "/admin/solutions", labelKey: "nav.solutions", icon: Puzzle },
      { href: "/admin/auth-methods", labelKey: "nav.authMethods", icon: KeyRound },
      { href: "/admin/api-catalog", labelKey: "nav.apiCatalog", icon: Send, tour: "nav-api-catalog" },
      { href: "/admin/api-capabilities", labelKey: "nav.apiCapabilities", icon: Blocks },
    ],
  },
  { href: "/admin/dashboards", labelKey: "nav.dashboards", icon: LayoutDashboard, tour: "nav-dashboards" },
  { href: "/admin/flow-matrix-templates", labelKey: "nav.flowMatrixTemplates", icon: LayoutTemplate },
  { href: "/admin/import-export", labelKey: "nav.importExport", icon: PackageOpen, tour: "nav-import-export" },
];

/** Guide d'aide : en bas de la barre latérale, au-dessus du thème. */
export const GUIDE_NAV: NavEntry = { href: "/guide", labelKey: "nav.guide", icon: LifeBuoy, tour: "nav-guide" };
