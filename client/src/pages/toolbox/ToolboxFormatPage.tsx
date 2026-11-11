import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, ShieldCheck, Wand2, XCircle } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { PageHeader } from "@/components/PageHeader";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent } from "@/components/ui/card";
import { DataInputPanel, detectFormat, type ToolboxFormat } from "./components/DataInputPanel";
import { OutputPanel } from "./components/OutputPanel";
import { formatJson } from "@/lib/toolbox/jsonFormat";
import { formatXml, minifyXml } from "@/lib/toolbox/xml";
import { autoFixJson, detectJsonIssues, type JsonIssue } from "@/lib/toolbox/jsonIssues";

type FormatChoice = "auto" | "json" | "xml";

/**
 * La validation réutilise EXACTEMENT le même parseur que le formatage (`formatJson`/`formatXml`) :
 * un document est valide si et seulement si il se parse sans erreur selon les règles standard du
 * format (JSON.parse, XMLValidator de fast-xml-parser) — pas une notion distincte à maintenir.
 * Séparée du résultat de formatage (`RunResult`) parce que l'affichage diffère fondamentalement :
 * un verdict unique (valide/invalide), pas un document transformé à copier/télécharger.
 *
 * `issues` (JSON uniquement) complète l'erreur `JSON.parse` (qui s'arrête à la première syntaxe
 * invalide) par un scan heuristique de tout le document — cf. `detectJsonIssues`.
 */
type RunResult =
  | { kind: "format"; ok: true; value: string }
  | { kind: "format"; ok: false; message: string }
  | { kind: "validate"; valid: true }
  | { kind: "validate"; valid: false; message: string; issues?: JsonIssue[] }
  | { kind: "autofix"; ok: true; value: string }
  | { kind: "autofix"; ok: false; message: string };

export function ToolboxFormatPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.toolbox"), href: "/toolbox" }, { label: t("toolbox.format.title") }]);

  const [source, setSource] = useState("");
  const [sourceName, setSourceName] = useState<string | undefined>();
  const [formatChoice, setFormatChoice] = useState<FormatChoice>("auto");
  const [indent, setIndent] = useState("2");
  const [sortKeys, setSortKeys] = useState(false);
  const [minify, setMinify] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);

  const effectiveFormat: ToolboxFormat | null = formatChoice === "auto" ? detectFormat(source) : formatChoice;

  function onRun() {
    if (!source.trim() || !effectiveFormat) {
      setResult({ kind: "format", ok: false, message: t("toolbox.format.noFormatDetected") });
      return;
    }
    const indentValue = indent === "tab" ? "\t" : " ".repeat(Number(indent));
    if (effectiveFormat === "json") {
      setResult({ kind: "format", ...formatJson(source, { indent: indentValue, sortKeys, minify }) });
    } else if (effectiveFormat === "xml") {
      setResult({ kind: "format", ...(minify ? minifyXml(source) : formatXml(source, { indent: indentValue })) });
    } else {
      setResult({ kind: "format", ok: false, message: t("toolbox.format.csvNotSupported") });
    }
  }

  /**
   * Validation « standardisée » : conforme aux règles du format lui-même (JSON.parse pour JSON,
   * XMLValidator — bien-formation XML : balises fermées, imbrication correcte, attributs
   * uniques… — pour XML), pas une notion métier propre à cet outil.
   */
  function onValidate() {
    if (!source.trim() || !effectiveFormat) {
      setResult({ kind: "validate", valid: false, message: t("toolbox.format.noFormatDetected") });
      return;
    }
    if (effectiveFormat === "csv") {
      setResult({ kind: "validate", valid: false, message: t("toolbox.format.csvNotSupported") });
      return;
    }
    const check = effectiveFormat === "json" ? formatJson(source, { indent: " ", sortKeys: false, minify: true }) : formatXml(source, { indent: " " });
    if (check.ok) {
      setResult({ kind: "validate", valid: true });
      return;
    }
    const issues = effectiveFormat === "json" ? detectJsonIssues(source) : undefined;
    setResult({ kind: "validate", valid: false, message: check.message, issues });
  }

  /**
   * Correction automatique (JSON uniquement — `jsonrepair` n'a pas d'équivalent XML léger, et une
   * réparation XML fiable nécessiterait un vrai analyseur tolérant aux erreurs, hors de portée
   * ici). Remplace le contenu source par le document corrigé + reformaté : l'utilisateur reste
   * responsable de vérifier que la correction reflète bien son intention avant de l'utiliser.
   */
  function onAutoFix() {
    if (effectiveFormat !== "json") return;
    const indentValue = indent === "tab" ? "\t" : " ".repeat(Number(indent));
    const fixed = autoFixJson(source, { indent: indentValue });
    if (fixed.ok) {
      setSource(fixed.value);
      setResult({ kind: "autofix", ok: true, value: fixed.value });
    } else {
      setResult({ kind: "autofix", ok: false, message: fixed.message });
    }
  }

  const outputFilename = useMemo(() => {
    const ext = effectiveFormat === "xml" ? "xml" : "json";
    const base = sourceName?.replace(/\.[^.]+$/, "") || (minify ? "minifie" : "formate");
    return `${base}.${ext}`;
  }, [effectiveFormat, sourceName, minify]);

  const hasResult = result !== null;

  return (
    <div className="space-y-4">
      <PageHeader title={t("toolbox.format.title")} description={t("toolbox.format.description")} />

      {/* Pleine largeur : entrée + options à gauche, résultat à droite sur grand écran — évite
          d'empiler le document formaté sous un long formulaire d'options. */}
      <div className={hasResult ? "grid gap-4 xl:grid-cols-2 xl:items-start" : "grid gap-4"}>
        <Card>
          <CardContent className="space-y-4 pt-6">
            <DataInputPanel
              accept={[".json", ".xml", ".txt"]}
              value={source}
              onChange={(content, name) => {
                setSource(content);
                setSourceName(name);
                setResult(null);
              }}
            />

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label className="text-xs">{t("toolbox.format.formatLabel")}</Label>
                <SearchableSelect aria-label={t("toolbox.format.formatLabel")}
                  className="w-full"
                  value={formatChoice}
                  onValueChange={(v) => setFormatChoice(v as FormatChoice)}
                  options={[
                    { value: "auto", label: t("toolbox.format.formatAuto", { detected: effectiveFormat ?? "—" }) },
                    { value: "json", label: "JSON" },
                    { value: "xml", label: "XML" },
                  ]}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{t("toolbox.format.indentLabel")}</Label>
                <SearchableSelect aria-label={t("toolbox.format.indentLabel")}
                  className="w-full"
                  value={indent}
                  onValueChange={setIndent}
                  disabled={minify}
                  options={[
                    { value: "2", label: t("toolbox.format.indentSpaces", { count: 2 }) },
                    { value: "4", label: t("toolbox.format.indentSpaces", { count: 4 }) },
                    { value: "tab", label: t("toolbox.format.indentTab") },
                  ]}
                />
              </div>
              <div className="flex items-end gap-2 pb-1.5">
                <Checkbox
                  id="minify"
                  checked={minify}
                  onCheckedChange={(checked) => setMinify(checked === true)}
                />
                <Label htmlFor="minify" className="text-sm font-normal">
                  {t("toolbox.format.minify")}
                </Label>
              </div>
              {effectiveFormat === "json" && (
                <div className="flex items-end gap-2 pb-1.5">
                  <Checkbox
                    id="sortKeys"
                    checked={sortKeys}
                    onCheckedChange={(checked) => setSortKeys(checked === true)}
                    disabled={minify}
                  />
                  <Label htmlFor="sortKeys" className="text-sm font-normal">
                    {t("toolbox.format.sortKeys")}
                  </Label>
                </div>
              )}
            </div>

            <div className="flex gap-2">
              <Button type="button" onClick={onRun} disabled={!source.trim()}>
                {minify ? t("toolbox.format.runMinify") : t("toolbox.format.runFormat")}
              </Button>
              <Button type="button" variant="outline" onClick={onValidate} disabled={!source.trim()}>
                <ShieldCheck /> {t("toolbox.format.validate")}
              </Button>
              {effectiveFormat === "json" && (
                <Button type="button" variant="outline" onClick={onAutoFix} disabled={!source.trim()}>
                  <Wand2 /> {t("toolbox.format.autoFix")}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        {hasResult && (
          <div className="space-y-3">
            {result?.kind === "validate" &&
              (result.valid ? (
                <div className="flex items-center gap-2 rounded-md border border-green-300 bg-green-50 p-3 text-sm text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-300">
                  <CheckCircle2 className="size-4 shrink-0" />
                  {t("toolbox.format.validDocument", { format: (effectiveFormat ?? "").toUpperCase() })}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                    <XCircle className="mt-0.5 size-4 shrink-0" />
                    <span>{t("toolbox.format.invalidDocument", { format: (effectiveFormat ?? "").toUpperCase(), message: result.message })}</span>
                  </div>
                  {result.issues && result.issues.length > 0 && (
                    <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      <p className="font-medium">{t("toolbox.format.otherIssuesDetected")}</p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-5">
                        {result.issues.map((issue, i) => (
                          <li key={i}>
                            {t("toolbox.format.issueAt", { line: issue.line, column: issue.column })} — {issue.message}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ))}

            {result?.kind === "autofix" &&
              (result.ok ? (
                <div className="flex items-start gap-2 rounded-md border border-green-300 bg-green-50 p-3 text-sm text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-300">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                  <span>{t("toolbox.format.autoFixSuccess")}</span>
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                  <XCircle className="mt-0.5 size-4 shrink-0" />
                  <span>{t("toolbox.format.autoFixFailure", { message: result.message })}</span>
                </div>
              ))}

            {result?.kind === "autofix" && result.ok && (
              <OutputPanel content={result.value} filename={outputFilename} mimeType="text/plain;charset=utf-8" />
            )}

            {result?.kind === "format" && !result.ok && <p className="text-sm text-destructive">{result.message}</p>}
            {result?.kind === "format" && result.ok && (
              <OutputPanel content={result.value} filename={outputFilename} mimeType="text/plain;charset=utf-8" />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
