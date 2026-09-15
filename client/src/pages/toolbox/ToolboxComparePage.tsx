import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { SortableTableHead, useTableSort } from "@/components/SortableTableHead";
import { cn } from "@/lib/utils";
import { diffExtracted, summarizeDiff, type DiffRow, type DiffStatus } from "@/lib/capabilityDiff";
import { diffLines, toDiffText } from "@/lib/toolbox/textDiff";
import { isStructuredComparable, type CompareSideState } from "@/lib/toolbox/compareSource";
import { CompareSourcePanel } from "@/pages/toolbox/components/CompareSourcePanel";
import { OutputPanel } from "@/pages/toolbox/components/OutputPanel";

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

function buildTextReport(lines: ReturnType<typeof diffLines>): string {
  const prefix = { equal: "  ", added: "+ ", removed: "- " } as const;
  return lines.map((l) => `${prefix[l.type]}${l.text}`).join("\n");
}

export function ToolboxComparePage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.toolbox"), href: "/toolbox" }, { label: t("toolbox.compare.title") }]);

  const [leftSide, setLeftSide] = useState<CompareSideState | null>(null);
  const [rightSide, setRightSide] = useState<CompareSideState | null>(null);
  const [manualEngine, setManualEngine] = useState<Engine | null>(null);
  const [onlyDiffs, setOnlyDiffs] = useState(true);

  const bothLoaded = !!leftSide && !!rightSide;
  const bothStructured = bothLoaded && isStructuredComparable(leftSide.comparable) && isStructuredComparable(rightSide.comparable);
  const engine: Engine = manualEngine ?? (bothStructured ? "structured" : "text");

  // Une nouvelle donnée d'un côté rend l'override manuel obsolète : on repart de la détection auto.
  useEffect(() => {
    setManualEngine(null);
  }, [leftSide, rightSide]);

  const structuredRows = useMemo<DiffRow[]>(() => {
    if (!bothLoaded || engine !== "structured") return [];
    return diffExtracted(leftSide.comparable, rightSide.comparable);
  }, [bothLoaded, engine, leftSide, rightSide]);

  const structuredSummary = useMemo(() => summarizeDiff(structuredRows), [structuredRows]);
  const visibleStructuredRows = onlyDiffs ? structuredRows.filter((r) => r.status !== "both") : structuredRows;
  const { lignes: structuredLignes, sort: structuredSort, trier: structuredTrier } = useTableSort(visibleStructuredRows, {
    cle: (r) => r.label,
  });

  const textLines = useMemo(() => {
    if (!bothLoaded || engine !== "text") return [];
    return diffLines(toDiffText(leftSide), toDiffText(rightSide));
  }, [bothLoaded, engine, leftSide, rightSide]);
  const visibleTextLines = onlyDiffs ? textLines.filter((l) => l.type !== "equal") : textLines;

  const reportContent = engine === "structured" ? buildStructuredReport(structuredRows) : buildTextReport(textLines);

  return (
    <div className="flex h-full flex-col gap-4">
      <PageHeader title={t("toolbox.compare.title")} description={t("toolbox.compare.description")} />

      <div className="grid gap-4 lg:grid-cols-2">
        <CompareSourcePanel title={t("toolbox.compare.leftTitle")} sideLabel={t("toolbox.compare.leftTitle")} onChange={setLeftSide} />
        <CompareSourcePanel title={t("toolbox.compare.rightTitle")} sideLabel={t("toolbox.compare.rightTitle")} onChange={setRightSide} />
      </div>

      {bothLoaded && (
        <Card className="flex min-h-0 flex-1 flex-col">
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
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={onlyDiffs} onCheckedChange={setOnlyDiffs} />
                {t("toolbox.compare.diff.onlyDiffs")}
              </label>
            </div>
          </CardHeader>
          <CardContent className="min-h-0 flex-1 overflow-y-auto">
            {engine === "structured" ? (
              <Table className="table-fixed">
                <TableHeader>
                  <TableRow>
                    <SortableTableHead cle="cle" sort={structuredSort} onSort={structuredTrier} className="w-1/4">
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
              <pre className="overflow-auto rounded-md border bg-muted/30 p-3 font-mono text-xs">
                {visibleTextLines.length === 0 ? (
                  <span className="text-muted-foreground">
                    {onlyDiffs ? t("toolbox.compare.diff.noDiffs") : t("toolbox.compare.diff.emptyResult")}
                  </span>
                ) : (
                  visibleTextLines.map((line, i) => (
                    <div
                      key={i}
                      className={cn(
                        "whitespace-pre-wrap break-all",
                        line.type === "added" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
                        line.type === "removed" && "bg-red-500/10 text-red-700 dark:text-red-400"
                      )}
                    >
                      {line.type === "added" ? "+ " : line.type === "removed" ? "- " : "  "}
                      {line.text}
                    </div>
                  ))
                )}
              </pre>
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
