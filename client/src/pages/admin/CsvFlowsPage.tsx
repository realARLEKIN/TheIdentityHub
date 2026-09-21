import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useSolutions } from "@/hooks/useSolutions";
import { useApiRequests, useApiSequences, useCapabilities } from "@/hooks/useApiCatalog";
import { useCsvFlows } from "@/hooks/useCsvFlows";
import { PageHeader } from "@/components/PageHeader";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { CsvFlowList } from "./csv-flows/CsvFlowList";
import { CsvFlowEditor } from "./csv-flows/CsvFlowEditor";

/**
 * Conception des flux CSV : la chaîne d'appels rejouée pour chaque ligne d'un fichier.
 *
 * Rattachée à une Solution, comme les requêtes et les séquences qu'elle enchaîne — un flux ne
 * peut pas mélanger les appels de deux produits. L'exécution, elle, vit sur son propre écran.
 */
export function CsvFlowsPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.administration") }, { label: t("nav.csvFlows") }]);

  const [searchParams, setSearchParams] = useSearchParams();
  const { data: solutions } = useSolutions();
  const [solutionId, setSolutionId] = useState(searchParams.get("solution") ?? "");
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const { data: flows } = useCsvFlows(solutionId || undefined);
  const { data: requests } = useApiRequests(solutionId || undefined);
  const { data: sequences } = useApiSequences(solutionId || undefined);
  const { data: capabilities } = useCapabilities();

  const selectedFlow = useMemo(() => flows?.find((f) => f.id === selectedFlowId) ?? null, [flows, selectedFlowId]);

  function onSelectSolution(id: string) {
    setSolutionId(id);
    setSelectedFlowId(null);
    setCreating(false);
    setSearchParams({ solution: id }, { replace: true });
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title={t("csvFlow.designer.title")}
        description={t("csvFlow.designer.description")}
        actions={
          <div className="w-72 space-y-1">
            <Label htmlFor="csv-flow-solution" className="sr-only">
              {t("apiCatalog.solutionLabel")}
            </Label>
            <SearchableSelect
              id="csv-flow-solution"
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
        <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed">
          <p className="text-sm text-muted-foreground">{t("apiCatalog.noSolutionSelected")}</p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 gap-4">
          <div className="flex w-56 shrink-0 flex-col gap-2 lg:w-72">
            <div className="flex min-h-0 flex-1 flex-col rounded-lg border p-2">
              {!flows ? (
                <Skeleton className="h-full w-full" />
              ) : (
                <CsvFlowList
                  flows={flows}
                  selectedFlowId={selectedFlowId}
                  onSelectFlow={(id) => {
                    setSelectedFlowId(id);
                    setCreating(false);
                  }}
                  onNewFlow={() => {
                    setSelectedFlowId(null);
                    setCreating(true);
                  }}
                />
              )}
            </div>
          </div>

          <div className="min-w-0 flex-1 rounded-lg border">
            {creating || selectedFlow ? (
              <CsvFlowEditor
                key={`flow-${selectedFlowId ?? "new"}`}
                solutionId={solutionId}
                flow={selectedFlow}
                requests={requests ?? []}
                sequences={sequences ?? []}
                capabilities={capabilities ?? []}
                onSaved={(id) => {
                  setSelectedFlowId(id);
                  setCreating(false);
                }}
                onDeleted={() => {
                  setSelectedFlowId(null);
                  setCreating(false);
                }}
              />
            ) : (
              <div className="flex h-full items-center justify-center">
                <p className="text-sm text-muted-foreground">{t("csvFlow.designer.selectHint")}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
