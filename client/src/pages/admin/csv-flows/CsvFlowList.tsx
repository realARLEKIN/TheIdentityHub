import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { FileSpreadsheet, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useReorderCsvFlows } from "@/hooks/useCsvFlows";
import { applyDropToGroups, SortableProvider, SortableRow, type SortableDropTarget } from "@/components/Sortable";
import type { CsvFlow } from "@/lib/types";

const FLOW_GROUP = "csv-flows";

function normalize(s: string): string {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

export function CsvFlowList({
  flows,
  selectedFlowId,
  onSelectFlow,
  onNewFlow,
}: {
  flows: CsvFlow[];
  selectedFlowId: string | null;
  onSelectFlow: (id: string) => void;
  onNewFlow: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const reorder = useReorderCsvFlows();
  // Réordonner une liste filtrée déplacerait un élément par rapport à des voisins invisibles.
  const dndEnabled = !query.trim();

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return flows;
    return flows.filter((f) => normalize(f.nom).includes(q));
  }, [flows, query]);

  function handleDrop(dragId: string, target: SortableDropTarget) {
    const next = applyDropToGroups([{ groupId: FLOW_GROUP, ids: flows.map((f) => f.id) }], dragId, target);
    reorder.mutate(next.map((n) => n.id));
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-1 pb-2">
        <Button type="button" size="sm" className="w-full" onClick={onNewFlow}>
          <Plus /> {t("csvFlow.designer.new")}
        </Button>
      </div>

      <div className="relative px-1 pb-2">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("csvFlow.designer.searchPlaceholder")}
          className="h-8 pl-8"
        />
      </div>

      <SortableProvider onDrop={handleDrop}>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-1">
          {flows.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("csvFlow.designer.empty")}</p>
          )}
          {flows.length > 0 && filtered.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("apiCatalog.noSearchResult")}</p>
          )}
          {filtered.map((flow) => {
            const row = (
              <button
                type="button"
                onClick={() => onSelectFlow(flow.id)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted/60",
                  flow.id === selectedFlowId && "bg-accent text-accent-foreground hover:bg-accent"
                )}
              >
                <FileSpreadsheet className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{flow.nom}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{flow.steps.length}</span>
              </button>
            );
            return dndEnabled ? (
              <SortableRow key={flow.id} id={flow.id} groupId={FLOW_GROUP}>
                {row}
              </SortableRow>
            ) : (
              <div key={flow.id}>{row}</div>
            );
          })}
        </div>
      </SortableProvider>
    </div>
  );
}
