import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, Plus, Trash2, ArrowDown, Play } from "lucide-react";
import {
  useCreateApiSequence,
  useDeleteApiSequence,
  useDuplicateApiSequence,
  useRunSequence,
  useUpdateApiSequence,
} from "@/hooks/useApiCatalog";
import { useConsole } from "@/contexts/console-context";
import { useApiErrorMessage, useI18nMessage } from "@/lib/i18nMessage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { SearchableSelect } from "@/components/SearchableSelect";
import { PathCombobox } from "@/components/PathCombobox";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { DuplicateButton } from "@/components/DuplicateButton";
import { DynamicRowsTable } from "@/components/DynamicRowsTable";
import { ApiError } from "@/lib/api";
import type {
  ApiCapability,
  ApiRequest,
  ApiSequence,
  CapabilityImplementer,
  Environnement,
  RunConfirmation,
  SequenceRunResult,
  SequenceStep,
} from "@/lib/types";
import { CapabilityPicker } from "../api-capabilities/CapabilityPicker";
import { MethodBadge } from "./MethodBadge";
import { RunConfirmDialog } from "./RunConfirmDialog";
import { UnsavedChangesGuard } from "@/hooks/useUnsavedChanges";
import { SaveButton } from "@/components/SaveButton";

const ROW_STATUS = "__status";
const ROW_ERROR = "__error";

type DraftState = {
  nom: string;
  description: string;
  capabilityId: string | null;
  steps: SequenceStep[];
};

function initialDraft(sequence: ApiSequence | null): DraftState {
  if (!sequence) {
    return { nom: "", description: "", capabilityId: null, steps: [{ role: "source", requestId: "", inputBindings: [] }] };
  }
  return {
    nom: sequence.nom,
    description: sequence.description ?? "",
    capabilityId: sequence.capabilityId,
    steps: sequence.steps.map((s) => ({ ...s, inputBindings: s.inputBindings.map((b) => ({ ...b })) })),
  };
}

function environmentLabel(env: Environnement): string {
  const parts = [env.client?.nom, env.solution?.nom].filter(Boolean).join(" · ");
  return `${parts} (${env.classification})`;
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function SequenceEditor({
  solutionId,
  solutionNom,
  sequence,
  requests,
  capabilities,
  environnements,
  onSaved,
  onDeleted,
}: {
  solutionId: string;
  solutionNom: string;
  sequence: ApiSequence | null;
  requests: ApiRequest[];
  capabilities: ApiCapability[];
  environnements: Environnement[];
  onSaved: (id: string) => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const tMessage = useI18nMessage();
  const getErrorMessage = useApiErrorMessage();
  const { push } = useConsole();
  const isEdit = !!sequence;

  const [draft, setDraft] = useState<DraftState>(() => initialDraft(sequence));
  const initialSnapshot = useRef(JSON.stringify(initialDraft(sequence)));
  const [runnerOpen, setRunnerOpen] = useState(true);
  const [environnementId, setEnvironnementId] = useState("");
  const [result, setResult] = useState<SequenceRunResult | null>(null);
  const [confirmation, setConfirmation] = useState<RunConfirmation | null>(null);

  const createSequence = useCreateApiSequence(solutionId);
  const updateSequence = useUpdateApiSequence(solutionId);
  const deleteSequence = useDeleteApiSequence(solutionId);
  const duplicateSequence = useDuplicateApiSequence(solutionId);
  const runSequence = useRunSequence();

  const dirty = JSON.stringify(draft) !== initialSnapshot.current;
  const requestById = useMemo(() => new Map(requests.map((r) => [r.id, r])), [requests]);
  const requestOptions = useMemo(() => requests.map((r) => ({ value: r.id, label: r.nom })), [requests]);

  function patch(p: Partial<DraftState>) {
    setDraft((prev) => ({ ...prev, ...p }));
  }

  function patchStep(index: number, p: Partial<SequenceStep>) {
    patch({ steps: draft.steps.map((s, i) => (i === index ? { ...s, ...p } : s)) });
  }

  /** Champs disponibles pour une étape = clés d'extraction des requêtes des étapes précédentes. */
  function availableFields(uptoIndex: number): string[] {
    const fields = new Set<string>();
    for (let i = 0; i < uptoIndex; i += 1) {
      const req = requestById.get(draft.steps[i].requestId);
      if (req) for (const key of Object.keys(req.extraction.mapping)) fields.add(key);
    }
    return [...fields];
  }

  function setBinding(stepIndex: number, param: string, fromPath: string) {
    const step = draft.steps[stepIndex];
    const others = step.inputBindings.filter((b) => b.param !== param);
    const next = fromPath.trim() ? [...others, { param, fromPath: fromPath.trim() }] : others;
    patchStep(stepIndex, { inputBindings: next });
  }

  function addIterateStep() {
    patch({ steps: [...draft.steps, { role: "iterate", requestId: "", inputBindings: [] }] });
  }

  function removeStep(index: number) {
    patch({ steps: draft.steps.filter((_, i) => i !== index) });
  }

  const selectedCapability = capabilities.find((c) => c.id === draft.capabilityId) ?? null;

  /**
   * Cette séquence, proposée à la détection de contrat — enregistrée et à jour seulement :
   * l'échantillonnage rejoue ce qui est en base, pas le brouillon affiché.
   */
  const candidatDetection: CapabilityImplementer | undefined =
    isEdit && sequence && !dirty
      ? { id: sequence.id, nom: sequence.nom, type: "sequence", method: null, solutionId, solutionNom }
      : undefined;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      nom: draft.nom.trim(),
      description: draft.description.trim() || null,
      capabilityId: draft.capabilityId,
      steps: draft.steps,
    };
    try {
      if (isEdit) {
        const updated = await updateSequence.mutateAsync({ id: sequence!.id, data: payload });
        toast.success(t("apiCatalog.sequence.saveSuccess"));
        initialSnapshot.current = JSON.stringify(draft);
        onSaved(updated.id);
      } else {
        const created = await createSequence.mutateAsync(payload);
        toast.success(t("apiCatalog.sequence.createSuccess"));
        onSaved(created.id);
      }
    } catch (err) {
      toast.error(getErrorMessage(err, "apiCatalog.sequence.saveFailed"));
    }
  }

  async function onDelete() {
    try {
      await deleteSequence.mutateAsync(sequence!.id);
      toast.success(t("apiCatalog.sequence.deleteSuccess"));
      onDeleted();
    } catch (err) {
      toast.error(getErrorMessage(err, "apiCatalog.sequence.deleteFailed"));
    }
  }

  async function onDuplicate() {
    try {
      const copie = await duplicateSequence.mutateAsync({ id: sequence!.id, suffixe: t("common.copySuffix") });
      toast.success(
        sequence!.capabilityId
          ? t("common.duplicateUnbound", { name: copie.nom })
          : t("common.duplicateSuccess", { name: copie.nom })
      );
      onSaved(copie.id);
    } catch (err) {
      toast.error(getErrorMessage(err, "common.duplicateFailed"));
    }
  }

  async function execute(confirmed: boolean) {
    if (!sequence || !environnementId) return;
    const env = environnements.find((e) => e.id === environnementId);
    const envLabel = env ? environmentLabel(env) : environnementId;
    if (!confirmed) {
      push({ level: "info", source: sequence.nom, message: t("apiCatalog.console.start", { name: sequence.nom, environment: envLabel }) });
    }
    try {
      const res = await runSequence.mutateAsync({ sequenceId: sequence.id, environnementId, inputs: {}, confirmed });
      setConfirmation(null);
      setResult(res);
      for (const step of res.steps) {
        push({
          level: step.ok ? "info" : "error",
          source: sequence.nom,
          message: tMessage(step.label),
          detail: [step.detail ? tMessage(step.detail) : null, step.durationMs ? `${step.durationMs} ms` : null].filter(Boolean).join(" · ") || undefined,
        });
      }
      push({
        level: res.status === "ok" && !res.itemErrors ? "success" : res.status === "ok" ? "warn" : "error",
        source: sequence.nom,
        message: t("apiCatalog.console.success", { name: sequence.nom, message: tMessage(res.message) }),
      });
    } catch (err) {
      if (err instanceof ApiError && err.confirmation) {
        setConfirmation(err.confirmation);
        return;
      }
      setConfirmation(null);
      toast.error(getErrorMessage(err, "apiCatalog.sequence.runFailed"));
    }
  }

  const rows = Array.isArray(result?.extracted) ? (result!.extracted as Record<string, unknown>[]) : [];
  const columns = useMemo(() => {
    const set = new Set<string>();
    for (const row of rows) for (const key of Object.keys(row)) if (key !== ROW_STATUS && key !== ROW_ERROR) set.add(key);
    return [...set];
  }, [rows]);

  const isSaving = createSequence.isPending || updateSequence.isPending;
  const canRun = isEdit && !dirty && !!environnementId;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <UnsavedChangesGuard dirty={dirty} />
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <Badge variant="outline">{t("apiCatalog.sequence.badge")}</Badge>
        <span className="min-w-0 flex-1 truncate font-medium">{draft.nom.trim() || t("apiCatalog.sequence.newTitle")}</span>
        {draft.capabilityId && selectedCapability && <Badge variant="outline">{selectedCapability.cle}</Badge>}
        {dirty && <span className="text-xs text-warning">{t("apiCatalog.unsavedChanges")}</span>}
        <SaveButton saved={updateSequence.isSuccess} type="submit" form="sequence-form" size="sm" disabled={isSaving}>
          {isEdit ? t("common.save") : t("common.create")}
        </SaveButton>
        {isEdit && <DuplicateButton dirty={dirty} onDuplicate={onDuplicate} />}
        {isEdit && (
          <ConfirmDeleteButton
            onConfirm={onDelete}
            title={t("apiCatalog.sequence.deleteTitle")}
            description={t("apiCatalog.sequence.deleteConfirm")}
          />
        )}
      </div>

      <div className="@container min-h-0 flex-1 overflow-y-auto p-4">
        <form id="sequence-form" onSubmit={onSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 @md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="seq-nom">{t("apiCatalog.request.nameLabel")}</Label>
              <Input id="seq-nom" value={draft.nom} onChange={(e) => patch({ nom: e.target.value })} required />
            </div>
            <CapabilityPicker
              capabilities={capabilities}
              value={draft.capabilityId}
              onChange={(capabilityId) => patch({ capabilityId })}
              nomSuggere={draft.nom}
              candidat={candidatDetection}
              avertirEnregistrer={!candidatDetection}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="seq-desc">{t("apiCatalog.general.descriptionLabel")}</Label>
            <Textarea id="seq-desc" rows={2} value={draft.description} onChange={(e) => patch({ description: e.target.value })} />
          </div>

          {/* Étapes */}
          <div className="space-y-3">
            <Label>{t("apiCatalog.sequence.stepsTitle")}</Label>
            <p className="text-xs text-muted-foreground">{t("apiCatalog.sequence.stepsHint")}</p>

            {draft.steps.map((step, index) => {
              const req = requestById.get(step.requestId) ?? null;
              const fields = availableFields(index);
              return (
                <div key={index}>
                  {index > 0 && (
                    <div className="flex items-center justify-center py-1 text-muted-foreground">
                      <ArrowDown className="size-4" />
                    </div>
                  )}
                  <div className="space-y-3 rounded-md border p-3">
                    <div className="flex items-center gap-2">
                      <Badge variant={step.role === "source" ? "default" : "secondary"}>
                        {step.role === "source" ? t("apiCatalog.sequence.roleSource") : t("apiCatalog.sequence.roleIterate")}
                      </Badge>
                      {req && <MethodBadge method={req.method} />}
                      <div className="min-w-0 flex-1">
                        <SearchableSelect aria-label={t("a11y.stepRequest", { step: index + 1 })}
                          value={step.requestId}
                          onValueChange={(v) => patchStep(index, { requestId: v })}
                          className="w-full"
                          placeholder={t("apiCatalog.sequence.pickRequest")}
                          options={requestOptions}
                        />
                      </div>
                      {step.role === "iterate" && (
                        <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")} type="button" variant="ghost" size="icon" onClick={() => removeStep(index)}>
                          <Trash2 />
                        </Button>
                      )}
                    </div>

                    {/* Liaisons sortie->entrée pour une étape itérée */}
                    {step.role === "iterate" && req && (
                      <div className="space-y-2">
                        {req.params.length === 0 ? (
                          <p className="text-xs text-muted-foreground">{t("apiCatalog.sequence.noParams")}</p>
                        ) : (
                          <>
                            <p className="text-xs text-muted-foreground">
                              {t("apiCatalog.sequence.bindingsHint", { fields: fields.join(", ") || t("apiCatalog.sequence.noFields") })}
                            </p>
                            {req.params.map((param) => {
                              const binding = step.inputBindings.find((b) => b.param === param.cle);
                              return (
                                <div key={param.cle} className="flex items-center gap-2">
                                  <span className="w-40 shrink-0 truncate font-mono text-xs" title={param.cle}>
                                    {param.cle}
                                    {param.required && <span className="text-destructive"> *</span>}
                                  </span>
                                  <span className="text-muted-foreground">←</span>
                                  <PathCombobox
                                    className="flex-1"
                                    size="sm"
                                    value={binding?.fromPath ?? ""}
                                    options={fields}
                                    placeholder={t("apiCatalog.sequence.fromPathPlaceholder")}
                                    onValueChange={(fromPath) => setBinding(index, param.cle, fromPath)}
                                  />
                                </div>
                              );
                            })}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            <Button type="button" variant="outline" size="sm" onClick={addIterateStep}>
              <Plus /> {t("apiCatalog.sequence.addStep")}
            </Button>
          </div>
        </form>

        {/* Runner */}
        <div className="mt-4 rounded-md border">
          <button
            type="button"
            onClick={() => setRunnerOpen(!runnerOpen)}
            className="flex w-full items-center gap-2 px-3 py-2 text-sm font-medium"
          >
            {runnerOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            {t("apiCatalog.runner.title")}
          </button>
          {runnerOpen && (
            <div className="space-y-3 border-t p-3">
              {!isEdit || dirty ? (
                <p className="text-xs text-muted-foreground">{t("apiCatalog.sequence.saveToRun")}</p>
              ) : (
                <>
                  <div className="space-y-1">
                    <Label>{t("apiCatalog.runner.environmentLabel")}</Label>
                    <SearchableSelect aria-label={t("apiCatalog.runner.environmentLabel")}
                      value={environnementId}
                      onValueChange={setEnvironnementId}
                      className="w-full"
                      placeholder={t("apiCatalog.runner.pickEnvironment")}
                      options={environnements.map((e) => ({ value: e.id, label: environmentLabel(e) }))}
                    />
                  </div>
                  <Button type="button" size="sm" disabled={!canRun || runSequence.isPending} onClick={() => execute(false)}>
                    <Play /> {t("apiCatalog.runner.run")}
                  </Button>
                </>
              )}

              {result && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge variant={result.itemErrors ? "destructive" : "secondary"}>
                      {t("apiCatalog.sequence.resultSummary", { total: result.itemCount ?? rows.length, errors: result.itemErrors ?? 0 })}
                    </Badge>
                    {result.truncated && <Badge variant="outline">{t("apiCatalog.runner.truncated")}</Badge>}
                  </div>
                  {rows.length > 0 && (
                    <DynamicRowsTable
                      colonnes={columns}
                      lignes={rows}
                      formatCell={formatCell}
                      classeLigne={(row) => (row[ROW_STATUS] === "error" ? "bg-destructive/5" : undefined)}
                      colonneTete={{
                        entete: t("apiCatalog.sequence.statusColumn"),
                        className: "w-24",
                        // Trier sur le statut regroupe les lignes en erreur : c'est
                        // précisément ce qu'on cherche après un balayage de 500 items.
                        valeur: (row) => row[ROW_STATUS],
                        rendu: (row) => (
                          <Badge
                            variant={row[ROW_STATUS] === "error" ? "destructive" : "secondary"}
                            title={formatCell(row[ROW_ERROR])}
                          >
                            {row[ROW_STATUS] === "error"
                              ? t("apiCatalog.sequence.rowError")
                              : t("apiCatalog.sequence.rowOk")}
                          </Badge>
                        ),
                      }}
                    />
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <RunConfirmDialog
        confirmation={confirmation}
        isRunning={runSequence.isPending}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => execute(true)}
      />
    </div>
  );
}
