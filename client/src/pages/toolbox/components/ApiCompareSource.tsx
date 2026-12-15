import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, Loader2, RotateCw } from "lucide-react";
import {
  useApiRequest,
  useApiRequests,
  useApiSequence,
  useApiSequences,
  useCapabilities,
  useCapabilityImplementers,
  useRunApiRequest,
  useRunSequence,
} from "@/hooks/useApiCatalog";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useSolutions } from "@/hooks/useSolutions";
import { useConsole } from "@/contexts/console-context";
import { useI18nMessage } from "@/lib/i18nMessage";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MethodBadge } from "@/pages/admin/api-catalog/MethodBadge";
import { ApiRequestParamsForm } from "@/components/apiCatalog/ApiRequestParamsForm";
import { RunConfirmDialog } from "@/pages/admin/api-catalog/RunConfirmDialog";
import { buildApiCompareSide, type CompareSideMeta, type CompareSideState } from "@/lib/toolbox/compareSource";
import type { ApiMethod, RunConfirmation, ParamInputValue } from "@/lib/types";

type CompareMode = "capability" | "direct";

/** Forme unifiée d'une cible résolue (requête ou séquence), qu'elle vienne d'une capability ou du choix direct. */
export type ApiCompareTarget = {
  id: string;
  name: string;
  type: "request" | "sequence";
  method: ApiMethod | null;
  solutionId: string;
  solutionName: string;
};

function envLabel(env: { client?: { name: string }; classification: string; tenantName: string }): string {
  const parts = [env.client?.name, env.classification].filter(Boolean).join(" · ");
  return `${parts} (${env.tenantName})`;
}

/**
 * Choix de la cible d'un appel (capability ou requête/séquence directe), sans environnement ni
 * variables. Utilisé seul par le mode « même objet » du comparateur, où la cible est commune aux
 * deux côtés.
 */
export function ApiTargetPicker({ onChange }: { onChange: (target: ApiCompareTarget | null) => void }) {
  const { t } = useTranslation();
  const { data: capabilities } = useCapabilities();
  const { data: solutions } = useSolutions();

  const [mode, setMode] = useState<CompareMode>("capability");

  // --- Mode capability ------------------------------------------------------
  const [capabilityId, setCapabilityId] = useState("");
  const [implementerId, setImplementerId] = useState("");
  const { data: implementers } = useCapabilityImplementers(capabilityId, mode === "capability" && !!capabilityId);
  const showImplementerPicker = (implementers ?? []).length > 1;
  const implementerChoisi = useMemo(
    () => (implementers ?? []).find((r) => r.id === implementerId) ?? null,
    [implementers, implementerId]
  );

  // --- Mode direct ------------------------------------------------------------
  const [directSolutionId, setDirectSolutionId] = useState("");
  const [directTargetId, setDirectTargetId] = useState("");
  const { data: directRequests } = useApiRequests(mode === "direct" ? directSolutionId || undefined : undefined);
  const { data: directSequences } = useApiSequences(mode === "direct" ? directSolutionId || undefined : undefined);
  const directTargetOptions = useMemo(
    () => [
      ...(directRequests ?? []).map((r) => ({ value: `request:${r.id}`, label: r.name, method: r.method as ApiMethod | null })),
      ...(directSequences ?? []).map((s) => ({ value: `sequence:${s.id}`, label: `${s.name} (${t("toolbox.compare.source.sequenceSuffix")})`, method: null })),
    ],
    [directRequests, directSequences, t]
  );

  // --- Résolution unifiée -----------------------------------------------------
  const resolved: ApiCompareTarget | null = useMemo(() => {
    if (mode === "capability") {
      if (!implementerChoisi) return null;
      return {
        id: implementerChoisi.id,
        name: implementerChoisi.name,
        type: implementerChoisi.type,
        method: implementerChoisi.method,
        solutionId: implementerChoisi.solutionId,
        solutionName: implementerChoisi.solutionName,
      };
    }
    if (!directTargetId || !directSolutionId) return null;
    const [kind, id] = directTargetId.split(":");
    const solutionName = solutions?.find((s) => s.id === directSolutionId)?.name ?? "";
    if (kind === "request") {
      const req = (directRequests ?? []).find((r) => r.id === id);
      if (!req) return null;
      return { id: req.id, name: req.name, type: "request", method: req.method, solutionId: directSolutionId, solutionName };
    }
    const seq = (directSequences ?? []).find((s) => s.id === id);
    if (!seq) return null;
    return { id: seq.id, name: seq.name, type: "sequence", method: null, solutionId: directSolutionId, solutionName };
  }, [mode, implementerChoisi, directTargetId, directSolutionId, directRequests, directSequences, solutions]);

  useEffect(() => {
    setImplementerId("");
  }, [capabilityId]);

  useEffect(() => {
    if (!implementerId && implementers && implementers.length > 0) setImplementerId(implementers[0].id);
  }, [implementers, implementerId]);

  useEffect(() => {
    setDirectTargetId("");
  }, [directSolutionId]);

  useEffect(() => {
    onChange(resolved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolved]);

  return (
    <div className="space-y-3">
      <Tabs value={mode} onValueChange={(v) => setMode(v as CompareMode)}>
        <TabsList>
          <TabsTrigger value="capability">{t("toolbox.compare.source.modeCapability")}</TabsTrigger>
          <TabsTrigger value="direct">{t("toolbox.compare.source.modeDirect")}</TabsTrigger>
        </TabsList>
      </Tabs>

      {mode === "capability" ? (
        <div className={cn("grid gap-3", showImplementerPicker ? "sm:grid-cols-2" : "sm:grid-cols-1")}>
          <div className="space-y-1">
            <Label className="text-xs">{t("toolbox.compare.source.capabilityLabel")}</Label>
            <SearchableSelect aria-label={t("toolbox.compare.source.capabilityLabel")}
              className="w-full"
              value={capabilityId}
              onValueChange={setCapabilityId}
              placeholder={t("toolbox.compare.source.capabilityPlaceholder")}
              options={(capabilities ?? []).map((c) => ({ value: c.id, label: `${c.label} (${c.key})` }))}
            />
          </div>
          {showImplementerPicker && (
            <div className="space-y-1">
              <Label className="text-xs">{t("toolbox.compare.source.implementerLabel")}</Label>
              <SearchableSelect aria-label={t("toolbox.compare.source.implementerLabel")}
                className="w-full"
                value={implementerId}
                onValueChange={setImplementerId}
                disabled={!capabilityId || (implementers ?? []).length === 0}
                options={(implementers ?? []).map((r) => ({
                  value: r.id,
                  label: r.type === "sequence" ? `${r.name} · ${r.solutionName} (séquence)` : `${r.name} · ${r.solutionName}`,
                }))}
              />
            </div>
          )}
          {capabilityId && implementers && implementers.length === 0 && (
            <p className="text-xs text-muted-foreground sm:col-span-2">{t("toolbox.compare.source.noImplementer")}</p>
          )}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">{t("toolbox.compare.source.solutionLabel")}</Label>
            <SearchableSelect aria-label={t("toolbox.compare.source.solutionLabel")}
              className="w-full"
              value={directSolutionId}
              onValueChange={setDirectSolutionId}
              placeholder={t("toolbox.compare.source.solutionPlaceholder")}
              options={(solutions ?? []).map((s) => ({ value: s.id, label: s.name }))}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("toolbox.compare.source.targetLabel")}</Label>
            <SearchableSelect aria-label={t("toolbox.compare.source.targetLabel")}
              className="w-full"
              value={directTargetId}
              onValueChange={setDirectTargetId}
              disabled={!directSolutionId}
              placeholder={t("toolbox.compare.source.targetPlaceholder")}
              options={directTargetOptions.map((o) => ({ value: o.value, label: o.label }))}
            />
          </div>
          {directSolutionId && directTargetOptions.length === 0 && (
            <p className="text-xs text-muted-foreground sm:col-span-2">{t("toolbox.compare.source.noTarget")}</p>
          )}
        </div>
      )}

    </div>
  );
}

/**
 * Troisième source d'un côté du comparateur générique (Lot G) : exécuter en direct une
 * capability OU une requête/séquence choisie directement dans le catalogue, sur un
 * Environnement. Contrairement à `CapabilityDataSource.tsx` (Qualité de données), aucun
 * filtre de `kind` n'est appliqué — le comparateur compare n'importe quel type de résultat —
 * et toutes les méthodes HTTP sont admises (pas seulement les lectures).
 */
export function ApiCompareSource({
  sideLabel,
  target,
  onLoaded,
}: {
  /** Cible imposée (mode « même objet ») : masque le choix de la cible, garde environnement et variables. */
  target?: ApiCompareTarget | null;
  /** Libellé du côté (« Gauche »/« Droite ») — utilisé dans la console d'activité. */
  sideLabel: string;
  onLoaded: (side: CompareSideState) => void;
}) {
  const { t } = useTranslation();
  const tMessage = useI18nMessage();
  const { push } = useConsole();

  const { data: environments } = useEnvironnements();
  const runApiRequest = useRunApiRequest();
  const runSequence = useRunSequence();

  // `target` fourni : cible commune choisie ailleurs (mode « même objet ») ; sinon choix local.
  const [ownTarget, setOwnTarget] = useState<ApiCompareTarget | null>(null);
  const resolved = target === undefined ? ownTarget : target;

  // --- Résolution des paramètres attendus (toujours via la requête source, directe ou via une séquence) --
  const requestForParamsId = resolved?.type === "request" ? resolved.id : undefined;
  const { data: requestDetail } = useApiRequest(requestForParamsId);
  const sequenceForStepsId = resolved?.type === "sequence" ? resolved.id : undefined;
  const { data: sequenceDetail } = useApiSequence(sequenceForStepsId);
  const sourceStep = useMemo(() => sequenceDetail?.steps.find((s) => s.role === "source"), [sequenceDetail]);
  const { data: sequenceSourceRequest } = useApiRequest(sourceStep?.requestId);
  const params = resolved?.type === "request" ? requestDetail?.params ?? [] : sequenceSourceRequest?.params ?? [];

  // --- Environnement ------------------------------------------------------------
  const [environmentId, setEnvironnementId] = useState("");
  const envDispo = useMemo(
    () => (environments ?? []).filter((e) => e.solutionId === resolved?.solutionId),
    [environments, resolved]
  );

  const [inputs, setInputs] = useState<Record<string, ParamInputValue>>({});
  const [confirmation, setConfirmation] = useState<RunConfirmation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedSide, setLoadedSide] = useState<CompareSideState | null>(null);

  useEffect(() => {
    setEnvironnementId(envDispo[0]?.id ?? "");
    setConfirmation(null);
    setError(null);
    setInputs({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolved?.id, resolved?.type]);

  function setInput(key: string, value: ParamInputValue) {
    setInputs((prev) => ({ ...prev, [key]: value }));
  }

  const isPending = runApiRequest.isPending || runSequence.isPending;

  async function charger(confirmed = false) {
    if (!resolved || !environmentId) return;
    const env = envDispo.find((e) => e.id === environmentId);
    const meta: CompareSideMeta = {
      environnementNom: env ? envLabel(env) : environmentId,
      classification: env?.classification ?? "",
      clientName: env?.client?.name ?? null,
      solutionName: resolved.solutionName,
      requestName: resolved.name,
      method: resolved.method,
    };
    const source = `${t("toolbox.compare.title")} · ${sideLabel}`;

    if (!confirmed) {
      push({
        level: "info",
        source,
        message: t("apiCatalog.console.start", { name: resolved.name, environment: meta.environnementNom }),
      });
    }

    setError(null);
    try {
      const res =
        resolved.type === "sequence"
          ? await runSequence.mutateAsync({ sequenceId: resolved.id, environmentId, inputs, confirmed })
          : await runApiRequest.mutateAsync({ requestId: resolved.id, environmentId, inputs, confirmed });
      setConfirmation(null);

      for (const step of res.steps) {
        push({
          level: step.ok ? "info" : "error",
          source,
          message: tMessage(step.label),
          detail: [step.detail ? tMessage(step.detail) : null, `${step.durationMs} ms`].filter(Boolean).join(" · "),
        });
      }
      const resultMessage = tMessage(res.message);
      push({
        level: res.status === "ok" ? "success" : "error",
        source,
        message:
          res.status === "ok"
            ? t("apiCatalog.console.success", { name: resolved.name, message: resultMessage })
            : t("apiCatalog.console.failure", { name: resolved.name, message: resultMessage }),
        detail: `${res.status} · ${res.durationMs} ms`,
      });

      const side = buildApiCompareSide(res, meta, `${resolved.name} · ${meta.environnementNom}`);
      setLoadedSide(side);
      onLoaded(side);
    } catch (err) {
      if (err instanceof ApiError && err.status === 428 && err.confirmation) {
        setConfirmation(err.confirmation);
        return;
      }
      const message = err instanceof ApiError ? err.message : t("toolbox.compare.source.failed");
      push({ level: "error", source, message });
      setError(message);
    }
  }

  const canLoad = !!resolved && !!environmentId && !isPending;

  return (
    <div className="space-y-3">
      {target === undefined && <ApiTargetPicker onChange={setOwnTarget} />}

      <div className="space-y-1">
        <Label className="text-xs">{t("toolbox.compare.source.environmentLabel")}</Label>
        <SearchableSelect aria-label={t("toolbox.compare.source.environmentLabel")}
          className="w-full"
          value={environmentId}
          onValueChange={setEnvironnementId}
          disabled={!resolved || envDispo.length === 0}
          placeholder={t("toolbox.compare.source.environmentPlaceholder")}
          options={envDispo.map((e) => ({ value: e.id, label: envLabel(e) }))}
        />
        {resolved && envDispo.length === 0 && (
          <p className="text-xs text-muted-foreground">{t("toolbox.compare.source.noEnvironment")}</p>
        )}
      </div>

      {resolved && params.length > 0 && (
        <div className="space-y-1">
          <Label className="text-xs">{t("apiCatalog.runner.inputsTitle")}</Label>
          <ApiRequestParamsForm params={params} inputs={inputs} onChange={setInput} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {resolved?.method && <MethodBadge method={resolved.method} />}
        <Button type="button" size="sm" onClick={() => charger(false)} disabled={!canLoad}>
          {isPending ? <Loader2 className="animate-spin" /> : loadedSide ? <RotateCw /> : <Download />}
          {isPending
            ? t("toolbox.compare.source.running")
            : loadedSide
              ? t("toolbox.compare.source.reload")
              : t("toolbox.compare.source.load")}
        </Button>
      </div>

      {error && <p className="text-xs text-destructive">{error}</p>}

      {loadedSide?.meta && (
        <dl className="space-y-1 rounded-md border bg-muted/30 p-3 text-xs">
          <div className="flex gap-2">
            <dt className="w-24 shrink-0 text-muted-foreground">{t("toolbox.compare.source.metaRequest")}</dt>
            <dd className="min-w-0 break-words font-medium">
              {loadedSide.meta.requestName}
              {loadedSide.meta.method && <MethodBadge method={loadedSide.meta.method} className="ml-2" />}
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-24 shrink-0 text-muted-foreground">{t("toolbox.compare.source.metaSolution")}</dt>
            <dd className="min-w-0 break-words">{loadedSide.meta.solutionName}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-24 shrink-0 text-muted-foreground">{t("toolbox.compare.source.metaEnvironment")}</dt>
            <dd className="min-w-0 break-words">
              {[loadedSide.meta.clientName, loadedSide.meta.environnementNom].filter(Boolean).join(" · ")}
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-24 shrink-0 text-muted-foreground">{t("toolbox.compare.source.metaLoadedAt")}</dt>
            <dd>{loadedSide.loadedAt ? new Date(loadedSide.loadedAt).toLocaleString() : "—"}</dd>
          </div>
        </dl>
      )}

      <RunConfirmDialog
        confirmation={confirmation}
        isRunning={isPending}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => charger(true)}
      />
    </div>
  );
}
