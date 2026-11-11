import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { BarChart3, Plus, Search } from "lucide-react";
import { useReorderDashboardWidgets } from "@/hooks/useDashboards";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { applyDropToGroups, SortableProvider, SortableRow, type SortableDropTarget } from "@/components/Sortable";
import { cn } from "@/lib/utils";
import type { DashboardWidget } from "@/lib/types";

function normalize(s: string): string {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

const GROUP = "widgets";

export function WidgetList({
  solutionId,
  widgets,
  selectedId,
  onSelect,
  onNew,
}: {
  solutionId: string;
  widgets: DashboardWidget[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const reorder = useReorderDashboardWidgets(solutionId);
  const dndEnabled = !query.trim();

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return widgets;
    return widgets.filter((w) => normalize(w.titre).includes(q));
  }, [widgets, query]);

  function handleDrop(dragId: string, target: SortableDropTarget) {
    const next = applyDropToGroups([{ groupId: GROUP, ids: widgets.map((w) => w.id) }], dragId, target);
    reorder.mutate(next.map((n) => n.id));
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-1 pb-2">
        <Button type="button" size="sm" className="w-full" onClick={onNew}>
          <Plus /> {t("dashboards.widgetCatalog.new")}
        </Button>
      </div>

      <div className="relative px-1 pb-2">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("dashboards.widgetCatalog.searchPlaceholder")}
          className="h-8 pl-8"
        />
      </div>

      <SortableProvider onDrop={handleDrop}>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-1">
          {widgets.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("dashboards.widgetCatalog.empty")}</p>
          )}
          {widgets.length > 0 && filtered.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("apiCatalog.noSearchResult")}</p>
          )}
          {filtered.map((w) => {
            const row = (
              <button
                type="button"
                onClick={() => onSelect(w.id)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted/60",
                  w.id === selectedId && "bg-accent text-accent-foreground hover:bg-accent"
                )}
              >
                <BarChart3 className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{w.titre}</span>
                <span className="shrink-0 text-[11px] uppercase text-muted-foreground">{t(`dashboards.types.${w.type}`)}</span>
              </button>
            );
            return dndEnabled ? (
              <SortableRow key={w.id} id={w.id} groupId={GROUP}>
                {row}
              </SortableRow>
            ) : (
              <div key={w.id}>{row}</div>
            );
          })}
        </div>
      </SortableProvider>
    </div>
  );
}
