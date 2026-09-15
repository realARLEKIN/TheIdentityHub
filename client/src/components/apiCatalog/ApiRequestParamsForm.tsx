import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { ApiRequestParam } from "@/lib/types";

/**
 * Formulaire de paramètres déclarés d'une requête (`ApiRequestParam[]`) — extrait de
 * `RequestRunner.tsx` (Lot G du plan Toolbox) pour être réutilisé tel quel par le panneau
 * « Appel API » du comparateur générique (`ApiCompareSource.tsx`), qui a besoin exactement du
 * même formulaire. Un seul endroit où ce rendu est écrit plutôt que deux copies qui divergeraient.
 */
export function ApiRequestParamsForm({
  params,
  inputs,
  onChange,
}: {
  params: ApiRequestParam[];
  inputs: Record<string, string | boolean>;
  onChange: (cle: string, value: string | boolean) => void;
}) {
  const { t } = useTranslation();

  if (params.length === 0) {
    return <p className="text-xs text-muted-foreground">{t("apiCatalog.runner.noInputs")}</p>;
  }

  return (
    <div className="space-y-2">
      {params.map((param) => (
        <div key={param.cle} className="grid grid-cols-[1fr_2fr] items-center gap-3">
          <Label htmlFor={`input-${param.cle}`} className="text-sm font-normal">
            {param.label}
            {param.required && <span className="text-destructive"> *</span>}
            <span className="ml-1 font-mono text-xs text-muted-foreground">{param.cle}</span>
          </Label>
          {param.type === "boolean" ? (
            <Switch
              id={`input-${param.cle}`}
              checked={inputs[param.cle] === true}
              onCheckedChange={(checked) => onChange(param.cle, checked)}
            />
          ) : (
            <Input
              id={`input-${param.cle}`}
              type={param.type === "number" ? "number" : "text"}
              value={typeof inputs[param.cle] === "string" ? (inputs[param.cle] as string) : ""}
              placeholder={param.defaut}
              onChange={(e) => onChange(param.cle, e.target.value)}
            />
          )}
        </div>
      ))}
    </div>
  );
}
