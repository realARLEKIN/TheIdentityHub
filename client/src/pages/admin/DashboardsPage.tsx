import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { LayoutDashboard, Plus, Search } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useSolutions } from "@/hooks/useSolutions";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useApiRequests, useApiSequences, useCapabilities } from "@/hooks/useApiCatalog";
import { useDashboards, useDashboardWidgets, useReorderDashboards } from "@/hooks/useDashboards";
import { PageHeader } from "@/components/PageHeader";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { applyDropToGroups, SortableProvider, SortableRow, type SortableDropTarget } from "@/components/Sortable";
import { WidgetList } from "./dashboards/WidgetList";
import { WidgetEntityEditor } from "./dashboards/WidgetEntityEditor";
import { DashboardEditor } from "./dashboards/DashboardEditor";
import { cn } from "@/lib/utils";
import type { ApiCapability } from "@/lib/types";

type Mode = "widgets" | "dashboards";

const DASHBOARD_GROUP = "dashboards";

export function DashboardsPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.configuration") }, { label: t("nav.dashboards") }]);

  const { data: solutions } = useSolutions();
  const { data: capabilities } = useCapabilities();
  const { data: environnements } = useEnvironnements();

  // `?solutionId=` : arrivée depuis la Supervision, sur la solution qu'on y regardait.
  const [searchParams] = useSearchParams();
  const [solutionId, setSolutionId] = useState(() => searchParams.get("solutionId") ?? "");
  // Lien périmé (solution supprimée depuis) : on retombe sur le choix de la solution.
  useEffect(() => {
    if (solutions && solutionId && !solutions.some((s) => s.id === solutionId)) setSolutionId("");
  }, [solutions, solutionId]);
  const [mode, setMode] = useState<Mode>("widgets");
  const [selectedWidgetId, setSelectedWidgetId] = useState<string | null>(null);
  const [selectedDashboardId, setSelectedDashboardId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");

  const { data: dashboards } = useDashboards(solutionId || undefined);
  const { data: widgets } = useDashboardWidgets(solutionId || undefined);
  const { data: requests } = useApiRequests(solutionId || undefined);
  const { data: sequences } = useApiSequences(solutionId || undefined);
  const reorderDashboards = useReorderDashboards(solutionId);
  // Désactivé pendant une recherche : glisser une ligne d'une liste filtrée casserait le rang
  // des dashboards masqués (même règle que WidgetList/SequenceList).
  const dashboardDndEnabled = !query.trim();

  function handleDashboardDrop(dragId: string, target: SortableDropTarget) {
    const next = applyDropToGroups(
      [{ groupId: DASHBOARD_GROUP, ids: (dashboards ?? []).map((d) => d.id) }],
      dragId,
      target
    );
    reorderDashboards.mutate(next.map((n) => n.id));
  }

  /** Capabilities réellement implémentées par la Solution (par une requête OU une séquence). */
  const solutionCapabilities: ApiCapability[] = useMemo(() => {
    const keys = new Set<string>();
    for (const r of requests ?? []) if (r.capability) keys.add(r.capability.cle);
    for (const s of sequences ?? []) if (s.capability) keys.add(s.capability.cle);
    return (capabilities ?? []).filter((c) => keys.has(c.cle));
  }, [requests, sequences, capabilities]);

  const solutionEnvironnements = useMemo(
    () => (environnements ?? []).filter((e) => e.solutionId === solutionId && e.actif),
    [environnements, solutionId]
  );

  const selectedWidget = widgets?.find((w) => w.id === selectedWidgetId) ?? null;
  const selectedDashboard = dashboards?.find((d) => d.id === selectedDashboardId) ?? null;

  function onSelectSolution(id: string) {
    setSolutionId(id);
    setSelectedWidgetId(null);
    setSelectedDashboardId(null);
    setCreating(false);
  }

  function onChangeMode(next: Mode) {
    setMode(next);
    setCreating(false);
    setQuery("");
  }

  const showWidgetEditor = mode === "widgets" && (creating || !!selectedWidget);
  const showDashboardEditor = mode === "dashboards" && (creating || !!selectedDashboard);

  const filteredDashboards = (dashboards ?? []).filter((d) =>
    d.nom.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title={t("dashboards.title")}
        description={t("dashboards.description")}
        actions={
          <div className="w-72">
            <SearchableSelect aria-label={t("apiCatalog.solutionPlaceholder")}
              value={solutionId}
              onValueChange={onSelectSolution}
              placeholder={t("apiCatalog.solutionPlaceholder")}
              className="w-full"
              options={(solutions ?? []).map((s) => ({ value: s.id, label: s.nom }))}
            />
          </div>
        }
      />

      {!solutionId ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-6 text-center">
          <p className="text-sm text-muted-foreground">{t("dashboards.noSolutionSelected")}</p>
          {(solutions ?? []).length > 0 && (
            <ul className="flex max-w-2xl flex-wrap justify-center gap-2" aria-label={t("a11y.solution")}>
              {(solutions ?? []).map((s) => (
                <li key={s.id}>
                  <Button type="button" variant="outline" size="sm" onClick={() => onSelectSolution(s.id)}>
                    {s.nom}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 gap-4">
          <div className="flex w-56 shrink-0 flex-col gap-2 lg:w-72 xl:w-80">
            <Tabs value={mode} onValueChange={(v) => onChangeMode(v as Mode)}>
              <TabsList className="w-full">
                <TabsTrigger value="widgets" className="flex-1">
                  {t("dashboards.tabWidgets")}
                </TabsTrigger>
                <TabsTrigger value="dashboards" className="flex-1">
                  {t("dashboards.tabDashboards")}
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="flex min-h-0 flex-1 flex-col rounded-lg border p-2">
              {mode === "widgets" ? (
                !widgets ? (
                  <Skeleton className="h-full w-full" />
                ) : (
                  <WidgetList
                    solutionId={solutionId}
                    widgets={widgets}
                    selectedId={selectedWidgetId}
                    onSelect={(id) => {
                      setSelectedWidgetId(id);
                      setCreating(false);
                    }}
                    onNew={() => {
                      setSelectedWidgetId(null);
                      setCreating(true);
                    }}
                  />
                )
              ) : !dashboards ? (
                <Skeleton className="h-full w-full" />
              ) : (
                <div className="flex h-full min-h-0 flex-col">
                  <div className="px-1 pb-2">
                    <Button
                      type="button"
                      size="sm"
                      className="w-full"
                      onClick={() => {
                        setCreating(true);
                        setSelectedDashboardId(null);
                      }}
                    >
                      <Plus /> {t("dashboards.new")}
                    </Button>
                  </div>
                  <div className="relative px-1 pb-2">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={t("dashboards.searchPlaceholder")}
                      className="h-8 pl-8"
                    />
                  </div>
                  <SortableProvider onDrop={handleDashboardDrop}>
                    <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-1">
                      {dashboards.length === 0 && (
                        <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("dashboards.empty")}</p>
                      )}
                      {dashboards.length > 0 && filteredDashboards.length === 0 && (
                        <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("apiCatalog.noSearchResult")}</p>
                      )}
                      {filteredDashboards.map((d) => {
                        const row = (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDashboardId(d.id);
                              setCreating(false);
                            }}
                            className={cn(
                              "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted/60",
                              d.id === selectedDashboardId && "bg-accent text-accent-foreground hover:bg-accent"
                            )}
                          >
                            <LayoutDashboard className="size-3.5 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate">{d.nom}</span>
                            <span className="shrink-0 text-xs text-muted-foreground">{d.widgetIds.length}</span>
                          </button>
                        );
                        return dashboardDndEnabled ? (
                          <SortableRow key={d.id} id={d.id} groupId={DASHBOARD_GROUP}>
                            {row}
                          </SortableRow>
                        ) : (
                          <div key={d.id}>{row}</div>
                        );
                      })}
                    </div>
                  </SortableProvider>
                </div>
              )}
            </div>
          </div>

          {/* Le défilement appartient désormais au panneau (EditorPanel) et non à ce cadre :
              c'est ce qui garde l'en-tête d'édition — titre, enregistrer, supprimer — visible,
              comme dans le catalogue d'API. Le cadre ne fait plus que donner la hauteur. */}
          <div className="min-w-0 flex-1 overflow-hidden rounded-lg border">
            {showWidgetEditor ? (
              <WidgetEntityEditor
                key={`w-${selectedWidgetId ?? "new"}`}
                solutionId={solutionId}
                widget={creating ? null : selectedWidget}
                capabilities={solutionCapabilities}
                environnements={solutionEnvironnements}
                onSaved={(id) => {
                  setSelectedWidgetId(id);
                  setCreating(false);
                }}
                onDeleted={() => {
                  setSelectedWidgetId(null);
                  setCreating(false);
                }}
              />
            ) : showDashboardEditor ? (
              <DashboardEditor
                key={`d-${selectedDashboardId ?? "new"}`}
                solutionId={solutionId}
                dashboard={creating ? null : selectedDashboard}
                widgets={widgets ?? []}
                environnements={solutionEnvironnements}
                onSaved={(id) => {
                  setSelectedDashboardId(id);
                  setCreating(false);
                }}
                onDeleted={() => {
                  setSelectedDashboardId(null);
                  setCreating(false);
                }}
              />
            ) : (
              <div className="flex h-full items-center justify-center">
                <p className="text-sm text-muted-foreground">
                  {mode === "widgets" ? t("dashboards.widgetCatalog.selectHint") : t("dashboards.selectHint")}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
