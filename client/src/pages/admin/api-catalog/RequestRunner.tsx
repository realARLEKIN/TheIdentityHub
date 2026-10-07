import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useApiErrorMessage, useI18nMessage } from "@/lib/i18nMessage";
import { toast } from "sonner";
import { Play } from "lucide-react";
import { useRunApiRequest } from "@/hooks/useApiCatalog";
import { useConsole } from "@/contexts/console-context";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ApiRequestParamsForm } from "@/components/apiCatalog/ApiRequestParamsForm";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DynamicRowsTable } from "@/components/DynamicRowsTable";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import type {
  ApiExecutionResult,
  ApiRequest,
  ApiRequestDraft,
  Environnement,
  RunConfirmation, ParamInputValue } from "@/lib/types";
import { MethodBadge } from "./MethodBadge";
import { RunConfirmDialog } from "./RunConfirmDialog";

function environmentLabel(env: Environnement): string {
  const parts = [env.client?.nom, env.solution?.nom].filter(Boolean).join(" · ");
  return `${parts} (${env.classification})`;
}

/** Rend la sortie extraite : tableau d'objets → table, sinon JSON. */
function ExtractedView({ extracted }: { extracted: unknown }) {
  const { t } = useTranslation();
  if (extracted === null || extracted === undefined) {
    return <p className="px-1 py-4 text-xs text-muted-foreground">{t("apiCatalog.runner.noExtracted")}</p>;
  }

  if (Array.isArray(extracted)) {
    if (extracted.length === 0) {
      return <p className="px-1 py-4 text-xs text-muted-foreground">{t("apiCatalog.runner.noExtracted")}</p>;
    }
    const objectRows = extracted.every((row) => row !== null && typeof row === "object" && !Array.isArray(row));
    if (objectRows) {
      const columns = Array.from(
        new Set(extracted.flatMap((row) => Object.keys(row as Record<string, unknown>)))
      );
      return (
        <DynamicRowsTable
          colonnes={columns}
          lignes={extracted as Record<string, unknown>[]}
          formatCell={formatCell}
        />
      );
    }
    return (
      <div className="rounded-md border">
        <Table className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead>{t("apiCatalog.runner.valueColumn")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {extracted.map((row, i) => (
              <TableRow key={i}>
                <TableCell className="break-all font-mono text-xs">{formatCell(row)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  }

  if (typeof extracted === "object") {
    const entries = Object.entries(extracted as Record<string, unknown>);
    return (
      <div className="rounded-md border">
        <Table className="table-fixed">
          <TableBody>
            {entries.map(([key, val]) => (
              <TableRow key={key}>
                <TableCell className="w-1/3 break-words font-medium">{key}</TableCell>
                <TableCell className="break-all font-mono text-xs">{formatCell(val)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  }

  return <pre className="overflow-auto rounded-md border bg-muted/30 p-3 text-xs">{String(extracted)}</pre>;
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function RequestRunner({
  request,
  draft,
  environnements,
  dirty,
}: {
  request: ApiRequest;
  /** Définition courante de l'éditeur : ce qui est exécuté quand il y a des modifs non enregistrées. */
  draft: ApiRequestDraft;
  environnements: Environnement[];
  dirty: boolean;
}) {
  const { t } = useTranslation();
  const tMessage = useI18nMessage();
  const getErrorMessage = useApiErrorMessage();
  const runApiRequest = useRunApiRequest();
  const { push } = useConsole();

  const [environnementId, setEnvironnementId] = useState("");
  const [inputs, setInputs] = useState<Record<string, ParamInputValue>>({});
  const [result, setResult] = useState<ApiExecutionResult | null>(null);
  const [confirmation, setConfirmation] = useState<RunConfirmation | null>(null);

  const envOptions = useMemo(
    () => environnements.map((env) => ({ value: env.id, label: environmentLabel(env) })),
    [environnements]
  );

  function setInput(cle: string, value: ParamInputValue) {
    setInputs((prev) => ({ ...prev, [cle]: value }));
  }

  async function execute(confirmed: boolean) {
    if (!environnementId) return;
    const env = environnements.find((e) => e.id === environnementId);
    const envLabel = env ? environmentLabel(env) : environnementId;

    if (!confirmed) {
      push({
        level: "info",
        source: request.nom,
        message: t("apiCatalog.console.start", { name: request.nom, environment: envLabel }),
      });
    }

    try {
      // Requête enregistrée telle quelle → requestId ; sinon on exécute la définition
      // en cours d'édition (brouillon), validée et confirmée par le serveur de la même façon.
      const target = dirty ? { requestDraft: draft } : { requestId: request.id };
      const res = await runApiRequest.mutateAsync({
        ...target,
        environnementId,
        inputs,
        confirmed,
      });
      setConfirmation(null);
      setResult(res);

      for (const step of res.steps) {
        push({
          level: step.ok ? "info" : "error",
          source: request.nom,
          message: tMessage(step.label),
          detail: [step.detail ? tMessage(step.detail) : null, `${step.durationMs} ms`].filter(Boolean).join(" · "),
        });
      }
      const resultMessage = tMessage(res.message);
      push({
        level: res.status === "ok" ? "success" : "error",
        source: request.nom,
        message:
          res.status === "ok"
            ? t("apiCatalog.console.success", { name: request.nom, message: resultMessage })
            : t("apiCatalog.console.failure", { name: request.nom, message: resultMessage }),
        detail: `${res.status} · ${res.durationMs} ms`,
      });
      if (res.status !== "ok") toast.error(resultMessage);
    } catch (err) {
      if (err instanceof ApiError && err.status === 428 && err.confirmation) {
        // 428 : la garantie est serveur. On affiche la confirmation, on ne présume rien.
        setConfirmation(err.confirmation);
        return;
      }
      const message = getErrorMessage(err, "apiCatalog.runner.failed");
      push({ level: "error", source: request.nom, message });
      toast.error(message);
    }
  }

  const canRun = !!environnementId && !runApiRequest.isPending;

  return (
    <div className="space-y-4">
      {dirty && (
        <p className="rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          {t("apiCatalog.runner.unsavedHint")}
        </p>
      )}

      <div className="space-y-2">
        <Label htmlFor="runner-env">{t("apiCatalog.runner.environmentLabel")}</Label>
        {environnements.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("apiCatalog.runner.noEnvironment")}</p>
        ) : (
          <SearchableSelect
            id="runner-env"
            value={environnementId}
            onValueChange={setEnvironnementId}
            options={envOptions}
            placeholder={t("apiCatalog.runner.environmentPlaceholder")}
            className="w-full"
          />
        )}
      </div>

      <div className="space-y-2">
        <Label>{t("apiCatalog.runner.inputsTitle")}</Label>
        <ApiRequestParamsForm params={draft.params} inputs={inputs} onChange={setInput} />
      </div>

      <Button type="button" onClick={() => execute(false)} disabled={!canRun}>
        <Play /> {runApiRequest.isPending ? t("apiCatalog.runner.running") : t("apiCatalog.runner.run")}
      </Button>

      {result && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant={result.status === "ok" ? "secondary" : "destructive"}>
              {t("apiCatalog.runner.statusPrefix")} {result.httpStatus ?? "—"}
            </Badge>
            <MethodBadge method={draft.method} />
            <span className="text-muted-foreground">
              {result.durationMs} {t("apiCatalog.runner.durationSuffix")}
            </span>
            {result.itemCount !== undefined && (
              <span className="text-muted-foreground">{t("apiCatalog.runner.itemCount", { count: result.itemCount })}</span>
            )}
            {result.truncated && <Badge variant="destructive">{t("apiCatalog.runner.truncated")}</Badge>}
          </div>
          <p className={cn("text-xs", result.status === "ok" ? "text-muted-foreground" : "text-destructive")}>
            {tMessage(result.message)}
          </p>

          <Tabs defaultValue="extracted">
            {/* Passe à la ligne au lieu de déborder : le panneau peut être étroit
                selon la largeur de la fenêtre, et une barre de défilement horizontale
                masquerait les derniers onglets. */}
            <TabsList className="group-data-horizontal/tabs:h-auto flex-wrap">
              <TabsTrigger value="extracted">{t("apiCatalog.runner.resultTabs.extracted")}</TabsTrigger>
              <TabsTrigger value="raw">{t("apiCatalog.runner.resultTabs.raw")}</TabsTrigger>
            </TabsList>
            <TabsContent value="extracted" className="pt-2">
              <ExtractedView extracted={result.extracted} />
            </TabsContent>
            <TabsContent value="raw" className="pt-2">
              <pre className="max-h-96 overflow-auto rounded-md border bg-muted/30 p-3 text-xs">
                {JSON.stringify(result.rawBody, null, 2)}
              </pre>
            </TabsContent>
          </Tabs>
        </div>
      )}

      <RunConfirmDialog
        confirmation={confirmation}
        isRunning={runApiRequest.isPending}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => execute(true)}
      />
    </div>
  );
}
