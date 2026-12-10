import { Textarea } from "@/components/ui/textarea";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useState } from "react";
import { Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FILE_INPUT_MAX_BYTES, fileInputSize, formatBytes, isFileInput, readFileAsInput } from "@/lib/fileInput";
import type { ApiRequestParam, ParamInputValue } from "@/lib/types";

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
  inputs: Record<string, ParamInputValue>;
  onChange: (key: string, value: ParamInputValue) => void;
}) {
  const { t } = useTranslation();

  if (params.length === 0) {
    return <p className="text-xs text-muted-foreground">{t("apiCatalog.runner.noInputs")}</p>;
  }

  return (
    <div className="space-y-2">
      {params.map((param) => (
        <div key={param.key} className="grid grid-cols-[1fr_2fr] items-center gap-3">
          <Label htmlFor={`input-${param.key}`} className="text-sm font-normal">
            {param.label}
            {param.required && <span className="text-destructive"> *</span>}
            <span className="ml-1 font-mono text-xs text-muted-foreground">{param.key}</span>
          </Label>
          {param.type === "file" ? (
            <FileParamInput id={`input-${param.key}`} value={inputs[param.key]} onChange={(v) => onChange(param.key, v)} />
          ) : param.type === "json" ? (
            <Textarea
              id={`input-${param.key}`}
              rows={4}
              className="font-mono text-xs"
              value={typeof inputs[param.key] === "string" ? (inputs[param.key] as string) : ""}
              placeholder={param.defaultValue || '{ "key": "value" }'}
              onChange={(e) => onChange(param.key, e.target.value)}
            />
          ) : param.type === "boolean" ? (
            <Switch
              id={`input-${param.key}`}
              checked={inputs[param.key] === true}
              onCheckedChange={(checked) => onChange(param.key, checked)}
            />
          ) : (
            <Input
              id={`input-${param.key}`}
              type={param.type === "number" ? "number" : "text"}
              value={typeof inputs[param.key] === "string" ? (inputs[param.key] as string) : ""}
              placeholder={param.defaultValue}
              onChange={(e) => onChange(param.key, e.target.value)}
            />
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Choix d'un fichier pour un paramètre `file` : lu dans le navigateur au moment du choix,
 * envoyé avec l'exécution, jamais enregistré.
 */
function FileParamInput({
  id,
  value,
  onChange,
}: {
  id: string;
  value: ParamInputValue | undefined;
  onChange: (value: ParamInputValue) => void;
}) {
  const { t, i18n } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const file = isFileInput(value) ? value : null;

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <label
          htmlFor={id}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-sm hover:bg-muted/60 focus-within:ring-3 focus-within:ring-ring/50"
        >
          <Paperclip className="size-3.5" />
          {file ? t("apiCatalog.runner.fileReplace") : t("apiCatalog.runner.fileChoose")}
          <input
            id={id}
            type="file"
            className="sr-only"
            onChange={async (e) => {
              const picked = e.target.files?.[0];
              e.target.value = "";
              setError(null);
              if (!picked) return;
              if (picked.size > FILE_INPUT_MAX_BYTES) {
                setError(t("apiCatalog.runner.fileTooLarge", { max: FILE_INPUT_MAX_BYTES / 1024 / 1024 }));
                return;
              }
              onChange(await readFileAsInput(picked));
            }}
          />
        </label>
        {file && (
          <>
            <span className="min-w-0 truncate text-sm" title={file.name}>
              {file.name}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(fileInputSize(file), i18n.language)}</span>
            <Button type="button" variant="ghost" size="icon-xs" aria-label={t("apiCatalog.runner.fileClear")} onClick={() => onChange("")}>
              <X />
            </Button>
          </>
        )}
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
