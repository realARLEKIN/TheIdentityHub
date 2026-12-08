import { Button } from "@/components/ui/button";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Star } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useToolboxPreferences } from "@/hooks/useToolboxPreferences";
import { PageHeader } from "@/components/PageHeader";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { TOOLBOX_TOOLS, type ToolboxToolEntry } from "@/lib/toolbox/tools";
import type { ToolboxSortMode } from "@/lib/toolbox/preferences";
import { cn } from "@/lib/utils";

function ToolCard({
  tool,
  isFavorite,
  onToggleFavorite,
}: {
  tool: ToolboxToolEntry;
  isFavorite: boolean;
  onToggleFavorite: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="relative">
      <Link to={tool.href} className="block h-full">
        {/* Hauteur uniforme SANS jamais tronquer la description (retour explicite : l'ellipsis
            cachait du texte utile). Le titre ne fait jamais plus d'une ligne en pratique (mesuré),
            donc aucune contrainte dessus. La description n'est jamais plafonnée (pas de
            `line-clamp`) : `min-h-[3.75rem]` ne fait que réserver la hauteur de la description la
            plus longue actuelle (3 lignes, mesuré en navigateur) — un texte plus court est
            complété par de l'espace vide jusque-là, un texte plus long qu'aujourd'hui pousserait
            simplement cette tuile un peu plus haut que ses voisines plutôt que de perdre du texte.
            `size="sm"` (densité compacte du composant `Card`) resserre l'espace entre le titre et
            la description, jugé trop généreux avec la densité par défaut. */}
        <Card size="sm" className="flex h-full flex-col transition-shadow hover:shadow-md">
          <CardHeader className="flex-row items-center gap-3 space-y-0 pr-10">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <tool.icon className="size-5" />
            </div>
            <p className="font-medium leading-tight">{t(tool.titleKey)}</p>
          </CardHeader>
          <CardContent className="flex-1">
            <p className="min-h-[3.75rem] text-sm text-muted-foreground">{t(tool.descKey)}</p>
          </CardContent>
        </Card>
      </Link>
      {/* Bouton favori en dehors du `Link` (superposé en absolu) plutôt qu'imbriqué dedans : un
          `<button>` à l'intérieur d'un `<a>` est du contenu interactif imbriqué, invalide en HTML. */}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={onToggleFavorite}
        aria-pressed={isFavorite}
        aria-label={t(isFavorite ? "toolbox.index.unfavorite" : "toolbox.index.favorite", { tool: t(tool.titleKey) })}
        className="absolute top-2 right-2 text-muted-foreground"
      >
        <Star className={cn("size-4", isFavorite && "fill-amber-400 text-amber-500")} />
      </Button>
    </div>
  );
}

export function ToolboxIndexPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.explore") }, { label: t("nav.toolbox") }]);
  const { favorites, usage, sortMode, toggleFavorite, setSortMode } = useToolboxPreferences();

  // Le compteur d'usage n'est jamais affiché tel quel (demande explicite) : il ne sert qu'à trier.
  // `Array.prototype.sort` est stable (ES2019+), donc deux outils à égalité (même compteur, ou tri
  // alphabétique sur un même libellé) gardent l'ordre du catalogue entre eux plutôt qu'un ordre
  // arbitraire.
  const compareTools = useMemo(() => {
    const byUsageDesc = (a: ToolboxToolEntry, b: ToolboxToolEntry) => (usage[b.href] ?? 0) - (usage[a.href] ?? 0);
    const byAlpha = (a: ToolboxToolEntry, b: ToolboxToolEntry) => t(a.titleKey).localeCompare(t(b.titleKey));
    return sortMode === "alphabetical" ? byAlpha : byUsageDesc;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortMode, usage, t]);

  const favoriteTools = TOOLBOX_TOOLS.filter((tool) => favorites.includes(tool.href)).sort(compareTools);
  const otherTools = TOOLBOX_TOOLS.filter((tool) => !favorites.includes(tool.href)).sort(compareTools);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("toolbox.index.title")}
        description={t("toolbox.index.description")}
        actions={
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">{t("toolbox.index.sortLabel")}</span>
            <SearchableSelect aria-label={t("toolbox.index.sortLabel")}
              className="w-44"
              value={sortMode}
              onValueChange={(v) => setSortMode(v as ToolboxSortMode)}
              options={[
                { value: "mostUsed", label: t("toolbox.index.sortMostUsed") },
                { value: "alphabetical", label: t("toolbox.index.sortAlphabetical") },
              ]}
            />
          </div>
        }
      />

      {favoriteTools.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-medium text-muted-foreground">{t("toolbox.index.favoritesTitle")}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {favoriteTools.map((tool) => (
              <ToolCard key={tool.href} tool={tool} isFavorite onToggleFavorite={() => toggleFavorite(tool.href)} />
            ))}
          </div>
        </div>
      )}

      <div className="space-y-3">
        {favoriteTools.length > 0 && (
          <h2 className="text-sm font-medium text-muted-foreground">{t("toolbox.index.allToolsTitle")}</h2>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {otherTools.map((tool) => (
            <ToolCard key={tool.href} tool={tool} isFavorite={false} onToggleFavorite={() => toggleFavorite(tool.href)} />
          ))}
        </div>
      </div>
    </div>
  );
}
