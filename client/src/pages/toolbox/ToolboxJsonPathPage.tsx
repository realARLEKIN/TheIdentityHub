import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Plus } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DataInputPanel } from "./components/DataInputPanel";
import { JsonPathField } from "./components/JsonPathField";

export function ToolboxJsonPathPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.toolbox"), href: "/toolbox" }, { label: t("toolbox.jsonPath.title") }]);

  const [source, setSource] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [expressions, setExpressions] = useState<string[]>([""]);

  const json = useMemo(() => {
    if (!source.trim()) {
      setParseError(null);
      return null;
    }
    try {
      const parsed = JSON.parse(source);
      setParseError(null);
      return parsed;
    } catch (err) {
      setParseError(err instanceof Error ? err.message : String(err));
      return null;
    }
  }, [source]);

  function updateExpression(index: number, value: string) {
    setExpressions((prev) => prev.map((e, i) => (i === index ? value : e)));
  }

  function removeExpression(index: number) {
    setExpressions((prev) => prev.filter((_, i) => i !== index));
  }

  return (
    <div className="space-y-4">
      <PageHeader title={t("toolbox.jsonPath.title")} description={t("toolbox.jsonPath.description")} />

      {/* Bandeau permanent : ce testeur utilise JSONPath standard, différent du chemin pointillé
          simple du catalogue d'appels API (`data.access_token`) — les deux langages ne sont PAS
          interchangeables. Voir PLAN-toolbox.md §0. */}
      <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        <p>{t("toolbox.jsonPath.warningBanner")}</p>
      </div>

      {/* Les clés contenant un point (ex. "a.b") sont déjà gérées nativement par jsonpath-plus via
          la notation crochet + guillemets — pas de moteur alternatif nécessaire, juste un exemple. */}
      <p className="text-xs text-muted-foreground">{t("toolbox.jsonPath.dottedKeyHint")}</p>

      <Card>
        <CardContent className="pt-6">
          <DataInputPanel
            accept={[".json", ".txt"]}
            onChange={(content) => setSource(content)}
            placeholder={t("toolbox.jsonPath.pastePlaceholder")}
          />
          {parseError && <p className="mt-2 text-xs text-destructive">{t("toolbox.jsonPath.invalidJson", { message: parseError })}</p>}
        </CardContent>
      </Card>

      <div className="space-y-2">
        {expressions.map((expr, index) => (
          <JsonPathField
            key={index}
            json={json}
            value={expr}
            onChange={(v) => updateExpression(index, v)}
            onRemove={expressions.length > 1 ? () => removeExpression(index) : undefined}
          />
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => setExpressions((prev) => [...prev, ""])}>
          <Plus /> {t("toolbox.jsonPath.addExpression")}
        </Button>
      </div>
    </div>
  );
}
