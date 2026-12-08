import { SectionTabs } from "@/components/SectionTabs";
import { API_TABS } from "@/lib/navigation";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useSolutions } from "@/hooks/useSolutions";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useApiFolders, useApiRequests, useApiSequences, useCapabilities } from "@/hooks/useApiCatalog";
import { PageHeader } from "@/components/PageHeader";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CatalogTree } from "./api-catalog/CatalogTree";
import { PostmanImportDialog } from "./api-catalog/PostmanImportDialog";
import { RequestEditor } from "./api-catalog/RequestEditor";
import { SequenceList } from "./api-catalog/SequenceList";
import { SequenceEditor } from "./api-catalog/SequenceEditor";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/EmptyState";
import { Library } from "lucide-react";

type CatalogMode = "requests" | "sequences";

export function ApiCatalogPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.configuration") }, { label: t("nav.apiCatalog") }]);

  const [searchParams, setSearchParams] = useSearchParams();
  const { data: solutions } = useSolutions();
  const { data: capabilities } = useCapabilities();
  const { data: environnements } = useEnvironnements();

  const [solutionId, setSolutionId] = useState(searchParams.get("solution") ?? "");
  const [mode, setMode] = useState<CatalogMode>("requests");
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(searchParams.get("request"));
  const [selectedSequenceId, setSelectedSequenceId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // Dossier d'arrivée d'un import Postman : déplié et mis en évidence dans l'arbre.
  const [revealFolderId, setRevealFolderId] = useState<string | null>(null);

  const { data: folders } = useApiFolders(solutionId || undefined);
  const { data: requests } = useApiRequests(solutionId || undefined);
  const { data: sequences } = useApiSequences(solutionId || undefined);

  // Deep-link depuis la recherche globale : sélectionne solution + requête.
  useEffect(() => {
    const s = searchParams.get("solution");
    const r = searchParams.get("request");
    if (s && s !== solutionId) setSolutionId(s);
    if (r) {
      setMode("requests");
      setSelectedRequestId(r);
      setCreating(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const selectedSolution = useMemo(() => solutions?.find((s) => s.id === solutionId) ?? null, [solutions, solutionId]);
  const selectedRequest = useMemo(() => requests?.find((r) => r.id === selectedRequestId) ?? null, [requests, selectedRequestId]);
  const selectedSequence = useMemo(() => sequences?.find((s) => s.id === selectedSequenceId) ?? null, [sequences, selectedSequenceId]);

  const solutionEnvironnements = useMemo(
    () => (environnements ?? []).filter((e) => e.solutionId === solutionId && e.actif),
    [environnements, solutionId]
  );

  function onSelectSolution(id: string) {
    setSolutionId(id);
    setSelectedRequestId(null);
    setSelectedSequenceId(null);
    setCreating(false);
    setRevealFolderId(null);
    setSearchParams({ solution: id }, { replace: true });
  }

  function onChangeMode(next: CatalogMode) {
    setMode(next);
    setCreating(false);
  }

  const showRequestEditor = mode === "requests" && (creating || !!selectedRequest);
  const showSequenceEditor = mode === "sequences" && (creating || !!selectedSequence);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SectionTabs entries={API_TABS} label={t("nav.apiCatalog")} />
      <PageHeader
        title={t("apiCatalog.title")}
        description={t("apiCatalog.description")}
        actions={
          <div className="w-72 space-y-1">
            <Label htmlFor="catalog-solution" className="sr-only">
              {t("apiCatalog.solutionLabel")}
            </Label>
            <SearchableSelect
              id="catalog-solution"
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
        // État vide actionnable : les Solutions se choisissent ici même, pas seulement dans le sélecteur en haut à droite.
        <EmptyState icon={Library} title={t("apiCatalog.noSolutionSelected")} className="flex-1">
          {(solutions ?? []).length > 0 && (
            <ul className="flex max-w-2xl flex-wrap justify-center gap-2" aria-label={t("apiCatalog.solutionLabel")}>
              {(solutions ?? []).map((s) => (
                <li key={s.id}>
                  <Button type="button" variant="outline" size="sm" onClick={() => onSelectSolution(s.id)}>
                    {s.nom}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </EmptyState>
      ) : (
        <div className="flex min-h-0 flex-1 gap-4">
          <div className="flex w-56 shrink-0 flex-col gap-2 lg:w-72 xl:w-80">
            <Tabs value={mode} onValueChange={(v) => onChangeMode(v as CatalogMode)}>
              <TabsList className="w-full">
                <TabsTrigger value="requests" className="flex-1">
                  {t("apiCatalog.tabRequests")}
                </TabsTrigger>
                <TabsTrigger value="sequences" className="flex-1">
                  {t("apiCatalog.tabSequences")}
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="flex min-h-0 flex-1 flex-col rounded-lg border p-2">
              {mode === "requests" ? (
                !folders || !requests ? (
                  <Skeleton className="h-full w-full" />
                ) : (
                  <CatalogTree
                    solutionId={solutionId}
                    folders={folders}
                    requests={requests}
                    selectedRequestId={selectedRequestId}
                    onSelectRequest={(id) => {
                      setSelectedRequestId(id);
                      setCreating(false);
                    }}
                    onNewRequest={() => {
                      setSelectedRequestId(null);
                      setCreating(true);
                    }}
                    revealFolderId={revealFolderId}
                    toolbarExtra={
                      <PostmanImportDialog
                        solutionId={solutionId}
                        solutionApiUrl={selectedSolution?.formatUrlApi ?? ""}
                        folders={folders}
                        requests={requests}
                        onImported={setRevealFolderId}
                      />
                    }
                  />
                )
              ) : !sequences ? (
                <Skeleton className="h-full w-full" />
              ) : (
                <SequenceList
                  solutionId={solutionId}
                  sequences={sequences}
                  selectedSequenceId={selectedSequenceId}
                  onSelectSequence={(id) => {
                    setSelectedSequenceId(id);
                    setCreating(false);
                  }}
                  onNewSequence={() => {
                    setSelectedSequenceId(null);
                    setCreating(true);
                  }}
                />
              )}
            </div>
          </div>

          <div className="min-w-0 flex-1 rounded-lg border">
            {showRequestEditor ? (
              <RequestEditor
                key={`req-${selectedRequestId ?? "new"}`}
                solutionId={solutionId}
                solutionApiUrl={selectedSolution?.formatUrlApi ?? ""}
                solutionNom={selectedSolution?.nom ?? ""}
                request={selectedRequest}
                folders={folders ?? []}
                capabilities={capabilities ?? []}
                environnements={solutionEnvironnements}
                onSaved={(id) => {
                  setSelectedRequestId(id);
                  setCreating(false);
                }}
                onDeleted={() => {
                  setSelectedRequestId(null);
                  setCreating(false);
                }}
              />
            ) : showSequenceEditor ? (
              <SequenceEditor
                key={`seq-${selectedSequenceId ?? "new"}`}
                solutionId={solutionId}
                solutionNom={selectedSolution?.nom ?? ""}
                sequence={selectedSequence}
                requests={requests ?? []}
                capabilities={capabilities ?? []}
                environnements={solutionEnvironnements}
                onSaved={(id) => {
                  setSelectedSequenceId(id);
                  setCreating(false);
                }}
                onDeleted={() => {
                  setSelectedSequenceId(null);
                  setCreating(false);
                }}
              />
            ) : (
              <div className="flex h-full items-center justify-center">
                <p className="text-sm text-muted-foreground">
                  {mode === "requests" ? t("apiCatalog.selectRequestHint") : t("apiCatalog.sequence.selectHint")}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
