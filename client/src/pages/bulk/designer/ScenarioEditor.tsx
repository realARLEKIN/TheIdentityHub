import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ArrowDown, ArrowLeft, ArrowUp, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { DuplicateButton } from "@/components/DuplicateButton";
import {
  useCreateBulkScenario,
  useDeleteBulkScenario,
  useDuplicateBulkScenario,
  useUpdateBulkScenario,
} from "@/hooks/useBulkOperations";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { cn } from "@/lib/utils";
import type { CatalogueBulk } from "@/lib/bulk/target";
import { cheminDans, decouper, deplacer, etapeA, inserer, listeA, remplacer, supprimer } from "@/lib/bulk/tree";
import type { BulkScenario, BulkStep } from "@/lib/types";
import { UnsavedChangesGuard } from "@/hooks/useUnsavedChanges";
import { SaveButton } from "@/components/SaveButton";
import { UnsavedChangesDialog } from "@/components/UnsavedChangesGuard";
import { DRAG_MIME, ScenarioFlow } from "./ScenarioFlow";
import { StepInspector } from "./StepInspector";
import { KIND_STYLE, nouvelleEtape, STEP_KINDS, useDescribeStep, type StepKind } from "./stepKinds";

type DraftState = { name: string; description: string; steps: BulkStep[] };

function initialDraft(scenario: BulkScenario | null): DraftState {
  if (!scenario) return { name: "", description: "", steps: [nouvelleEtape("request", [])] };
  // Copie en profondeur : le brouillon ne doit pas muter l'objet du cache de requêtes.
  return { name: scenario.name, description: scenario.description ?? "", steps: structuredClone(scenario.steps) };
}

/**
 * Concepteur d'un scénario : un schéma disposé automatiquement (de haut en bas), une palette
 * d'étapes à glisser sur un +, et l'inspecteur de l'étape sélectionnée.
 */
export function ScenarioEditor({
  scenario,
  catalogue,
  onBack,
  onDirtyChange,
  onRun,
  onSaved,
  onDeleted,
}: {
  scenario: BulkScenario | null;
  catalogue: CatalogueBulk;
  onBack: () => void;
  /** Prévient la page : un changement d'onglet doit alors demander confirmation. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Absent pour un scénario pas encore créé. */
  onRun?: () => void;
  onSaved: (id: string) => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const getErrorMessage = useApiErrorMessage();
  const isEdit = !!scenario;

  const [draft, setDraft] = useState<DraftState>(() => initialDraft(scenario));
  const initialSnapshot = useRef(JSON.stringify(initialDraft(scenario)));
  const [selected, setSelected] = useState<string | null>(null);
  const [armed, setArmed] = useState<StepKind | null>(null);
  // « Tous les scénarios » ne change pas de route : la garde de navigation ne le voit pas.
  const [confirmerRetour, setConfirmerRetour] = useState(false);
  const describe = useDescribeStep(catalogue);

  const createScenario = useCreateBulkScenario();
  const updateScenario = useUpdateBulkScenario();
  const deleteScenario = useDeleteBulkScenario();
  const duplicateScenario = useDuplicateBulkScenario();

  const dirty = JSON.stringify(draft) !== initialSnapshot.current;
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  // Démonté (retour, suppression, autre onglet) : plus rien à protéger.
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const etapeSelectionnee = selected ? etapeA(draft.steps, selected) : undefined;

  const insertKinds = useMemo(
    () => STEP_KINDS.map((k) => ({ key: k, label: t(`bulk.flow.kinds.${k}`), dot: KIND_STYLE[k].dot })),
    [t]
  );

  function patch(p: Partial<DraftState>) {
    setDraft((prev) => ({ ...prev, ...p }));
  }

  function inserer_(liste: string, index: number, kind: string) {
    const step = nouvelleEtape(kind as StepKind, draft.steps);
    patch({ steps: inserer(draft.steps, liste, index, step) });
    setSelected(cheminDans(liste, index));
    setArmed(null);
  }

  /** Dépôt sur un + : une étape neuve de la palette, ou une étape déplacée (avec ses branches). */
  function deposer(liste: string, index: number, data: string) {
    if (data.startsWith("new:")) return inserer_(liste, index, data.slice(4));
    if (data.startsWith("move:")) {
      const r = deplacer(draft.steps, data.slice(5), liste, index);
      if (!r) return toast.error(t("bulk.flow.moveIntoItself"));
      patch({ steps: r.steps });
      setSelected(r.path);
    }
  }

  /** Retire l'étape sélectionnée (avec ses branches) ; « Annuler » remet le schéma d'avant. */
  function retirer() {
    if (!selected) return;
    const avant = draft.steps;
    const chemin = selected;
    patch({ steps: supprimer(avant, chemin) });
    setSelected(null);
    toast(t("bulk.flow.stepRemoved"), {
      action: {
        label: t("bulk.flow.undo"),
        onClick: () => {
          patch({ steps: avant });
          setSelected(chemin);
        },
      },
    });
  }

  // Retour arrière / Suppr retire l'étape sélectionnée, Échap désarme la palette — sauf pendant
  // une saisie ou dans une boîte de dialogue, où ces touches gardent leur sens habituel.
  const retirerRef = useRef(retirer);
  retirerRef.current = retirer;
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const cible = e.target as HTMLElement | null;
      if (cible?.closest("input, textarea, select, [contenteditable=true], [role=combobox], [role=dialog], [role=listbox], [role=menu]")) return;
      if (e.key === "Escape") {
        setArmed(null);
        setSelected(null);
      } else if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        retirerRef.current();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  /** Monter / descendre dans la même liste : l'équivalent clavier du glisser-déposer. */
  function decaler(delta: -1 | 1) {
    if (!selected) return;
    const { liste, index } = decouper(selected);
    const r = deplacer(draft.steps, selected, liste, delta < 0 ? index - 1 : index + 2);
    if (!r) return;
    patch({ steps: r.steps });
    setSelected(r.path);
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

  const isSaving = createScenario.isPending || updateScenario.isPending;
  const position = selected ? decouper(selected) : null;
  const tailleListe = position ? (listeA(draft.steps, position.liste)?.length ?? 0) : 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <UnsavedChangesGuard dirty={dirty} />
      <UnsavedChangesDialog
        open={confirmerRetour}
        onKeepEditing={() => setConfirmerRetour(false)}
        onDiscard={() => {
          setConfirmerRetour(false);
          onBack();
        }}
      />
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <Button type="button" variant="ghost" size="sm" onClick={() => (dirty ? setConfirmerRetour(true) : onBack())}>
          <ArrowLeft /> {t("bulk.designer.backToList")}
        </Button>
        <Badge variant="outline">{t("bulk.designer.badge")}</Badge>
        <span className="min-w-0 flex-1 truncate font-medium">
          {draft.name.trim() || t("bulk.designer.newTitle")}
        </span>
        {dirty && <span className="text-xs text-warning">{t("apiCatalog.unsavedChanges")}</span>}
        {onRun && (
          <Button type="button" variant="outline" size="sm" onClick={onRun} disabled={dirty} title={dirty ? t("apiCatalog.unsavedChanges") : undefined}>
            <Play /> {t("bulk.designer.runIt")}
          </Button>
        )}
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

      {/* Le schéma prend toute la hauteur restante ; en dessous de 36rem, c'est la page qui défile. */}
      <div className="@container flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
        <form id="bulk-scenario-form" onSubmit={onSubmit} className="flex min-h-[36rem] flex-1 flex-col gap-4">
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

          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <Label>{t("bulk.designer.stepsTitle")}</Label>
            <p className="text-xs text-muted-foreground">{t("bulk.flow.hint")}</p>

            <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 @4xl:grid-cols-[minmax(0,1fr)_22rem]">
              <div className="flex min-h-96 min-w-0 flex-col rounded-lg border">
                <div className="flex flex-wrap items-center gap-1.5 border-b p-2" role="toolbar" aria-label={t("bulk.flow.palette")}>
                  {STEP_KINDS.map((k) => (
                    <Button
                      key={k}
                      type="button"
                      variant="outline"
                      size="sm"
                      draggable
                      aria-pressed={armed === k}
                      onDragStart={(e: React.DragEvent) => {
                        e.dataTransfer.setData(DRAG_MIME, `new:${k}`);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onClick={() => setArmed(armed === k ? null : k)}
                      className={cn("cursor-grab", armed === k && "border-primary bg-primary/10")}
                    >
                      <span className={cn("size-2.5 rounded-sm", KIND_STYLE[k].dot)} />
                      {t(`bulk.flow.kinds.${k}`)}
                    </Button>
                  ))}
                  {armed && (
                    <span className="text-xs text-muted-foreground">{t("bulk.flow.armedHint", { kind: t(`bulk.flow.kinds.${armed}`) })}</span>
                  )}
                </div>
                <div className="min-h-0 flex-1 overflow-auto bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] [background-size:16px_16px] p-2">
                  <ScenarioFlow
                    steps={draft.steps}
                    describe={describe}
                    startLabel={t("bulk.flow.start")}
                    endLabel={t("bulk.flow.end")}
                    selected={selected}
                    onSelect={setSelected}
                    insertKinds={insertKinds}
                    armed={armed}
                    onInsert={inserer_}
                    onDropData={deposer}
                  />
                </div>
              </div>

              <div className="min-h-0 overflow-y-auto rounded-lg border p-3">
                {etapeSelectionnee && selected && position ? (
                  <>
                    <div className="mb-3 flex justify-end gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t("bulk.flow.moveUp")}
                        title={t("bulk.flow.moveUp")}
                        disabled={position.index === 0}
                        onClick={() => decaler(-1)}
                      >
                        <ArrowUp />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t("bulk.flow.moveDown")}
                        title={t("bulk.flow.moveDown")}
                        disabled={position.index >= tailleListe - 1}
                        onClick={() => decaler(1)}
                      >
                        <ArrowDown />
                      </Button>
                    </div>
                    <StepInspector
                      key={selected}
                      step={etapeSelectionnee}
                      path={selected}
                      steps={draft.steps}
                      catalogue={catalogue}
                      onChange={(step) => patch({ steps: remplacer(draft.steps, selected, step) })}
                      onDelete={retirer}
                    />
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">{t("bulk.flow.selectHint")}</p>
                )}
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
