import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AlertTriangle, Ban, Loader2, Sparkles, X } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { PageHeader } from "@/components/PageHeader";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataInputPanel } from "./components/DataInputPanel";
import { CapabilityDataSource, type CapabilityDataMeta } from "./components/CapabilityDataSource";
import { OutputPanel } from "./components/OutputPanel";
import { buildCsv, parseCsv, type CsvOptions, type ParsedCsv } from "@/lib/toolbox/csv";
import { flattenRows } from "@/lib/toolbox/flatten";
import type { ClusterWorkerInput, ClusterWorkerMessage } from "@/lib/toolbox/workers/levenshteinCluster.worker";

/** Au-delà de ce nombre de valeurs distinctes, confirmation requise avant de lancer le calcul
 *  (SPECIFICATION.md §6.9 — garde-fou de performance, seuil en dur). */
const PERFORMANCE_GUARD_THRESHOLD = 3000;
/** Vitesse indicative pour l'estimation de durée affichée dans l'avertissement (mesurée à la louche). */
const ESTIMATED_COMPARISONS_PER_SECOND = 500_000;

type Cluster = { key: string; variantIndices: number[]; canonical: string; ignored: boolean };

function inferColumnType(rows: Record<string, string>[], column: string): "text" | "numeric" {
  const values = rows.map((r) => r[column]).filter((v) => v !== undefined && v !== "");
  if (values.length === 0) return "text";
  return values.every((v) => v.trim() !== "" && !Number.isNaN(Number(v))) ? "numeric" : "text";
}

export function ToolboxDataQualityPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.explore") }, { label: t("nav.toolbox"), href: "/toolbox" }, { label: t("toolbox.dataQuality.title") }]);

  const [parsed, setParsed] = useState<ParsedCsv | null>(null);
  const [hasHeader, setHasHeader] = useState(true);
  const [column, setColumn] = useState("");
  const [forceNumeric, setForceNumeric] = useState(false);
  const [threshold, setThreshold] = useState(85);
  const [ignoreCase, setIgnoreCase] = useState(true);
  const [ignorePunctuation, setIgnorePunctuation] = useState(true);

  const [confirmingLargeRun, setConfirmingLargeRun] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState<{ processed: number; total: number } | null>(null);
  const [clusters, setClusters] = useState<Cluster[] | null>(null);
  const [showIsolated, setShowIsolated] = useState(false);
  const [isolatedCount, setIsolatedCount] = useState(0);
  // La revue des groupes (calcul + correction) se fait dans une modale plutôt qu'empilée sur la
  // page : évite un défilement interminable une fois de nombreux clusters trouvés (demande
  // explicite). Rouvrable sans relancer le calcul tant que `clusters` reste en mémoire.
  const [reviewOpen, setReviewOpen] = useState(false);
  const workerRef = useRef<Worker | null>(null);

  useEffect(() => () => workerRef.current?.terminate(), []);

  function onImport(content: string) {
    const result = parseCsv(content, hasHeader);
    setParsed(result);
    setColumn("");
    setClusters(null);
    setReviewOpen(false);
  }

  // Troisième source : le résultat (déjà JSON) d'une exécution de capability, plutôt qu'un CSV
  // parsé. On réutilise `flattenRows` (même logique que le convertisseur CSV) pour aplatir les
  // objets imbriqués en colonnes — évite de dupliquer une notion d'aplatissement pour cet outil.
  function onCapabilityData(rows: unknown[], sourceLabel: string, meta: CapabilityDataMeta) {
    const { columns, rows: flatRows } = flattenRows(rows);
    setParsed({ columns, rows: flatRows, delimiter: "," });
    setColumn("");
    setClusters(null);
    setReviewOpen(false);

    // Un résultat tronqué par la pagination ou une séquence avec des éléments en échec veut dire
    // que le jeu de données importé est potentiellement INCOMPLET — un dédoublonnage qui tourne
    // dessus sans le savoir donnerait une fausse impression d'exhaustivité. Averti explicitement
    // plutôt que noyé dans un simple message de succès.
    if (meta.truncated || (meta.itemErrors ?? 0) > 0) {
      toast.warning(
        t("toolbox.dataQuality.capabilitySource.successWithWarning", {
          count: rows.length,
          source: sourceLabel,
        }),
        {
          description: [
            meta.truncated ? t("toolbox.dataQuality.capabilitySource.truncatedNote") : null,
            meta.itemErrors ? t("toolbox.dataQuality.capabilitySource.itemErrorsNote", { count: meta.itemErrors }) : null,
          ]
            .filter(Boolean)
            .join(" "),
        }
      );
      return;
    }
    toast.success(t("toolbox.dataQuality.capabilitySource.success", { count: rows.length, source: sourceLabel }));
  }

  const columnOptions = useMemo(() => {
    if (!parsed) return [];
    return parsed.columns.map((c) => ({ c, type: inferColumnType(parsed.rows, c) }));
  }, [parsed]);

  const selectableColumns = forceNumeric ? columnOptions : columnOptions.filter((c) => c.type === "text");

  // Valeurs distinctes de la colonne sélectionnée, dans l'ordre de première apparition, avec
  // leur nombre d'occurrences — c'est ce qui alimente le calcul ET le tri par fréquence des clusters.
  const distinctValues = useMemo(() => {
    if (!parsed || !column) return [];
    const counts = new Map<string, number>();
    for (const row of parsed.rows) {
      const value = row[column];
      if (value === undefined || value === "") continue;
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return [...counts.entries()].map(([value, count]) => ({ value, count }));
  }, [parsed, column]);

  function runClustering() {
    if (!parsed || distinctValues.length === 0) return;
    setIsRunning(true);
    setProgress({ processed: 0, total: 0 });
    setClusters(null);

    const worker = new Worker(new URL("@/lib/toolbox/workers/levenshteinCluster.worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<ClusterWorkerMessage>) => {
      const msg = event.data;
      if (msg.type === "progress") {
        setProgress({ processed: msg.processed, total: msg.total });
      } else {
        const multi = msg.clusters.filter((c) => c.length >= 2);
        setIsolatedCount(msg.clusters.length - multi.length);
        setClusters(
          multi.map((indices, i) => {
            const sorted = [...indices].sort((a, b) => distinctValues[b].count - distinctValues[a].count);
            return { key: `cluster-${i}`, variantIndices: sorted, canonical: distinctValues[sorted[0]].value, ignored: false };
          })
        );
        setIsRunning(false);
        worker.terminate();
        workerRef.current = null;
      }
    };

    const input: ClusterWorkerInput = {
      values: distinctValues.map((d) => d.value),
      threshold: threshold / 100,
      ignoreCase,
      ignorePunctuation,
    };
    worker.postMessage(input);
  }

  function onLaunch() {
    if (distinctValues.length > PERFORMANCE_GUARD_THRESHOLD) {
      setConfirmingLargeRun(true);
      return;
    }
    setReviewOpen(true);
    runClustering();
  }

  function updateCluster(key: string, patch: Partial<Cluster>) {
    setClusters((prev) => prev?.map((c) => (c.key === key ? { ...c, ...patch } : c)) ?? null);
  }

  function removeVariant(key: string, valueIndex: number) {
    setClusters(
      (prev) =>
        prev
          ?.map((c) => (c.key === key ? { ...c, variantIndices: c.variantIndices.filter((i) => i !== valueIndex) } : c))
          .filter((c) => c.variantIndices.length >= 2) ?? null
    );
  }

  // Plan de remplacement : valeur d'origine -> valeur canonique, uniquement pour les clusters
  // non ignorés et les variantes qui diffèrent réellement de leur canonique (un remplacement
  // par soi-même ne compte pas comme un changement).
  const replacementPlan = useMemo(() => {
    const plan = new Map<string, string>();
    for (const cluster of clusters ?? []) {
      if (cluster.ignored) continue;
      for (const idx of cluster.variantIndices) {
        const value = distinctValues[idx].value;
        if (value !== cluster.canonical) plan.set(value, cluster.canonical);
      }
    }
    return plan;
  }, [clusters, distinctValues]);

  const affectedRows = useMemo(() => {
    if (!parsed || replacementPlan.size === 0) return [];
    return parsed.rows.filter((r) => replacementPlan.has(r[column]));
  }, [parsed, replacementPlan, column]);

  function applyCorrections() {
    if (!parsed) return;
    const nextRows = parsed.rows.map((row) => {
      const replacement = replacementPlan.get(row[column]);
      return replacement !== undefined ? { ...row, [column]: replacement } : row;
    });
    setParsed({ ...parsed, rows: nextRows });
    setColumn("");
    setClusters(null);
    setReviewOpen(false);
    toast.success(t("toolbox.dataQuality.applySuccess", { count: affectedRows.length }));
  }

  const [exportDelimiter, setExportDelimiter] = useState<CsvOptions["delimiter"]>(";");
  const [exportBom, setExportBom] = useState(true);

  const estimatedSeconds =
    distinctValues.length > 1
      ? Math.round((distinctValues.length * (distinctValues.length - 1)) / 2 / ESTIMATED_COMPARISONS_PER_SECOND)
      : 0;

  return (
    <div className="space-y-4">
      <PageHeader title={t("toolbox.dataQuality.title")} description={t("toolbox.dataQuality.description")} />

      <Card>
        <CardContent className="pt-6">
          {/* Trois sources d'entrée : coller/importer un CSV (comme avant), ou exécuter en direct
              une capability « liste » sur un Environnement — les valeurs réelles remontent
              (contrairement à la détection de champs qui ne révèle que noms/types). */}
          <Tabs defaultValue="manual">
            <TabsList>
              <TabsTrigger value="manual">{t("toolbox.dataQuality.sourceTabManual")}</TabsTrigger>
              <TabsTrigger value="capability">{t("toolbox.dataQuality.sourceTabCapability")}</TabsTrigger>
            </TabsList>
            <TabsContent value="manual" className="space-y-3 pt-3">
              <div className="flex items-center gap-2">
                <Checkbox id="hasHeader" checked={hasHeader} onCheckedChange={(c) => setHasHeader(c === true)} />
                <Label htmlFor="hasHeader" className="text-sm font-normal">
                  {t("toolbox.dataQuality.hasHeaderLabel")}
                </Label>
              </div>
              <DataInputPanel accept={[".csv", ".txt"]} onChange={onImport} />
            </TabsContent>
            <TabsContent value="capability" className="pt-3">
              <CapabilityDataSource onData={onCapabilityData} />
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      {/* La revue détaillée des clusters vit dans une modale (voir plus bas) : cette carte de
          configuration reste donc la seule chose visible ici, courte et fixe, quel que soit le
          nombre de groupes trouvés — plus besoin d'un second panneau de statut à côté. */}
      {parsed && (
        <div className="grid gap-4">
          <Card>
            <CardContent className="space-y-4 pt-6">
              <p className="text-xs text-muted-foreground">
                {t("toolbox.dataQuality.importSummary", { rows: parsed.rows.length, columns: parsed.columns.length })}
              </p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">{t("toolbox.dataQuality.columnLabel")}</Label>
                  <SearchableSelect aria-label={t("toolbox.dataQuality.columnLabel")}
                    className="w-full"
                    value={column}
                    onValueChange={(v) => {
                      setColumn(v);
                      setClusters(null);
                    }}
                    options={selectableColumns.map((c) => ({ value: c.c, label: c.c }))}
                    placeholder={t("toolbox.dataQuality.columnPlaceholder")}
                  />
                </div>
                <div className="space-y-1">
                  {/* Label invisible de même hauteur que celui du select voisin, pour que la case
                      à cocher s'aligne verticalement sur le champ (`h-8`) plutôt que sur son
                      libellé — sinon la checkbox semblait décalée vers le haut par rapport au
                      select "Colonne à analyser". */}
                  <Label className="text-xs invisible select-none">{t("toolbox.dataQuality.columnLabel")}</Label>
                  <div className="flex h-8 items-center gap-2">
                    <Checkbox id="forceNumeric" checked={forceNumeric} onCheckedChange={(c) => setForceNumeric(c === true)} />
                    <Label htmlFor="forceNumeric" className="text-sm font-normal">
                      {t("toolbox.dataQuality.forceNumericLabel")}
                    </Label>
                  </div>
                </div>
              </div>

              {column && (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label className="text-xs">{t("toolbox.dataQuality.thresholdLabel", { value: threshold })}</Label>
                      <input
                        type="range"
                        min={50}
                        max={100}
                        value={threshold}
                        onChange={(e) => setThreshold(Number(e.target.value))}
                        className="w-full accent-primary"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs invisible select-none">{t("toolbox.dataQuality.ignoreCaseLabel")}</Label>
                      <div className="flex h-8 items-center gap-2">
                        <Checkbox id="ignoreCase" checked={ignoreCase} onCheckedChange={(c) => setIgnoreCase(c === true)} />
                        <Label htmlFor="ignoreCase" className="text-sm font-normal">
                          {t("toolbox.dataQuality.ignoreCaseLabel")}
                        </Label>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs invisible select-none">{t("toolbox.dataQuality.ignorePunctuationLabel")}</Label>
                      <div className="flex h-8 items-center gap-2">
                        <Checkbox
                          id="ignorePunctuation"
                          checked={ignorePunctuation}
                          onCheckedChange={(c) => setIgnorePunctuation(c === true)}
                        />
                        <Label htmlFor="ignorePunctuation" className="text-sm font-normal">
                          {t("toolbox.dataQuality.ignorePunctuationLabel")}
                        </Label>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-muted-foreground">
                    {t("toolbox.dataQuality.distinctCount", { count: distinctValues.length })}
                  </p>

                  <div className="flex items-center gap-2">
                    <Button type="button" onClick={onLaunch} disabled={isRunning || distinctValues.length < 2}>
                      {isRunning && <Loader2 className="animate-spin" />}
                      {t("toolbox.dataQuality.run")}
                    </Button>
                    {/* Réouverture de la modale sans relancer le calcul, tant que les clusters
                        restent en mémoire (ex. l'utilisateur a fermé la modale sans appliquer). */}
                    {clusters && !isRunning && (
                      <Button type="button" variant="outline" onClick={() => setReviewOpen(true)}>
                        <Sparkles /> {t("toolbox.dataQuality.openReview")}
                      </Button>
                    )}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {parsed && (
        <Card>
          <CardContent className="space-y-3 pt-6">
            <p className="text-sm font-medium">{t("toolbox.dataQuality.exportTitle")}</p>
            <div className="grid gap-4 lg:grid-cols-[16rem_1fr] lg:items-start">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
                <div className="space-y-1">
                  <Label className="text-xs">{t("toolbox.csv.delimiterLabel")}</Label>
                  <SearchableSelect aria-label={t("toolbox.csv.delimiterLabel")}
                    className="w-full"
                    value={exportDelimiter}
                    onValueChange={(v) => setExportDelimiter(v as CsvOptions["delimiter"])}
                    options={[
                      { value: ";", label: t("toolbox.csv.delimiterSemicolon") },
                      { value: ",", label: t("toolbox.csv.delimiterComma") },
                    ]}
                  />
                </div>
                <div className="flex items-end gap-2 pb-1.5">
                  <Checkbox id="exportBom" checked={exportBom} onCheckedChange={(c) => setExportBom(c === true)} />
                  <Label htmlFor="exportBom" className="text-sm font-normal">
                    {t("toolbox.csv.bomLabel")}
                  </Label>
                </div>
              </div>
              <OutputPanel
                content={buildCsv(parsed.columns, parsed.rows, { delimiter: exportDelimiter, bom: exportBom, quoteAll: false })}
                filename="corrige.csv"
                mimeType="text/csv;charset=utf-8"
                previewInModal
              />
            </div>
          </CardContent>
        </Card>
      )}

      <AlertDialog open={confirmingLargeRun} onOpenChange={setConfirmingLargeRun}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-warning" /> {t("toolbox.dataQuality.largeRunTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("toolbox.dataQuality.largeRunDescription", { count: distinctValues.length, seconds: estimatedSeconds })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmingLargeRun(false);
                setReviewOpen(true);
                runClustering();
              }}
            >
              {t("toolbox.dataQuality.run")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Revue des clusters dans une modale plutôt qu'empilée sur la page (demande explicite) :
          le calcul (barre de progression) ET la correction (badges/canonique/récap/application)
          se déroulent tous les deux ici, avec défilement interne borné (`max-h`) — la page
          derrière ne grandit jamais avec le nombre de groupes trouvés. Fermable pendant le calcul
          sans le perdre : les clusters restent en mémoire, réouvrable via « Ouvrir la revue » sans
          relancer le calcul. */}
      <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
        <DialogContent className="flex max-h-[85vh] w-full flex-col overflow-hidden sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("toolbox.dataQuality.reviewTitle", { column })}</DialogTitle>
            <DialogDescription>{t("toolbox.dataQuality.reviewDescription")}</DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
            {isRunning && (
              <div className="space-y-2 py-4">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> {t("toolbox.dataQuality.resultsRunningHint")}
                </div>
                {progress && progress.total > 0 && (
                  <div className="space-y-1">
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full bg-primary transition-[width] duration-(--motion-base) ease-standard"
                        style={{ width: `${Math.min(100, (progress.processed / progress.total) * 100)}%` }}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t("toolbox.dataQuality.progress", {
                        percent: Math.min(100, Math.round((progress.processed / progress.total) * 100)),
                      })}
                    </p>
                  </div>
                )}
              </div>
            )}

            {clusters && !isRunning && (
              <>
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">{t("toolbox.dataQuality.clustersTitle", { count: clusters.length })}</p>
                  {isolatedCount > 0 && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setShowIsolated((v) => !v)}>
                      {showIsolated
                        ? t("toolbox.dataQuality.hideIsolated")
                        : t("toolbox.dataQuality.showIsolated", { count: isolatedCount })}
                    </Button>
                  )}
                </div>

                {clusters.length === 0 && (
                  <p className="text-sm text-muted-foreground">{t("toolbox.dataQuality.noClusters")}</p>
                )}

                <div className="space-y-3">
                  {clusters.map((cluster) => (
                    <div
                      key={cluster.key}
                      className={cluster.ignored ? "space-y-2 rounded-md border p-3 opacity-50" : "space-y-2 rounded-md border p-3"}
                    >
                      <div className="flex flex-wrap gap-1.5">
                        {cluster.variantIndices.map((idx) => (
                          <Badge key={idx} variant="outline" className="gap-1 pr-1">
                            {distinctValues[idx].value}
                            <span className="text-muted-foreground">× {distinctValues[idx].count}</span>
                            <button
                              type="button"
                              onClick={() => removeVariant(cluster.key, idx)}
                              className="ml-0.5 rounded-full hover:bg-muted"
                              title={t("toolbox.dataQuality.removeVariant")}
                            >
                              <X className="size-3" />
                            </button>
                          </Badge>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Label className="text-xs whitespace-nowrap">{t("toolbox.dataQuality.canonicalLabel")}</Label>
                        <Input
                          value={cluster.canonical}
                          onChange={(e) => updateCluster(cluster.key, { canonical: e.target.value })}
                          className="max-w-xs"
                          disabled={cluster.ignored}
                        />
                        <Button
                          type="button"
                          variant={cluster.ignored ? "secondary" : "outline"}
                          size="sm"
                          onClick={() => updateCluster(cluster.key, { ignored: !cluster.ignored })}
                        >
                          <Ban /> {cluster.ignored ? t("toolbox.dataQuality.unignore") : t("toolbox.dataQuality.ignoreGroup")}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                {replacementPlan.size > 0 && (
                  <div className="space-y-2 rounded-md border bg-muted/30 p-3">
                    <p className="text-sm font-medium">
                      {t("toolbox.dataQuality.recapTitle", { values: replacementPlan.size, rows: affectedRows.length })}
                    </p>
                    <div className="max-h-64 overflow-auto rounded border bg-background">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{t("toolbox.dataQuality.diffBefore")}</TableHead>
                            <TableHead>{t("toolbox.dataQuality.diffAfter")}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {affectedRows.slice(0, 20).map((row, i) => (
                            <TableRow key={i}>
                              <TableCell className="text-xs">{row[column]}</TableCell>
                              <TableCell className="text-xs font-medium">{replacementPlan.get(row[column])}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                    <Button type="button" onClick={applyCorrections}>
                      {t("toolbox.dataQuality.apply")}
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
