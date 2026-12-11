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
import { applyDropToGroups, SortableProvider, SortableRow, type SortableDropTarget } from "@/components/Sortable";
import {
  useCreateBulkScenario,
  useDeleteBulkScenario,
  useDuplicateBulkScenario,
  useUpdateBulkScenario,
} from "@/hooks/useBulkOperations";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { resoudreCible, solutionsImplementant, type CatalogueBulk } from "@/lib/bulk/target";
import type { ApiRequest, BulkScenario, BulkStep, BulkStepSource, BulkStepTarget } from "@/lib/types";
import { MethodBadge } from "@/pages/admin/api-catalog/MethodBadge";
import { UnsavedChangesGuard } from "@/hooks/useUnsavedChanges";
import { SaveButton } from "@/components/SaveButton";

/** Le diagramme embarque le moteur de rendu de graphe : chargé seulement quand on le déplie. */
const ScenarioDiagram = lazy(() => import("./ScenarioDiagram").then((m) => ({ default: m.ScenarioDiagram })));

const STEP_GROUP = "bulk-steps";
/** Miroir de WAIT_MAX_SECONDS côté serveur. */
const WAIT_MAX_SECONDS = 300;

/**
 * Libellés des valeurs de listes déroulantes.
 *
 * Base UI affiche la valeur BRUTE dans le déclencheur tant qu'on ne lui donne pas de projection
 * (le contenu d'un `<SelectItem>` ne sert qu'à la liste) : sans ces tables, le champ afficherait
 * « request » ou « stopRow ».
 */
const LIBELLES_CIBLE: Record<string, string> = {
  request: "bulk.designer.targetRequest",
  sequence: "bulk.designer.targetSequence",
  capability: "bulk.designer.targetCapability",
  wait: "bulk.designer.targetWait",
};

const LIBELLES_ERREUR: Record<string, string> = {
  stopRow: "bulk.designer.onErrorStopRow",
  continue: "bulk.designer.onErrorContinue",
};

const LIBELLES_SOURCE: Record<string, string> = {
  none: "bulk.designer.sourceNone",
  column: "bulk.designer.sourceColumn",
  output: "bulk.designer.sourceOutput",
  constant: "bulk.designer.sourceConstant",
};

/** Valeur du sélecteur « servie par » quand aucune solution n'est épinglée. */
const AUTO = "__auto";

type DraftState = { name: string; description: string; steps: BulkStep[] };

function etapeVide(): BulkStep {
  return { target: { kind: "request", id: "" }, mappings: [], outputs: [], onError: "stopRow" };
}

function initialDraft(scenario: BulkScenario | null): DraftState {
  if (!scenario) return { name: "", description: "", steps: [etapeVide()] };
  return {
    name: scenario.name,
    description: scenario.description ?? "",
    // Copie en profondeur : le brouillon ne doit pas muter l'objet du cache de requêtes.
    steps: scenario.steps.map((s) => ({
      ...s,
      target: { ...s.target },
      mappings: s.mappings.map((m) => ({ param: m.param, source: { ...m.source } })),
      outputs: s.outputs.map((o) => ({ ...o })),
    })),
  };
}

export function ScenarioEditor({
  scenario,
  catalogue,
  onSaved,
  onDeleted,
}: {
  scenario: BulkScenario | null;
  catalogue: CatalogueBulk;
  onSaved: (id: string) => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const getErrorMessage = useApiErrorMessage();
  const isEdit = !!scenario;

  const [draft, setDraft] = useState<DraftState>(() => initialDraft(scenario));
  const initialSnapshot = useRef(JSON.stringify(initialDraft(scenario)));
  const [diagrammeOuvert, setDiagrammeOuvert] = useState(false);

  const createScenario = useCreateBulkScenario();
  const updateScenario = useUpdateBulkScenario();
  const deleteScenario = useDeleteBulkScenario();
  const duplicateScenario = useDuplicateBulkScenario();

  const dirty = JSON.stringify(draft) !== initialSnapshot.current;

  /** Cible résolue de chaque étape : sa solution, ses paramètres déclarés, ses champs extraits. */
  const cibles = useMemo(
    () => draft.steps.map((step) => resoudreCible(step.target, catalogue)),
    [draft.steps, catalogue]
  );

  function patch(p: Partial<DraftState>) {
    setDraft((prev) => ({ ...prev, ...p }));
  }

  function patchStep(index: number, p: Partial<BulkStep>) {
    patch({ steps: draft.steps.map((s, i) => (i === index ? { ...s, ...p } : s)) });
  }

  /** Changer de type de cible remet à zéro les correspondances : les paramètres diffèrent. */
  function setTargetKind(index: number, kind: BulkStepTarget["kind"]) {
    const target: BulkStepTarget =
      kind === "wait" ? { kind, seconds: 5 } : kind === "capability" ? { kind, key: "" } : { kind, id: "" };
    // Une attente ne produit rien : ses sorties n'auraient aucune valeur à exposer.
    patchStep(index, { target, mappings: [], ...(kind === "wait" ? { outputs: [] } : {}) });
  }

  function setTargetValue(index: number, value: string) {
    const courant = draft.steps[index].target;
    if (courant.kind === "wait") return;
    const target: BulkStepTarget =
      courant.kind === "capability" ? { kind: "capability", key: value } : { kind: courant.kind, id: value };
    patchStep(index, { target, mappings: [] });
  }

  function setSource(index: number, param: string, source: BulkStepSource | null) {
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
    const position = applyDropToGroups(
      [{ groupId: STEP_GROUP, ids: draft.steps.map((_, i) => String(i)) }],
      dragId,
      target
    );
    patch({ steps: position.map((o) => draft.steps[Number(o.id)]) });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      name: draft.name.trim(),
      description: draft.description.trim() || null,
      steps: draft.steps,
    };
    try {
      if (isEdit) {
        const maj = await updateScenario.mutateAsync({ id: scenario!.id, data: payload });
        toast.success(t("bulk.designer.saveSuccess"));
        initialSnapshot.current = JSON.stringify(draft);
        onSaved(maj.id);
      } else {
        const cree = await createScenario.mutateAsync(payload);
        toast.success(t("bulk.designer.createSuccess"));
        onSaved(cree.id);
      }
    } catch (err) {
      toast.error(getErrorMessage(err, "bulk.designer.saveFailed"));
    }
  }

  async function onDelete() {
    try {
      await deleteScenario.mutateAsync(scenario!.id);
      toast.success(t("bulk.designer.deleteSuccess"));
      onDeleted();
    } catch (err) {
      toast.error(getErrorMessage(err, "bulk.designer.deleteFailed"));
    }
  }

  async function onDuplicate() {
    try {
      const copie = await duplicateScenario.mutateAsync({ id: scenario!.id, suffix: t("common.copySuffix") });
      toast.success(t("common.duplicateSuccess", { name: copie.name }));
      onSaved(copie.id);
    } catch (err) {
      toast.error(getErrorMessage(err, "common.duplicateFailed"));
    }
  }

  /*
   * Les cibles sont préfixées de leur SOLUTION : un scénario peut en enchaîner plusieurs, et
   * deux solutions ont souvent une requête du même nom (« Rechercher un utilisateur »).
   */
  const nomSolution = useMemo(
    () => new Map(catalogue.solutions.map((s) => [s.id, s.name])),
    [catalogue.solutions]
  );
  const requestOptions = useMemo(
    () =>
      catalogue.requests.map((r) => ({
        value: r.id,
        label: `${nomSolution.get(r.solutionId) ?? ""} · ${r.name}`,
      })),
    [catalogue.requests, nomSolution]
  );
  const sequenceOptions = useMemo(
    () =>
      catalogue.sequences.map((s) => ({
        value: s.id,
        label: `${nomSolution.get(s.solutionId) ?? ""} · ${s.name}`,
      })),
    [catalogue.sequences, nomSolution]
  );
  const capabilityOptions = useMemo(
    () => catalogue.capabilities.map((c) => ({ value: c.key, label: `${c.key} — ${c.label}` })),
    [catalogue.capabilities]
  );

  const isSaving = createScenario.isPending || updateScenario.isPending;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <UnsavedChangesGuard dirty={dirty} />
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <Badge variant="outline">{t("bulk.designer.badge")}</Badge>
        <span className="min-w-0 flex-1 truncate font-medium">
          {draft.name.trim() || t("bulk.designer.newTitle")}
        </span>
        {dirty && <span className="text-xs text-warning">{t("apiCatalog.unsavedChanges")}</span>}
        <SaveButton saved={updateScenario.isSuccess} type="submit" form="bulk-scenario-form" size="sm" disabled={isSaving}>
          {isEdit ? t("common.save") : t("common.create")}
        </SaveButton>
        {isEdit && <DuplicateButton dirty={dirty} onDuplicate={onDuplicate} />}
        {isEdit && (
          <ConfirmDeleteButton
            onConfirm={onDelete}
            title={t("bulk.designer.deleteTitle")}
            description={t("bulk.designer.deleteConfirm")}
          />
        )}
      </div>

      <div className="@container min-h-0 flex-1 overflow-y-auto p-4">
        <form id="bulk-scenario-form" onSubmit={onSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 @md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="bulk-nom">{t("bulk.designer.nameLabel")}</Label>
              <Input id="bulk-nom" value={draft.name} onChange={(e) => patch({ name: e.target.value })} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="bulk-desc">{t("apiCatalog.general.descriptionLabel")}</Label>
              <Input
                id="bulk-desc"
                value={draft.description}
                onChange={(e) => patch({ description: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-3">
            <Label>{t("bulk.designer.stepsTitle")}</Label>
            <p className="text-xs text-muted-foreground">{t("bulk.designer.stepsHint")}</p>

            <SortableProvider onDrop={handleDrop}>
              {draft.steps.map((step, index) => {
                const cible = cibles[index];
                const alias = aliasDisponibles(index);
                const valeurCible =
                  step.target.kind === "capability" ? step.target.key : step.target.kind === "wait" ? "" : step.target.id;
                const solutionsPossibles =
                  step.target.kind === "capability" ? solutionsImplementant(step.target.key, catalogue) : [];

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
                          onValueChange={(v) => setTargetKind(index, v as BulkStepTarget["kind"])}
                        >
                          <SelectTrigger aria-label={t("a11y.targetKind", { step: index + 1 })} className="w-36">
                            <SelectValue>{(v: string) => t(LIBELLES_CIBLE[v] ?? v)}</SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="request">{t("bulk.designer.targetRequest")}</SelectItem>
                            <SelectItem value="sequence">{t("bulk.designer.targetSequence")}</SelectItem>
                            <SelectItem value="capability">{t("bulk.designer.targetCapability")}</SelectItem>
                            <SelectItem value="wait">{t("bulk.designer.targetWait")}</SelectItem>
                          </SelectContent>
                        </Select>
                        {cible.method && <MethodBadge method={cible.method as ApiRequest["method"]} />}
                        {step.target.kind === "wait" ? (
                          <div className="flex min-w-48 flex-1 items-center gap-2">
                            <Input
                              type="number"
                              min={1}
                              max={WAIT_MAX_SECONDS}
                              step={1}
                              className="w-24"
                              aria-label={t("bulk.designer.waitSeconds", { step: index + 1 })}
                              value={step.target.seconds}
                              onChange={(e) => {
                                const seconds = Math.min(WAIT_MAX_SECONDS, Math.max(1, Math.round(Number(e.target.value) || 1)));
                                patchStep(index, { target: { kind: "wait", seconds } });
                              }}
                            />
                            <span className="text-sm text-muted-foreground">{t("bulk.designer.waitUnit")}</span>
                          </div>
                        ) : (
                        <div className="min-w-48 flex-1">
                          <SearchableSelect aria-label={t("a11y.stepTarget", { step: index + 1 })}
                            value={valeurCible}
                            onValueChange={(v) => setTargetValue(index, v)}
                            className="w-full"
                            placeholder={t("bulk.designer.pickTarget")}
                            options={
                              step.target.kind === "request"
                                ? requestOptions
                                : step.target.kind === "sequence"
                                  ? sequenceOptions
                                  : capabilityOptions
                            }
                          />
                        </div>
                        )}
                        {draft.steps.length > 1 && (
                          <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")}
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => patch({ steps: draft.steps.filter((_, i) => i !== index) })}
                          >
                            <Trash2 />
                          </Button>
                        )}
                      </div>

                      {step.target.kind === "wait" ? (
                        <p className="text-xs text-muted-foreground">{t("bulk.designer.waitHint")}</p>
                      ) : (
                      <>
                      {/* Quelle solution sert l'étape — l'information clé d'un scénario qui en mêle plusieurs. */}
                      {cible.solution && (
                        <p className="text-xs text-muted-foreground">
                          {cible.solutionIndicative
                            ? t("bulk.designer.solutionAtRunTime", { name: cible.solution.name })
                            : t("bulk.designer.solutionFixed", { name: cible.solution.name })}
                        </p>
                      )}

                      {/* Épinglage : seulement utile quand plusieurs solutions implémentent la clé. */}
                      {step.target.kind === "capability" && solutionsPossibles.length > 1 && (
                        <div className="space-y-1">
                          <Label className="text-xs">{t("bulk.designer.servedByLabel")}</Label>
                          <SearchableSelect aria-label={t("bulk.designer.servedByLabel")}
                            value={step.target.solutionId ?? AUTO}
                            onValueChange={(v) =>
                              patchStep(index, {
                                target: {
                                  kind: "capability",
                                  key: (step.target as { key: string }).key,
                                  solutionId: v === AUTO ? null : v,
                                },
                              })
                            }
                            className="w-full"
                            options={[
                              { value: AUTO, label: t("bulk.designer.servedByAuto") },
                              ...solutionsPossibles.map((s) => ({ value: s.id, label: s.name })),
                            ]}
                          />
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2">
                        <div className="space-y-1">
                          <Label className="text-xs">{t("bulk.designer.stepNameLabel")}</Label>
                          <Input
                            value={step.name ?? ""}
                            placeholder={cible.label ?? ""}
                            onChange={(e) => patchStep(index, { name: e.target.value || undefined })}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">{t("bulk.designer.onErrorLabel")}</Label>
                          <Select
                            value={step.onError}
                            onValueChange={(v) => patchStep(index, { onError: v as BulkStep["onError"] })}
                          >
                            <SelectTrigger aria-label={t("bulk.designer.onErrorLabel")} className="w-full">
                              <SelectValue>{(v: string) => t(LIBELLES_ERREUR[v] ?? v)}</SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="stopRow">{t("bulk.designer.onErrorStopRow")}</SelectItem>
                              <SelectItem value="continue">{t("bulk.designer.onErrorContinue")}</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      {/* Correspondances : ce qui alimente chaque paramètre déclaré. */}
                      {!cible.label ? (
                        <p className="text-xs text-muted-foreground">{t("bulk.designer.targetUnresolved")}</p>
                      ) : cible.params.length === 0 ? (
                        <p className="text-xs text-muted-foreground">{t("bulk.designer.noParams")}</p>
                      ) : (
                        <div className="space-y-2">
                          <p className="text-xs font-medium">{t("bulk.designer.mappingsTitle")}</p>
                          {cible.params.map((param) => {
                            const mapping = step.mappings.find((m) => m.param === param.key);
                            const kind = mapping?.source.kind ?? "none";
                            return (
                              <div key={param.key} className="flex flex-wrap items-center gap-2">
                                <span className="w-40 shrink-0 truncate font-mono text-xs" title={param.key}>
                                  {param.key}
                                  {param.required && <span className="text-destructive"> *</span>}
                                </span>
                                <span className="text-muted-foreground">←</span>
                                <Select
                                  value={kind}
                                  onValueChange={(v) => {
                                    if (v === "none") return setSource(index, param.key, null);
                                    if (v === "column") return setSource(index, param.key, { kind: "column", name: "" });
                                    if (v === "constant")
                                      return setSource(index, param.key, { kind: "constant", value: "" });
                                    setSource(index, param.key, { kind: "output", alias: alias[0] ?? "" });
                                  }}
                                >
                                  <SelectTrigger aria-label={t("a11y.valueSource", { name: param.key })} className="w-36">
                                    <SelectValue>{(v: string) => t(LIBELLES_SOURCE[v] ?? v)}</SelectValue>
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="none">{t("bulk.designer.sourceNone")}</SelectItem>
                                    <SelectItem value="column">{t("bulk.designer.sourceColumn")}</SelectItem>
                                    <SelectItem value="output" disabled={alias.length === 0}>
                                      {t("bulk.designer.sourceOutput")}
                                    </SelectItem>
                                    <SelectItem value="constant">{t("bulk.designer.sourceConstant")}</SelectItem>
                                  </SelectContent>
                                </Select>

                                {mapping?.source.kind === "column" && (
                                  <Input
                                    className="min-w-40 flex-1"
                                    value={mapping.source.name}
                                    placeholder={t("bulk.designer.columnPlaceholder")}
                                    onChange={(e) =>
                                      setSource(index, param.key, { kind: "column", name: e.target.value })
                                    }
                                  />
                                )}
                                {mapping?.source.kind === "constant" && (
                                  <Input
                                    className="min-w-40 flex-1"
                                    value={mapping.source.value}
                                    placeholder={t(param.type === "file" ? "bulk.designer.fileConstantPlaceholder" : "bulk.designer.constantPlaceholder")}
                                    onChange={(e) =>
                                      setSource(index, param.key, { kind: "constant", value: e.target.value })
                                    }
                                  />
                                )}
                                {mapping?.source.kind === "output" && (
                                  <div className="min-w-40 flex-1">
                                    <SearchableSelect aria-label={t("a11y.valueSource", { name: param.key })}
                                      value={mapping.source.alias}
                                      onValueChange={(v) => setSource(index, param.key, { kind: "output", alias: v })}
                                      className="w-full"
                                      placeholder={t("bulk.designer.pickAlias")}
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
                        <p className="text-xs font-medium">{t("bulk.designer.outputsTitle")}</p>
                        {step.outputs.map((output, oIndex) => (
                          <div key={oIndex} className="flex flex-wrap items-center gap-2">
                            <Input
                              className="w-40"
                              value={output.as}
                              placeholder={t("bulk.designer.aliasPlaceholder")}
                              onChange={(e) =>
                                patchStep(index, {
                                  outputs: step.outputs.map((o, i) => (i === oIndex ? { ...o, as: e.target.value } : o)),
                                })
                              }
                            />
                            <span className="text-muted-foreground">←</span>
                            <PathCombobox
                              className="min-w-40 flex-1"
                              size="sm"
                              value={output.fromPath}
                              options={cible.fields}
                              placeholder={t("bulk.designer.pathPlaceholder")}
                              onValueChange={(fromPath) =>
                                patchStep(index, {
                                  outputs: step.outputs.map((o, i) => (i === oIndex ? { ...o, fromPath } : o)),
                                })
                              }
                            />
                            <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")}
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => patchStep(index, { outputs: step.outputs.filter((_, i) => i !== oIndex) })}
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
                          <Plus /> {t("bulk.designer.addOutput")}
                        </Button>
                      </div>
                      </>
                      )}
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
              <Plus /> {t("bulk.designer.addStep")}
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
            {t("bulk.designer.diagramTitle")}
          </button>
          {diagrammeOuvert && (
            <div className="border-t p-3">
              <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                <ScenarioDiagram
                  steps={draft.steps.map((step, index) => ({
                    label:
                      step.name ||
                      (step.target.kind === "wait"
                        ? t("bulk.designer.waitLabel", { seconds: step.target.seconds })
                        : cibles[index].label || t("bulk.designer.unresolvedStep")),
                    method: cibles[index].method,
                    solution: cibles[index].solution?.name,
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
