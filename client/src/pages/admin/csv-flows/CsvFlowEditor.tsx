import { lazy, Suspense, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ArrowDown, ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/SearchableSelect";
import { PathCombobox } from "@/components/PathCombobox";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { DuplicateButton } from "@/components/DuplicateButton";
import {
  applyDropToGroups,
  SortableProvider,
  SortableRow,
  type SortableDropTarget,
} from "@/components/Sortable";
import { useCreateCsvFlow, useDeleteCsvFlow, useDuplicateCsvFlow, useUpdateCsvFlow } from "@/hooks/useCsvFlows";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { resoudreCible } from "@/lib/csvFlow/target";
import type {
  ApiCapability,
  ApiRequest,
  ApiSequence,
  CsvFlow,
  CsvFlowStep,
  CsvStepSource,
  CsvStepTarget,
} from "@/lib/types";
import { MethodBadge } from "../api-catalog/MethodBadge";

/** Le diagramme embarque le moteur de rendu de graphe : chargé seulement quand on le déplie. */
const CsvFlowDiagram = lazy(() => import("./CsvFlowDiagram").then((m) => ({ default: m.CsvFlowDiagram })));

const STEP_GROUP = "csv-flow-steps";

/**
 * Libellés des valeurs de listes déroulantes.
 *
 * Base UI affiche la valeur BRUTE dans le déclencheur tant qu'on ne lui donne pas de projection
 * (le contenu d'un `<SelectItem>` ne sert qu'à la liste) : sans ces tables, le champ afficherait
 * « request » ou « stopRow ».
 */
const LIBELLES_CIBLE: Record<string, string> = {
  request: "csvFlow.designer.targetRequest",
  sequence: "csvFlow.designer.targetSequence",
  capability: "csvFlow.designer.targetCapability",
};

const LIBELLES_ERREUR: Record<string, string> = {
  stopRow: "csvFlow.designer.onErrorStopRow",
  continue: "csvFlow.designer.onErrorContinue",
};

const LIBELLES_SOURCE: Record<string, string> = {
  none: "csvFlow.designer.sourceNone",
  column: "csvFlow.designer.sourceColumn",
  output: "csvFlow.designer.sourceOutput",
  constant: "csvFlow.designer.sourceConstant",
};

type DraftState = {
  nom: string;
  description: string;
  steps: CsvFlowStep[];
};

function etapeVide(): CsvFlowStep {
  return { target: { kind: "request", id: "" }, mappings: [], outputs: [], onError: "stopRow" };
}

function initialDraft(flow: CsvFlow | null): DraftState {
  if (!flow) return { nom: "", description: "", steps: [etapeVide()] };
  return {
    nom: flow.nom,
    description: flow.description ?? "",
    // Copie en profondeur : le brouillon ne doit pas muter l'objet du cache de requêtes.
    steps: flow.steps.map((s) => ({
      ...s,
      target: { ...s.target },
      mappings: s.mappings.map((m) => ({ param: m.param, source: { ...m.source } })),
      outputs: s.outputs.map((o) => ({ ...o })),
    })),
  };
}

export function CsvFlowEditor({
  solutionId,
  flow,
  requests,
  sequences,
  capabilities,
  onSaved,
  onDeleted,
}: {
  solutionId: string;
  flow: CsvFlow | null;
  requests: ApiRequest[];
  sequences: ApiSequence[];
  capabilities: ApiCapability[];
  onSaved: (id: string) => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const getErrorMessage = useApiErrorMessage();
  const isEdit = !!flow;

  const [draft, setDraft] = useState<DraftState>(() => initialDraft(flow));
  const initialSnapshot = useRef(JSON.stringify(initialDraft(flow)));
  const [diagrammeOuvert, setDiagrammeOuvert] = useState(false);

  const createFlow = useCreateCsvFlow(solutionId);
  const updateFlow = useUpdateCsvFlow();
  const deleteFlow = useDeleteCsvFlow();
  const duplicateFlow = useDuplicateCsvFlow();

  const dirty = JSON.stringify(draft) !== initialSnapshot.current;
  const catalogue = useMemo(() => ({ requests, sequences, capabilities }), [requests, sequences, capabilities]);

  /** Cible résolue de chaque étape : ses paramètres déclarés et ses champs extraits. */
  const cibles = useMemo(
    () => draft.steps.map((step) => resoudreCible(step.target, catalogue)),
    [draft.steps, catalogue]
  );

  function patch(p: Partial<DraftState>) {
    setDraft((prev) => ({ ...prev, ...p }));
  }

  function patchStep(index: number, p: Partial<CsvFlowStep>) {
    patch({ steps: draft.steps.map((s, i) => (i === index ? { ...s, ...p } : s)) });
  }

  /** Changer de type de cible remet à zéro les correspondances : les paramètres ne sont plus les mêmes. */
  function setTargetKind(index: number, kind: CsvStepTarget["kind"]) {
    const target: CsvStepTarget = kind === "capability" ? { kind, key: "" } : { kind, id: "" };
    patchStep(index, { target, mappings: [] });
  }

  function setTargetValue(index: number, valeur: string) {
    const courant = draft.steps[index].target;
    const target: CsvStepTarget =
      courant.kind === "capability" ? { kind: "capability", key: valeur } : { kind: courant.kind, id: valeur };
    patchStep(index, { target, mappings: [] });
  }

  function setSource(index: number, param: string, source: CsvStepSource | null) {
    const autres = draft.steps[index].mappings.filter((m) => m.param !== param);
    patchStep(index, { mappings: source ? [...autres, { param, source }] : autres });
  }

  /** Alias produits par les étapes PRÉCÉDENTES : seuls ceux-là peuvent alimenter cette étape. */
  function aliasDisponibles(uptoIndex: number): string[] {
    const alias: string[] = [];
    for (let i = 0; i < uptoIndex; i += 1) {
      for (const output of draft.steps[i].outputs) if (!alias.includes(output.as)) alias.push(output.as);
    }
    return alias;
  }

  function handleDrop(dragId: string, target: SortableDropTarget) {
    const ordre = applyDropToGroups(
      [{ groupId: STEP_GROUP, ids: draft.steps.map((_, i) => String(i)) }],
      dragId,
      target
    );
    patch({ steps: ordre.map((o) => draft.steps[Number(o.id)]) });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      nom: draft.nom.trim(),
      description: draft.description.trim() || null,
      steps: draft.steps,
    };
    try {
      if (isEdit) {
        const maj = await updateFlow.mutateAsync({ id: flow!.id, data: payload });
        toast.success(t("csvFlow.designer.saveSuccess"));
        initialSnapshot.current = JSON.stringify(draft);
        onSaved(maj.id);
      } else {
        const cree = await createFlow.mutateAsync(payload);
        toast.success(t("csvFlow.designer.createSuccess"));
        onSaved(cree.id);
      }
    } catch (err) {
      toast.error(getErrorMessage(err, "csvFlow.designer.saveFailed"));
    }
  }

  async function onDelete() {
    try {
      await deleteFlow.mutateAsync(flow!.id);
      toast.success(t("csvFlow.designer.deleteSuccess"));
      onDeleted();
    } catch (err) {
      toast.error(getErrorMessage(err, "csvFlow.designer.deleteFailed"));
    }
  }

  async function onDuplicate() {
    try {
      const copie = await duplicateFlow.mutateAsync({ id: flow!.id, suffixe: t("common.copySuffix") });
      toast.success(t("common.duplicateSuccess", { name: copie.nom }));
      onSaved(copie.id);
    } catch (err) {
      toast.error(getErrorMessage(err, "common.duplicateFailed"));
    }
  }

  const requestOptions = useMemo(() => requests.map((r) => ({ value: r.id, label: r.nom })), [requests]);
  const sequenceOptions = useMemo(() => sequences.map((s) => ({ value: s.id, label: s.nom })), [sequences]);
  const capabilityOptions = useMemo(
    () => capabilities.map((c) => ({ value: c.cle, label: `${c.cle} — ${c.label}` })),
    [capabilities]
  );

  const isSaving = createFlow.isPending || updateFlow.isPending;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <Badge variant="outline">{t("csvFlow.designer.badge")}</Badge>
        <span className="min-w-0 flex-1 truncate font-medium">
          {draft.nom.trim() || t("csvFlow.designer.newTitle")}
        </span>
        {dirty && <span className="text-xs text-amber-600 dark:text-amber-400">{t("apiCatalog.unsavedChanges")}</span>}
        <Button type="submit" form="csv-flow-form" size="sm" disabled={isSaving}>
          {isEdit ? t("common.save") : t("common.create")}
        </Button>
        {isEdit && <DuplicateButton dirty={dirty} onDuplicate={onDuplicate} />}
        {isEdit && (
          <ConfirmDeleteButton
            onConfirm={onDelete}
            title={t("csvFlow.designer.deleteTitle")}
            description={t("csvFlow.designer.deleteConfirm")}
          />
        )}
      </div>

      <div className="@container min-h-0 flex-1 overflow-y-auto p-4">
        <form id="csv-flow-form" onSubmit={onSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 @md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="csv-flow-nom">{t("csvFlow.designer.nameLabel")}</Label>
              <Input id="csv-flow-nom" value={draft.nom} onChange={(e) => patch({ nom: e.target.value })} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="csv-flow-desc">{t("apiCatalog.general.descriptionLabel")}</Label>
              <Input
                id="csv-flow-desc"
                value={draft.description}
                onChange={(e) => patch({ description: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-3">
            <Label>{t("csvFlow.designer.stepsTitle")}</Label>
            <p className="text-xs text-muted-foreground">{t("csvFlow.designer.stepsHint")}</p>

            <SortableProvider onDrop={handleDrop}>
              {draft.steps.map((step, index) => {
                const cible = cibles[index];
                const alias = aliasDisponibles(index);
                const valeurCible = step.target.kind === "capability" ? step.target.key : step.target.id;

                return (
                  <SortableRow key={index} id={String(index)} groupId={STEP_GROUP} className="block">
                    {index > 0 && (
                      <div className="flex items-center justify-center py-1 text-muted-foreground">
                        <ArrowDown className="size-4" />
                      </div>
                    )}
                    <div className="space-y-3 rounded-md border p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary">{index + 1}</Badge>
                        <Select
                          value={step.target.kind}
                          onValueChange={(v) => setTargetKind(index, v as CsvStepTarget["kind"])}
                        >
                          <SelectTrigger className="w-36">
                            {/* Base UI rend la VALEUR brute par défaut : sans cette projection,
                                le déclencheur afficherait « request » au lieu de « Requête ». */}
                            <SelectValue>{(v: string) => t(LIBELLES_CIBLE[v] ?? v)}</SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="request">{t("csvFlow.designer.targetRequest")}</SelectItem>
                            <SelectItem value="sequence">{t("csvFlow.designer.targetSequence")}</SelectItem>
                            <SelectItem value="capability">{t("csvFlow.designer.targetCapability")}</SelectItem>
                          </SelectContent>
                        </Select>
                        {cible.method && <MethodBadge method={cible.method as ApiRequest["method"]} />}
                        <div className="min-w-48 flex-1">
                          <SearchableSelect
                            value={valeurCible}
                            onValueChange={(v) => setTargetValue(index, v)}
                            className="w-full"
                            placeholder={t("csvFlow.designer.pickTarget")}
                            options={
                              step.target.kind === "request"
                                ? requestOptions
                                : step.target.kind === "sequence"
                                  ? sequenceOptions
                                  : capabilityOptions
                            }
                          />
                        </div>
                        {draft.steps.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => patch({ steps: draft.steps.filter((_, i) => i !== index) })}
                          >
                            <Trash2 />
                          </Button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2">
                        <div className="space-y-1">
                          <Label className="text-xs">{t("csvFlow.designer.stepNameLabel")}</Label>
                          <Input
                            value={step.nom ?? ""}
                            placeholder={cible.label ?? ""}
                            onChange={(e) => patchStep(index, { nom: e.target.value || undefined })}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">{t("csvFlow.designer.onErrorLabel")}</Label>
                          <Select
                            value={step.onError}
                            onValueChange={(v) => patchStep(index, { onError: v as CsvFlowStep["onError"] })}
                          >
                            <SelectTrigger className="w-full">
                              <SelectValue>{(v: string) => t(LIBELLES_ERREUR[v] ?? v)}</SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="stopRow">{t("csvFlow.designer.onErrorStopRow")}</SelectItem>
                              <SelectItem value="continue">{t("csvFlow.designer.onErrorContinue")}</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      {/* Correspondances : ce qui alimente chaque paramètre déclaré. */}
                      {!cible.label ? (
                        <p className="text-xs text-muted-foreground">{t("csvFlow.designer.targetUnresolved")}</p>
                      ) : cible.params.length === 0 ? (
                        <p className="text-xs text-muted-foreground">{t("csvFlow.designer.noParams")}</p>
                      ) : (
                        <div className="space-y-2">
                          <p className="text-xs font-medium">{t("csvFlow.designer.mappingsTitle")}</p>
                          {cible.params.map((param) => {
                            const mapping = step.mappings.find((m) => m.param === param.cle);
                            const kind = mapping?.source.kind ?? "none";
                            return (
                              <div key={param.cle} className="flex flex-wrap items-center gap-2">
                                <span className="w-40 shrink-0 truncate font-mono text-xs" title={param.cle}>
                                  {param.cle}
                                  {param.required && <span className="text-destructive"> *</span>}
                                </span>
                                <span className="text-muted-foreground">←</span>
                                <Select
                                  value={kind}
                                  onValueChange={(v) => {
                                    if (v === "none") return setSource(index, param.cle, null);
                                    if (v === "column") return setSource(index, param.cle, { kind: "column", name: "" });
                                    if (v === "constant")
                                      return setSource(index, param.cle, { kind: "constant", value: "" });
                                    setSource(index, param.cle, { kind: "output", alias: alias[0] ?? "" });
                                  }}
                                >
                                  <SelectTrigger className="w-36">
                                    <SelectValue>{(v: string) => t(LIBELLES_SOURCE[v] ?? v)}</SelectValue>
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="none">{t("csvFlow.designer.sourceNone")}</SelectItem>
                                    <SelectItem value="column">{t("csvFlow.designer.sourceColumn")}</SelectItem>
                                    <SelectItem value="output" disabled={alias.length === 0}>
                                      {t("csvFlow.designer.sourceOutput")}
                                    </SelectItem>
                                    <SelectItem value="constant">{t("csvFlow.designer.sourceConstant")}</SelectItem>
                                  </SelectContent>
                                </Select>

                                {mapping?.source.kind === "column" && (
                                  <Input
                                    className="min-w-40 flex-1"
                                    value={mapping.source.name}
                                    placeholder={t("csvFlow.designer.columnPlaceholder")}
                                    onChange={(e) =>
                                      setSource(index, param.cle, { kind: "column", name: e.target.value })
                                    }
                                  />
                                )}
                                {mapping?.source.kind === "constant" && (
                                  <Input
                                    className="min-w-40 flex-1"
                                    value={mapping.source.value}
                                    placeholder={t("csvFlow.designer.constantPlaceholder")}
                                    onChange={(e) =>
                                      setSource(index, param.cle, { kind: "constant", value: e.target.value })
                                    }
                                  />
                                )}
                                {mapping?.source.kind === "output" && (
                                  <div className="min-w-40 flex-1">
                                    <SearchableSelect
                                      value={mapping.source.alias}
                                      onValueChange={(v) => setSource(index, param.cle, { kind: "output", alias: v })}
                                      className="w-full"
                                      placeholder={t("csvFlow.designer.pickAlias")}
                                      options={alias.map((a) => ({ value: a, label: a }))}
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Sorties : ce que l'étape rend disponible aux suivantes, pour la MÊME ligne. */}
                      <div className="space-y-2">
                        <p className="text-xs font-medium">{t("csvFlow.designer.outputsTitle")}</p>
                        {step.outputs.map((output, oIndex) => (
                          <div key={oIndex} className="flex flex-wrap items-center gap-2">
                            <Input
                              className="w-40"
                              value={output.as}
                              placeholder={t("csvFlow.designer.aliasPlaceholder")}
                              onChange={(e) =>
                                patchStep(index, {
                                  outputs: step.outputs.map((o, i) =>
                                    i === oIndex ? { ...o, as: e.target.value } : o
                                  ),
                                })
                              }
                            />
                            <span className="text-muted-foreground">←</span>
                            <PathCombobox
                              className="min-w-40 flex-1"
                              size="sm"
                              value={output.fromPath}
                              options={cible.fields}
                              placeholder={t("csvFlow.designer.pathPlaceholder")}
                              onValueChange={(fromPath) =>
                                patchStep(index, {
                                  outputs: step.outputs.map((o, i) => (i === oIndex ? { ...o, fromPath } : o)),
                                })
                              }
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() =>
                                patchStep(index, { outputs: step.outputs.filter((_, i) => i !== oIndex) })
                              }
                            >
                              <Trash2 />
                            </Button>
                          </div>
                        ))}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => patchStep(index, { outputs: [...step.outputs, { as: "", fromPath: "" }] })}
                        >
                          <Plus /> {t("csvFlow.designer.addOutput")}
                        </Button>
                      </div>
                    </div>
                  </SortableRow>
                );
              })}
            </SortableProvider>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => patch({ steps: [...draft.steps, etapeVide()] })}
            >
              <Plus /> {t("csvFlow.designer.addStep")}
            </Button>
          </div>
        </form>

        {/* Vue d'ensemble : lecture seule, l'ordre se règle dans la liste ci-dessus. */}
        <div className="mt-4 rounded-md border">
          <button
            type="button"
            onClick={() => setDiagrammeOuvert(!diagrammeOuvert)}
            className="flex w-full items-center gap-2 px-3 py-2 text-sm font-medium"
          >
            {diagrammeOuvert ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            {t("csvFlow.designer.diagramTitle")}
          </button>
          {diagrammeOuvert && (
            <div className="border-t p-3">
              <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                <CsvFlowDiagram
                  steps={draft.steps.map((step, index) => ({
                    label: step.nom || cibles[index].label || t("csvFlow.designer.unresolvedStep"),
                    method: cibles[index].method,
                    columns: step.mappings
                      .filter((m) => m.source.kind === "column")
                      .map((m) => (m.source as { name: string }).name)
                      .filter(Boolean),
                    outputs: step.outputs.map((o) => o.as).filter(Boolean),
                  }))}
                />
              </Suspense>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
