import { useMemo, useState } from "react";
import { UnsavedChangesDialog } from "@/components/UnsavedChangesGuard";
import { useActiveClient } from "@/hooks/useActiveClient";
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
  const [onglet, setOnglet] = useState<Onglet>(searchParams.get("tab") === "run" ? "run" : "scenarios");
  const { clientId, setClientId } = useActiveClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // Scénario présélectionné à l'exécution (bouton « Exécuter » de la bibliothèque ou du concepteur).
  const [aExecuter, setAExecuter] = useState<string | null>(null);
  // Brouillon modifié dans le concepteur : changer d'onglet le démonterait sans rien dire.
  const [brouillonModifie, setBrouillonModifie] = useState(false);
  const [ongletDemande, setOngletDemande] = useState<Onglet | null>(null);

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
    if (next === "scenarios") setAExecuter(null);
    const params = new URLSearchParams(searchParams);
    params.set("tab", next);
    setSearchParams(params, { replace: true });
  }

  function executer(id: string) {
    setAExecuter(id);
    changerOnglet("run");
  }

  function changerClient(id: string) {
    setClientId(id);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <UnsavedChangesDialog
        open={!!ongletDemande}
        onKeepEditing={() => setOngletDemande(null)}
        onDiscard={() => {
          if (ongletDemande) changerOnglet(ongletDemande);
          setOngletDemande(null);
        }}
      />
      <PageHeader
        title={t("bulk.title")}
        description={onglet === "run" ? t("bulk.run.description") : t("bulk.designer.description")}
        actions={
          <Tabs
            value={onglet}
            onValueChange={(v) => (brouillonModifie && v !== onglet ? setOngletDemande(v as Onglet) : changerOnglet(v as Onglet))}
          >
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
          key={aExecuter ?? "run"}
          initialScenarioId={aExecuter}
          scenarios={scenarios}
          catalogue={catalogue}
          clientId={clientId}
          onClientChange={changerClient}
        />
      ) : (
        // Bibliothèque en pleine largeur, ou concepteur en pleine largeur : jamais les deux,
        // le schéma a besoin de toute la place.
        creating || selected ? (
          <div className="min-h-0 min-w-0 flex-1 rounded-lg border">
            <ScenarioEditor
              key={`scenario-${selectedId ?? "new"}`}
              scenario={selected}
              catalogue={catalogue}
              onDirtyChange={setBrouillonModifie}
              onBack={() => {
                setSelectedId(null);
                setCreating(false);
              }}
              onRun={selected ? () => executer(selected.id) : undefined}
              onSaved={(id) => {
                setSelectedId(id);
                setCreating(false);
              }}
              onDeleted={() => {
                setSelectedId(null);
                setCreating(false);
              }}
            />
          </div>
        ) : (
          <ScenarioList
            scenarios={scenarios}
            onSelect={setSelectedId}
            onRun={executer}
            onNew={() => {
              setSelectedId(null);
              setCreating(true);
            }}
          />
        )
      )}
    </div>
  );
}
