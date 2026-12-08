import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useSolutions } from "@/hooks/useSolutions";
import { useAllApiRequests, useAllApiSequences, useCapabilities } from "@/hooks/useApiCatalog";
import { useBulkScenarios } from "@/hooks/useBulkOperations";
import { PageHeader } from "@/components/PageHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { CatalogueBulk } from "@/lib/bulk/target";
import { BulkRunner } from "./runner/BulkRunner";
import { ScenarioList } from "./designer/ScenarioList";
import { ScenarioEditor } from "./designer/ScenarioEditor";

type Onglet = "run" | "scenarios";

/**
 * Opérations en masse — un seul menu, deux temps : EXÉCUTER un scénario sur un client, et
 * CONCEVOIR les scénarios. Les deux vivent ensemble parce qu'ils se répondent : on revient
 * corriger une étape juste après avoir vu un lot échouer.
 *
 * Un scénario n'est rattaché à aucune solution : ses étapes portent chacune la leur, et une
 * même ligne peut donc traverser deux plateformes.
 */
export function BulkOperationsPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.bulkOperations") }]);

  const [searchParams, setSearchParams] = useSearchParams();
  const [onglet, setOnglet] = useState<Onglet>(searchParams.get("tab") === "scenarios" ? "scenarios" : "run");
  const [clientId, setClientId] = useState(searchParams.get("client") ?? "");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // L'onglet d'exécution demande la liste ANNOTÉE pour le client : le serveur y dit ce qui
  // empêcherait chaque scénario de tourner chez lui.
  const { data: scenarios } = useBulkScenarios(onglet === "run" ? clientId || undefined : undefined);

  // Le catalogue est chargé ENTIER (toutes solutions confondues) : une étape peut cibler
  // n'importe laquelle, c'est tout l'intérêt du détachement.
  const { data: requests } = useAllApiRequests();
  const { data: sequences } = useAllApiSequences();
  const { data: capabilities } = useCapabilities();
  const { data: solutions } = useSolutions();

  const catalogue: CatalogueBulk = useMemo(
    () => ({
      requests: requests ?? [],
      sequences: sequences ?? [],
      capabilities: capabilities ?? [],
      solutions: solutions ?? [],
    }),
    [requests, sequences, capabilities, solutions]
  );

  const selected = useMemo(
    () => scenarios?.find((s) => s.id === selectedId) ?? null,
    [scenarios, selectedId]
  );

  function changerOnglet(next: Onglet) {
    setOnglet(next);
    setCreating(false);
    const params = new URLSearchParams(searchParams);
    params.set("tab", next);
    setSearchParams(params, { replace: true });
  }

  function changerClient(id: string) {
    setClientId(id);
    const params = new URLSearchParams(searchParams);
    params.set("client", id);
    setSearchParams(params, { replace: true });
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title={t("bulk.title")}
        description={onglet === "run" ? t("bulk.run.description") : t("bulk.designer.description")}
        actions={
          <Tabs value={onglet} onValueChange={(v) => changerOnglet(v as Onglet)}>
            <TabsList>
              <TabsTrigger value="run">{t("bulk.tabs.run")}</TabsTrigger>
              <TabsTrigger value="scenarios">{t("bulk.tabs.scenarios")}</TabsTrigger>
            </TabsList>
          </Tabs>
        }
      />

      {/*
       * Rendu GATÉ par l'onglet actif, jamais par des panneaux : les panneaux inactifs de la
       * brique Tabs ne sont pas masqués de façon fiable, et le contenu des deux onglets se
       * superposerait.
       */}
      {!scenarios ? (
        <Skeleton className="h-full min-h-64 w-full" />
      ) : onglet === "run" ? (
        <BulkRunner
          scenarios={scenarios}
          catalogue={catalogue}
          clientId={clientId}
          onClientChange={changerClient}
        />
      ) : (
        <div className="flex min-h-0 flex-1 gap-4">
          <div className="flex w-56 shrink-0 flex-col rounded-lg border p-2 lg:w-72">
            <ScenarioList
              scenarios={scenarios}
              selectedId={selectedId}
              onSelect={(id) => {
                setSelectedId(id);
                setCreating(false);
              }}
              onNew={() => {
                setSelectedId(null);
                setCreating(true);
              }}
            />
          </div>

          <div className="min-w-0 flex-1 rounded-lg border">
            {creating || selected ? (
              <ScenarioEditor
                key={`scenario-${selectedId ?? "new"}`}
                scenario={selected}
                catalogue={catalogue}
                onSaved={(id) => {
                  setSelectedId(id);
                  setCreating(false);
                }}
                onDeleted={() => {
                  setSelectedId(null);
                  setCreating(false);
                }}
              />
            ) : (
              <div className="flex h-full items-center justify-center">
                <p className="text-sm text-muted-foreground">{t("bulk.designer.selectHint")}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
