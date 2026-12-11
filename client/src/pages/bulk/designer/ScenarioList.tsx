import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pencil, Play, Plus, Search, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useReorderBulkScenarios } from "@/hooks/useBulkOperations";
import { applyDropToGroups, SortableProvider, SortableRow, type SortableDropTarget } from "@/components/Sortable";
import type { BulkScenario } from "@/lib/types";

const GROUPE = "bulk-scenarios";

function normalize(s: string): string {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

/**
 * Bibliothèque des scénarios, en pleine largeur : c'est l'accueil du menu. Chaque scénario
 * s'ouvre dans le concepteur ou part directement à l'exécution.
 */
export function ScenarioList({
  scenarios,
  onSelect,
  onRun,
  onNew,
}: {
  scenarios: BulkScenario[];
  onSelect: (id: string) => void;
  onRun: (id: string) => void;
  onNew: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const reorder = useReorderBulkScenarios();
  // Réordonner une liste filtrée déplacerait un élément par rapport à des voisins invisibles.
  const dndEnabled = !query.trim();

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return scenarios;
    return scenarios.filter((s) => normalize(s.name).includes(q));
  }, [scenarios, query]);

  function handleDrop(dragId: string, target: SortableDropTarget) {
    const next = applyDropToGroups([{ groupId: GROUPE, ids: scenarios.map((s) => s.id) }], dragId, target);
    reorder.mutate(next.map((n) => n.id));
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative max-w-sm min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("bulk.designer.searchPlaceholder")}
            className="h-8 pl-8"
          />
        </div>
        <p className="flex-1 text-xs text-muted-foreground">{t("bulk.designer.libraryHint")}</p>
        <Button type="button" size="sm" onClick={onNew}>
          <Plus /> {t("bulk.designer.new")}
        </Button>
      </div>

      <SortableProvider onDrop={handleDrop}>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
          {scenarios.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("bulk.designer.empty")}</p>
          )}
          {scenarios.length > 0 && filtered.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("apiCatalog.noSearchResult")}</p>
          )}
          {filtered.map((scenario) => {
            const row = (
              <div className="flex items-center gap-3 rounded-lg border bg-card px-3 py-2.5 hover:bg-muted/40">
                <Workflow className="size-4 shrink-0 text-muted-foreground" />
                <button type="button" onClick={() => onSelect(scenario.id)} className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-sm font-medium">{scenario.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {scenario.description || t("bulk.designer.noDescription")}
                  </span>
                </button>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {t("bulk.designer.stepsCount", { count: scenario.steps.length })}
                </span>
                <Button type="button" variant="outline" size="sm" onClick={() => onSelect(scenario.id)}>
                  <Pencil /> {t("common.edit")}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => onRun(scenario.id)}>
                  <Play /> {t("bulk.designer.runIt")}
                </Button>
              </div>
            );
            return dndEnabled ? (
              <SortableRow key={scenario.id} id={scenario.id} groupId={GROUPE}>
                {row}
              </SortableRow>
            ) : (
              <div key={scenario.id}>{row}</div>
            );
          })}
        </div>
      </SortableProvider>
    </div>
  );
}
