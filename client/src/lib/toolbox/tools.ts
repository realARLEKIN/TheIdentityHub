import { Braces, FileSpreadsheet, GitCompareArrows, Palette, Search, Sparkles, type LucideIcon } from "lucide-react";

export type ToolboxToolEntry = { href: string; icon: LucideIcon; titleKey: string; descKey: string };

/** Catalogue statique des outils Toolbox — partagé entre l'écran d'accueil (`ToolboxIndexPage`)
 *  et la recherche globale (`GlobalSearch`), pour ne le décrire qu'à un seul endroit. */
export const TOOLBOX_TOOLS: ToolboxToolEntry[] = [
  { href: "/toolbox/format", icon: Braces, titleKey: "toolbox.format.title", descKey: "toolbox.format.description" },
  { href: "/toolbox/csv", icon: FileSpreadsheet, titleKey: "toolbox.csv.title", descKey: "toolbox.csv.description" },
  { href: "/toolbox/json-path", icon: Search, titleKey: "toolbox.jsonPath.title", descKey: "toolbox.jsonPath.description" },
  { href: "/toolbox/data-quality", icon: Sparkles, titleKey: "toolbox.dataQuality.title", descKey: "toolbox.dataQuality.description" },
  { href: "/toolbox/compare", icon: GitCompareArrows, titleKey: "toolbox.compare.title", descKey: "toolbox.compare.description" },
  { href: "/toolbox/branding", icon: Palette, titleKey: "toolbox.branding.title", descKey: "toolbox.branding.description" },
];
