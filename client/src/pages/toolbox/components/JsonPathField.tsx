import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Check, Copy, Trash2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { evaluateJsonPath, valueType } from "@/lib/toolbox/jsonPath";

const DEBOUNCE_MS = 200;
const PREVIEW_LIMIT = 4;

/** Représentation JSON compacte pour l'aperçu, sans planter sur des valeurs circulaires improbables. */
function stringifyValue(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * Une ligne d'expression JSONPath : saisie + évaluation en direct (debounce) contre un JSON donné.
 * Partagé entre le testeur de chemin (Lot D, liste de lignes) et le convertisseur CSV (Lot C,
 * sélection du tableau à aplatir) — voir docs/archive/PLAN-toolbox.md §Ordre de livraison.
 */
export function JsonPathField({
  json,
  value,
  onChange,
  onRemove,
  placeholder,
}: {
  json: unknown;
  value: string;
  onChange: (path: string) => void;
  onRemove?: () => void;
  placeholder?: string;
}) {
  const { t } = useTranslation();
  const [showAll, setShowAll] = useState(false);
  const [result, setResult] = useState<ReturnType<typeof evaluateJsonPath> | null>(null);

  useEffect(() => {
    setShowAll(false);
    const handle = setTimeout(() => {
      setResult(value.trim() ? evaluateJsonPath(json, value) : null);
    }, DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [json, value]);

  async function copyExpression() {
    await navigator.clipboard.writeText(value);
    toast.success(t("toolbox.jsonPath.expressionCopied"));
  }

  async function copyResult() {
    if (!result?.ok) return;
    await navigator.clipboard.writeText(JSON.stringify(result.matches, null, 2));
    toast.success(t("toolbox.jsonPath.resultCopied"));
  }

  const matches = result?.ok ? result.matches : [];
  const visible = showAll ? matches : matches.slice(0, PREVIEW_LIMIT);

  return (
    <div className="space-y-1.5 rounded-md border p-2.5">
      <div className="flex items-center gap-2">
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder ?? "$.a.b[0]"}
          className="min-w-0 flex-1 font-mono"
        />
        <Button type="button" variant="ghost" size="icon" onClick={copyExpression} title={t("toolbox.jsonPath.copyExpression")}>
          <Copy />
        </Button>
        {onRemove && (
          <Button type="button" variant="ghost" size="icon" onClick={onRemove} aria-label={t("a11y.removeExpression")} title={t("a11y.removeExpression")}>
            <Trash2 />
          </Button>
        )}
      </div>

      {result && (
        <div className="space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {!result.ok ? (
              <Badge variant="destructive">
                <X /> {t("toolbox.jsonPath.syntaxError")}
              </Badge>
            ) : result.matches.length === 0 ? (
              <Badge variant="outline">{t("toolbox.jsonPath.noMatch")}</Badge>
            ) : (
              <Badge variant="secondary">
                <Check /> {t("toolbox.jsonPath.matchCount", { count: result.matches.length })}
              </Badge>
            )}
            {result.ok && result.matches.length > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={copyResult} className="h-6 px-1.5">
                {t("toolbox.jsonPath.copyResult")}
              </Button>
            )}
          </div>

          {!result.ok && <p className="text-destructive">{result.message}</p>}

          {result.ok && visible.length > 0 && (
            <ul className="space-y-1">
              {visible.map((match, i) => (
                <li key={i} className="flex items-start gap-2 rounded bg-muted/40 px-2 py-1 font-mono">
                  <Badge variant="outline" className="shrink-0 text-[11px]">
                    {valueType(match)}
                  </Badge>
                  <span className="min-w-0 flex-1 truncate">{stringifyValue(match)}</span>
                </li>
              ))}
            </ul>
          )}
          {result.ok && matches.length > PREVIEW_LIMIT && !showAll && (
            <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setShowAll(true)}>
              {t("toolbox.jsonPath.seeAll", { count: matches.length })}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
