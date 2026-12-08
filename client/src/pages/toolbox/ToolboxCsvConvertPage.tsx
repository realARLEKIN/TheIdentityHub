import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { PageHeader } from "@/components/PageHeader";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataInputPanel, detectFormat, type ToolboxFormat } from "./components/DataInputPanel";
import { JsonPathField } from "./components/JsonPathField";
import { OutputPanel } from "./components/OutputPanel";
import { flattenRows } from "@/lib/toolbox/flatten";
import { buildCsv, sanitizeRowsControlChars, type CsvOptions } from "@/lib/toolbox/csv";
import { evaluateJsonPath } from "@/lib/toolbox/jsonPath";
import { findRepeatedArrayPaths, getByDottedPath, parseXmlToObject } from "@/lib/toolbox/xml";

const PREVIEW_ROWS = 20;

export function ToolboxCsvConvertPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.explore") }, { label: t("nav.toolbox"), href: "/toolbox" }, { label: t("toolbox.csv.title") }]);

  const [source, setSource] = useState("");
  const [formatOverride, setFormatOverride] = useState<ToolboxFormat | "auto">("auto");
  const [jsonPath, setJsonPath] = useState("");
  const [xmlRowPath, setXmlRowPath] = useState("");
  const [delimiter, setDelimiter] = useState<CsvOptions["delimiter"]>(";");
  const [bom, setBom] = useState(true);
  const [quoteAll, setQuoteAll] = useState(false);
  const [escapeControlChars, setEscapeControlChars] = useState(true);

  const format = formatOverride === "auto" ? detectFormat(source) : formatOverride;

  // Racine JSON (objet parsé) ou objet XML (via fast-xml-parser en mode "normal", cf. xml.ts) —
  // recalculé à chaque changement de source, indépendamment du choix de nœud/chemin.
  const parsedRoot = useMemo(() => {
    if (!source.trim() || !format || format === "csv") return null;
    try {
      return format === "json" ? JSON.parse(source) : parseXmlToObject(source);
    } catch (err) {
      return { __error: err instanceof Error ? err.message : String(err) };
    }
  }, [source, format]);

  const parseError =
    parsedRoot && typeof parsedRoot === "object" && parsedRoot !== null && "__error" in parsedRoot
      ? String((parsedRoot as { __error: string }).__error)
      : null;

  const xmlCandidates = useMemo(() => {
    if (format !== "xml" || !parsedRoot || parseError) return [];
    return [...new Set(findRepeatedArrayPaths(parsedRoot))];
  }, [format, parsedRoot, parseError]);

  useEffect(() => {
    if (format === "xml" && !xmlRowPath && xmlCandidates.length > 0) setXmlRowPath(xmlCandidates[0]);
  }, [format, xmlCandidates, xmlRowPath]);

  const rows: unknown[] | null = useMemo(() => {
    if (!parsedRoot || parseError) return null;
    if (format === "json") {
      if (Array.isArray(parsedRoot)) return parsedRoot;
      if (!jsonPath.trim()) return null;
      const result = evaluateJsonPath(parsedRoot, jsonPath);
      if (!result.ok) return null;
      const first = result.matches[0];
      return Array.isArray(first) ? first : null;
    }
    if (format === "xml") {
      if (!xmlRowPath) return null;
      const value = getByDottedPath(parsedRoot, xmlRowPath);
      return Array.isArray(value) ? value : value !== undefined ? [value] : null;
    }
    return null;
  }, [parsedRoot, parseError, format, jsonPath, xmlRowPath]);

  const flattened = useMemo(() => (rows ? flattenRows(rows) : null), [rows]);

  // Les vrais caractères de contrôle (saut de ligne, tabulation) survivant dans une valeur — par
  // ex. un `\n` JSON décodé en vrai retour à la ligne — sont échappés en séquence littérale avant
  // export : un CSV valide au sens RFC 4180 mais avec des lignes physiques imprévues casse de
  // nombreux lecteurs naïfs en aval. Appliqué une seule fois, réutilisé pour l'aperçu et l'export
  // afin que les deux restent cohérents.
  const csvRows = useMemo(() => {
    if (!flattened) return null;
    return escapeControlChars ? sanitizeRowsControlChars(flattened.rows) : flattened.rows;
  }, [flattened, escapeControlChars]);

  const csv = useMemo(() => {
    if (!flattened || !csvRows) return "";
    return buildCsv(flattened.columns, csvRows, { delimiter, bom, quoteAll });
  }, [flattened, csvRows, delimiter, bom, quoteAll]);

  return (
    <div className="space-y-4">
      <PageHeader title={t("toolbox.csv.title")} description={t("toolbox.csv.description")} />

      <Card>
        <CardContent className="space-y-4 pt-6">
          <DataInputPanel
            accept={[".json", ".xml", ".txt"]}
            onChange={(content) => {
              setSource(content);
              setJsonPath("");
              setXmlRowPath("");
            }}
          />

          <div className="space-y-1">
            <Label className="text-xs">{t("toolbox.format.formatLabel")}</Label>
            <SearchableSelect aria-label={t("toolbox.format.formatLabel")}
              value={formatOverride}
              onValueChange={(v) => setFormatOverride(v as ToolboxFormat | "auto")}
              className="w-48"
              options={[
                { value: "auto", label: t("toolbox.format.formatAuto", { detected: format ?? "—" }) },
                { value: "json", label: "JSON" },
                { value: "xml", label: "XML" },
              ]}
            />
          </div>

          {parseError && <p className="text-xs text-destructive">{parseError}</p>}

          {!parseError && format === "json" && parsedRoot && !Array.isArray(parsedRoot) && (
            <div className="space-y-1">
              <Label className="text-xs">{t("toolbox.csv.jsonArrayPathLabel")}</Label>
              <JsonPathField json={parsedRoot} value={jsonPath} onChange={setJsonPath} placeholder="$.data.items" />
            </div>
          )}

          {!parseError && format === "xml" && (
            <div className="space-y-1">
              <Label className="text-xs">{t("toolbox.csv.xmlRowNodeLabel")}</Label>
              {xmlCandidates.length > 0 ? (
                <SearchableSelect aria-label={t("toolbox.csv.xmlRowNodeLabel")}
                  value={xmlRowPath}
                  onValueChange={setXmlRowPath}
                  className="w-full"
                  options={xmlCandidates.map((p) => ({ value: p, label: p }))}
                />
              ) : (
                <p className="text-xs text-muted-foreground">{t("toolbox.csv.xmlNoRepeatedTag")}</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {flattened && (
        <>
          <Card>
            <CardContent className="space-y-4 pt-6">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label className="text-xs">{t("toolbox.csv.delimiterLabel")}</Label>
                  <SearchableSelect aria-label={t("toolbox.csv.delimiterLabel")}
                    className="w-full"
                    value={delimiter}
                    onValueChange={(v) => setDelimiter(v as CsvOptions["delimiter"])}
                    options={[
                      { value: ";", label: t("toolbox.csv.delimiterSemicolon") },
                      { value: ",", label: t("toolbox.csv.delimiterComma") },
                    ]}
                  />
                </div>
                <div className="flex items-end gap-2 pb-1.5">
                  <Checkbox id="bom" checked={bom} onCheckedChange={(c) => setBom(c === true)} />
                  <Label htmlFor="bom" className="text-sm font-normal">
                    {t("toolbox.csv.bomLabel")}
                  </Label>
                </div>
                <div className="flex items-end gap-2 pb-1.5">
                  <Checkbox id="quoteAll" checked={quoteAll} onCheckedChange={(c) => setQuoteAll(c === true)} />
                  <Label htmlFor="quoteAll" className="text-sm font-normal">
                    {t("toolbox.csv.quoteAllLabel")}
                  </Label>
                </div>
              </div>

              <div className="flex items-start gap-2">
                <Checkbox
                  id="escapeControlChars"
                  checked={escapeControlChars}
                  onCheckedChange={(c) => setEscapeControlChars(c === true)}
                  className="mt-0.5"
                />
                <div>
                  <Label htmlFor="escapeControlChars" className="text-sm font-normal">
                    {t("toolbox.csv.escapeControlCharsLabel")}
                  </Label>
                  <p className="text-xs text-muted-foreground">{t("toolbox.csv.escapeControlCharsHint")}</p>
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">
                  {t("toolbox.csv.previewHint", { shown: Math.min(PREVIEW_ROWS, flattened.rows.length), total: flattened.rows.length })}
                </p>
                <div className="max-h-80 overflow-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {flattened.columns.map((c) => (
                          <TableHead key={c} className="whitespace-nowrap">
                            {c}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(csvRows ?? []).slice(0, PREVIEW_ROWS).map((row, i) => (
                        <TableRow key={i}>
                          {flattened.columns.map((c) => (
                            <TableCell key={c} className="whitespace-nowrap text-xs">
                              {row[c]}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            </CardContent>
          </Card>

          <OutputPanel content={csv} filename="conversion.csv" mimeType="text/csv;charset=utf-8" />
        </>
      )}
    </div>
  );
}
