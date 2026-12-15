import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SortableTableHead, useTableSort } from "@/components/SortableTableHead";
import { cn } from "@/lib/utils";
import { diffExtracted, summarizeDiff, type DiffRow, type DiffStatus } from "@/lib/capabilityDiff";
import { compileIgnorePatterns, diffSideBySideIgnoring, ignoreInRows } from "@/lib/toolbox/ignorePatterns";
import { summarizeSideBySide, toDiffText, type SideBySideRow } from "@/lib/toolbox/textDiff";
import { isStructuredComparable, type CompareSideState } from "@/lib/toolbox/compareSource";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiTargetPicker, type ApiCompareTarget } from "@/pages/toolbox/components/ApiCompareSource";
import { CompareSourcePanel } from "@/pages/toolbox/components/CompareSourcePanel";
import { OutputPanel } from "@/pages/toolbox/components/OutputPanel";
import { SideBySideDiff } from "@/pages/toolbox/components/SideBySideDiff";

type Engine = "structured" | "text";

/** Rendu compact d'une valeur de cellule — même convention que l'ancien comparateur Client. */
function CellValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span className="text-muted-foreground">—</span>;
  if (typeof value === "object") {
    return <code className="text-xs break-all">{JSON.stringify(value)}</code>;
  }
  return <span className="text-xs break-all">{String(value)}</span>;
}

const STATUS_BADGE: Record<DiffStatus, "secondary" | "destructive" | "outline" | "default"> = {
  both: "secondary",
  onlyLeft: "outline",
  onlyRight: "outline",
  different: "destructive",
};

function buildStructuredReport(rows: DiffRow[]): string {
  return rows
    .map((r) => `[${r.status}] ${r.label}\n  gauche : ${JSON.stringify(r.left)}\n  droite : ${JSON.stringify(r.right)}`)
    .join("\n\n");
}

/** Rapport texte au format diff unifié, sur les textes AFFICHÉS (normalisés le cas échéant). */
function buildTextReport(rows: SideBySideRow[]): string {
  return rows
    .map((r) => {
      if (r.type === "equal") return `  ${r.left.text}`;
      if (r.type === "removed") return `- ${r.left.text}`;
      if (r.type === "added") return `+ ${r.right.text}`;
      return `- ${r.left.text}\n+ ${r.right.text}`;
    })
    .join("\n");
}

export function ToolboxComparePage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.explore") }, { label: t("nav.toolbox"), href: "/toolbox" }, { label: t("toolbox.compare.title") }]);

  const [leftSide, setLeftSide] = useState<CompareSideState | null>(null);
  const [rightSide, setRightSide] = useState<CompareSideState | null>(null);
  const [manualEngine, setManualEngine] = useState<Engine | null>(null);
  const [onlyDiffs, setOnlyDiffs] = useState(true);
  const [ignoreFormatting, setIgnoreFormatting] = useState(true);
  const [ignoreKeyOrder, setIgnoreKeyOrder] = useState(false);
  const [ignoreSource, setIgnoreSource] = useState("");
  const ignore = useMemo(() => compileIgnorePatterns(ignoreSource), [ignoreSource]);
  const [sameObject, setSameObject] = useState(false);
  const [sharedTarget, setSharedTarget] = useState<ApiCompareTarget | null>(null);
  const [sourcesCollapsed, setSourcesCollapsed] = useState(false);

  const bothLoaded = !!leftSide && !!rightSide;
  const bothStructured = bothLoaded && isStructuredComparable(leftSide.comparable) && isStructuredComparable(rightSide.comparable);
  const engine: Engine = manualEngine ?? (bothStructured ? "structured" : "text");

  /*
   * Un chargement API ou un import de fichier qui complète la paire replie les sources pour laisser
   * la place au diff — pas la saisie collée, qui replierait le champ dès la première frappe.
   */
  function loadSide(side: CompareSideState, setSide: (s: CompareSideState) => void, other: CompareSideState | null) {
    setSide(side);
    if (side.kind !== "paste" && other) setSourcesCollapsed(true);
  }

  function toggleSameObject(on: boolean) {
    // Les panneaux sont remontés : les résultats déjà chargés ne correspondent plus à rien d'affiché.
    setSameObject(on);
    setSharedTarget(null);
    setLeftSide(null);
    setRightSide(null);
    setSourcesCollapsed(false);
  }

  // Une nouvelle donnée d'un côté rend l'override manuel obsolète : on repart de la détection auto.
  useEffect(() => {
    setManualEngine(null);
  }, [leftSide, rightSide]);

  const structuredRows = useMemo<DiffRow[]>(() => {
    if (!bothLoaded || engine !== "structured") return [];
    return ignoreInRows(diffExtracted(leftSide.comparable, rightSide.comparable), ignore.regexes);
  }, [bothLoaded, engine, leftSide, rightSide, ignore]);

  const structuredSummary = useMemo(() => summarizeDiff(structuredRows), [structuredRows]);
  const visibleStructuredRows = onlyDiffs ? structuredRows.filter((r) => r.status !== "both") : structuredRows;
  const { lignes: structuredLignes, sort: structuredSort, trier: structuredTrier } = useTableSort(visibleStructuredRows, {
    key: (r) => r.label,
  });

  /*
   * La mise en forme ne peut être ignorée que si les DEUX côtés sont du JSON : normaliser un seul
   * côté comparerait une forme canonique à un texte brut, et toutes les lignes différeraient. Les
   * interrupteurs restent alors visibles mais inactifs, avec la raison en info-bulle.
   */
  const formattingApplicable = bothStructured;
  const textOptions = useMemo(
    () => ({
      ignoreFormatting: ignoreFormatting && formattingApplicable,
      ignoreKeyOrder: ignoreKeyOrder && ignoreFormatting && formattingApplicable,
    }),
    [ignoreFormatting, ignoreKeyOrder, formattingApplicable]
  );
  const textDiff = useMemo(() => {
    if (!bothLoaded || engine !== "text") return null;
    const leftText = toDiffText(leftSide, textOptions);
    const rightText = toDiffText(rightSide, textOptions);
    return { leftText, rightText, rows: diffSideBySideIgnoring(leftText, rightText, ignore.regexes) };
  }, [bothLoaded, engine, leftSide, rightSide, textOptions, ignore]);
  const textSummary = useMemo(() => summarizeSideBySide(textDiff?.rows ?? []), [textDiff]);

  const reportContent =
    engine === "structured" ? buildStructuredReport(structuredRows) : buildTextReport(textDiff?.rows ?? []);

  return (
    <div className="flex h-full flex-col gap-4">
      <PageHeader title={t("toolbox.compare.title")} description={t("toolbox.compare.description")} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={!sourcesCollapsed}
            onClick={() => setSourcesCollapsed((c) => !c)}
          >
            {sourcesCollapsed ? <ChevronRight /> : <ChevronDown />}
            {sourcesCollapsed ? t("toolbox.compare.sources.show") : t("toolbox.compare.sources.hide")}
          </Button>
          {sourcesCollapsed && (
            <span className="min-w-0 truncate text-sm text-muted-foreground">
              {t("toolbox.compare.sources.summary", {
                left: leftSide?.label || t("toolbox.compare.sources.notLoaded"),
                right: rightSide?.label || t("toolbox.compare.sources.notLoaded"),
              })}
            </span>
          )}
        </div>
        <label className="flex items-center gap-2 text-sm" title={t("toolbox.compare.sameObject.hint")}>
          <Switch checked={sameObject} onCheckedChange={toggleSameObject} />
          {t("toolbox.compare.sameObject.label")}
        </label>
      </div>

      {/* Masqué plutôt que démonté : chaque côté garde sa saisie et son résultat. */}
      <div className={cn("space-y-4", sourcesCollapsed && "hidden")}>
        {sameObject && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("toolbox.compare.sameObject.title")}</CardTitle>
            </CardHeader>
            <CardContent>
              <ApiTargetPicker onChange={setSharedTarget} />
            </CardContent>
          </Card>
        )}
        <div key={sameObject ? "same" : "free"} className="grid gap-4 lg:grid-cols-2">
          <CompareSourcePanel
            title={t("toolbox.compare.leftTitle")}
            sideLabel={t("toolbox.compare.leftTitle")}
            target={sameObject ? sharedTarget : undefined}
            onChange={(s) => loadSide(s, setLeftSide, rightSide)}
          />
          <CompareSourcePanel
            title={t("toolbox.compare.rightTitle")}
            sideLabel={t("toolbox.compare.rightTitle")}
            target={sameObject ? sharedTarget : undefined}
            onChange={(s) => loadSide(s, setRightSide, leftSide)}
          />
        </div>
      </div>

      {bothLoaded && (
        /* `min-h-96` : la carte occupe la hauteur restante, et défile en interne. Sans plancher,
           une fenêtre étroite — où les deux sources s'empilent — ne lui en laissait aucune, et le
           diff s'écrasait à une bande vide sous les zones de saisie. */
        <Card className="flex min-h-96 flex-1 flex-col">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4">
            <CardTitle className="text-base">{t("toolbox.compare.diff.title")}</CardTitle>
            <div className="flex flex-wrap items-center gap-4">
              <Tabs value={engine} onValueChange={(v) => setManualEngine(v as Engine)}>
                <TabsList>
                  <TabsTrigger value="structured" disabled={!bothStructured}>
                    {t("toolbox.compare.engine.structured")}
                  </TabsTrigger>
                  <TabsTrigger value="text">{t("toolbox.compare.engine.text")}</TabsTrigger>
                </TabsList>
              </Tabs>
              {engine === "structured" && (
                <div className="flex items-center gap-2 text-xs">
                  <Badge variant="destructive">{t("toolbox.compare.summary.different", { count: structuredSummary.different })}</Badge>
                  <Badge variant="outline">{t("toolbox.compare.summary.onlyLeft", { count: structuredSummary.onlyLeft })}</Badge>
                  <Badge variant="outline">{t("toolbox.compare.summary.onlyRight", { count: structuredSummary.onlyRight })}</Badge>
                  <Badge variant="secondary">{t("toolbox.compare.summary.both", { count: structuredSummary.both })}</Badge>
                </div>
              )}
              {engine === "text" && (
                <div className="flex items-center gap-2 text-xs">
                  <Badge variant="secondary">{t("toolbox.compare.summary.equalLines", { count: textSummary.equal })}</Badge>
                  <Badge variant="destructive">{t("toolbox.compare.summary.removedLines", { count: textSummary.removed })}</Badge>
                  <Badge className="border-transparent bg-success/15 text-success">
                    {t("toolbox.compare.summary.addedLines", { count: textSummary.added })}
                  </Badge>
                </div>
              )}
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={onlyDiffs} onCheckedChange={setOnlyDiffs} />
                {t("toolbox.compare.diff.onlyDiffs")}
              </label>
              {engine === "text" && (
                <>
                  <label
                    className={cn("flex items-center gap-2 text-sm", !formattingApplicable && "text-muted-foreground")}
                    title={formattingApplicable ? undefined : t("toolbox.compare.diff.ignoreFormattingUnavailable")}
                  >
                    <Switch
                      checked={ignoreFormatting && formattingApplicable}
                      disabled={!formattingApplicable}
                      onCheckedChange={setIgnoreFormatting}
                    />
                    {t("toolbox.compare.diff.ignoreFormatting")}
                  </label>
                  <label
                    className={cn(
                      "flex items-center gap-2 text-sm",
                      !textOptions.ignoreFormatting && "text-muted-foreground"
                    )}
                    title={textOptions.ignoreFormatting ? undefined : t("toolbox.compare.diff.ignoreKeyOrderUnavailable")}
                  >
                    <Switch
                      checked={textOptions.ignoreKeyOrder}
                      disabled={!textOptions.ignoreFormatting}
                      onCheckedChange={setIgnoreKeyOrder}
                    />
                    {t("toolbox.compare.diff.ignoreKeyOrder")}
                  </label>
                </>
              )}
            </div>
            <label className="flex basis-full flex-col gap-1 text-sm">
              {t("toolbox.compare.diff.ignorePatterns")}
              <Textarea
                value={ignoreSource}
                onChange={(e) => setIgnoreSource(e.target.value)}
                placeholder={t("toolbox.compare.diff.ignorePatternsPlaceholder")}
                rows={2}
                spellCheck={false}
                className="font-mono text-xs"
              />
              {ignore.invalid.length > 0 && (
                <span className="text-xs text-destructive">
                  {t("toolbox.compare.diff.ignorePatternsInvalid", { patterns: ignore.invalid.join(", ") })}
                </span>
              )}
            </label>
          </CardHeader>
          <CardContent className="min-h-0 flex-1 overflow-y-auto">
            {engine === "structured" ? (
              <Table className="table-fixed">
                <TableHeader>
                  <TableRow>
                    <SortableTableHead sortKey="key" sort={structuredSort} onSort={structuredTrier} className="w-1/4">
                      {t("toolbox.compare.table.key")}
                    </SortableTableHead>
                    <TableHead className="w-2/5">{t("toolbox.compare.table.left")}</TableHead>
                    <TableHead className="w-2/5">{t("toolbox.compare.table.right")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleStructuredRows.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={3} className="py-8 text-center text-muted-foreground">
                        {onlyDiffs ? t("toolbox.compare.diff.noDiffs") : t("toolbox.compare.diff.emptyResult")}
                      </TableCell>
                    </TableRow>
                  )}
                  {structuredLignes.map((row) => (
                    <TableRow key={row.key} className={cn(row.status === "different" && "bg-destructive/5")}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Badge variant={STATUS_BADGE[row.status]}>{t(`toolbox.compare.status.${row.status}`)}</Badge>
                          <span className="text-sm font-medium">{row.label}</span>
                        </div>
                      </TableCell>
                      <TableCell className={cn(row.status === "onlyRight" && "opacity-40")}>
                        <CellValue value={row.left} />
                      </TableCell>
                      <TableCell className={cn(row.status === "onlyLeft" && "opacity-40")}>
                        <CellValue value={row.right} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              textDiff && (
                <SideBySideDiff
                  rows={textDiff.rows}
                  onlyDiffs={onlyDiffs}
                  leftText={textDiff.leftText}
                  rightText={textDiff.rightText}
                />
              )
            )}

            <div className="mt-4">
              <OutputPanel content={reportContent} filename="comparaison.txt" mimeType="text/plain;charset=utf-8" previewInModal />
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
