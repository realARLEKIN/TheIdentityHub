import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Search, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useReorderBulkScenarios } from "@/hooks/useBulkOperations";
import { applyDropToGroups, SortableProvider, SortableRow, type SortableDropTarget } from "@/components/Sortable";
import type { BulkScenario } from "@/lib/types";

const GROUPE = "bulk-scenarios";

function normalize(s: string): string {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

export function ScenarioList({
  scenarios,
  selectedId,
  onSelect,
  onNew,
}: {
  scenarios: BulkScenario[];
  selectedId: string | null;
  onSelect: (id: string) => void;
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
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-1 pb-2">
        <Button type="button" size="sm" className="w-full" onClick={onNew}>
          <Plus /> {t("bulk.designer.new")}
        </Button>
      </div>

      <div className="relative px-1 pb-2">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("bulk.designer.searchPlaceholder")}
          className="h-8 pl-8"
        />
      </div>

      <SortableProvider onDrop={handleDrop}>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-1">
          {scenarios.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("bulk.designer.empty")}</p>
          )}
          {scenarios.length > 0 && filtered.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("apiCatalog.noSearchResult")}</p>
          )}
          {filtered.map((scenario) => {
            const row = (
              <button
                type="button"
                onClick={() => onSelect(scenario.id)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted/60",
                  scenario.id === selectedId && "bg-accent text-accent-foreground hover:bg-accent"
                )}
              >
                <Workflow className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{scenario.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{scenario.steps.length}</span>
              </button>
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
