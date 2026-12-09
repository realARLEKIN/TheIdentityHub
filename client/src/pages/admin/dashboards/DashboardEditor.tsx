import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Activity, Play, TriangleAlert, X } from "lucide-react";
import { Link } from "react-router-dom";
import {
  useCreateDashboard,
  useDeleteDashboard,
  useDuplicateDashboard,
  useRunDashboard,
  useUpdateDashboard,
} from "@/hooks/useDashboards";
import { useConsole } from "@/contexts/console-context";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { EditorPanel } from "@/components/EditorPanel";
import { DuplicateButton } from "@/components/DuplicateButton";
import { WidgetGroups } from "@/components/dashboard/WidgetGroups";
import { applyDropToGroups, SortableProvider, SortableRow, type SortableDropTarget } from "@/components/Sortable";
import { RunConfirmDialog } from "../api-catalog/RunConfirmDialog";
import { ApiError } from "@/lib/api";
import type {
  Dashboard,
  DashboardRunResult,
  DashboardWidget,
  Environnement,
  RunConfirmation,
} from "@/lib/types";
import { UnsavedChangesGuard } from "@/hooks/useUnsavedChanges";
import { SaveButton } from "@/components/SaveButton";

type DraftState = { nom: string; description: string; widgetIds: string[] };

function initialDraft(dashboard: Dashboard | null): DraftState {
  if (!dashboard) return { nom: "", description: "", widgetIds: [] };
  return { nom: dashboard.nom, description: dashboard.description ?? "", widgetIds: [...dashboard.widgetIds] };
}

const GROUP = "attached";

export function DashboardEditor({
  solutionId,
  dashboard,
  widgets,
  environnements,
  onSaved,
  onDeleted,
}: {
  solutionId: string;
  dashboard: Dashboard | null;
  /** Widgets de catalogue disponibles pour cette Solution (attachables). */
  widgets: DashboardWidget[];
  environnements: Environnement[];
  onSaved: (id: string) => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const { push, logSources } = useConsole();
  const isEdit = !!dashboard;

  const [draft, setDraft] = useState<DraftState>(() => initialDraft(dashboard));
  const snapshot = useRef(JSON.stringify(initialDraft(dashboard)));
  const [environnementId, setEnvironnementId] = useState("");
  const previewEnv = environnements.find((e) => e.id === environnementId) ?? null;
  const [result, setResult] = useState<DashboardRunResult | null>(null);
  const [confirmation, setConfirmation] = useState<RunConfirmation | null>(null);

  const createDashboard = useCreateDashboard(solutionId);
  const updateDashboard = useUpdateDashboard(solutionId);
  const deleteDashboard = useDeleteDashboard(solutionId);
  const duplicateDashboard = useDuplicateDashboard(solutionId);
  const runDashboard = useRunDashboard();

  const dirty = JSON.stringify(draft) !== snapshot.current;
  const isSaving = createDashboard.isPending || updateDashboard.isPending;

  const widgetById = new Map(widgets.map((w) => [w.id, w]));
  // Références qui ne pointent plus vers un widget existant (widget supprimé) : ignorées à l'affichage.
  const attached = draft.widgetIds.filter((id) => widgetById.has(id));
  const available = widgets.filter((w) => !draft.widgetIds.includes(w.id));

  async function onSave() {
    const payload = { nom: draft.nom.trim(), description: draft.description.trim() || null, widgetIds: attached };
    try {
      if (isEdit) {
        const updated = await updateDashboard.mutateAsync({ id: dashboard!.id, data: payload });
        snapshot.current = JSON.stringify({ ...draft, widgetIds: attached });
        toast.success(t("dashboards.saveSuccess"));
        onSaved(updated.id);
      } else {
        const created = await createDashboard.mutateAsync(payload);
        toast.success(t("dashboards.createSuccess"));
        onSaved(created.id);
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("dashboards.saveFailed"));
    }
  }

  async function onDelete() {
    try {
      await deleteDashboard.mutateAsync(dashboard!.id);
      toast.success(t("dashboards.deleteSuccess"));
      onDeleted();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("dashboards.deleteFailed"));
    }
  }

  async function onDuplicate() {
    try {
      const copie = await duplicateDashboard.mutateAsync({ id: dashboard!.id, suffixe: t("common.copySuffix") });
      toast.success(t("dashboards.duplicateSuccess", { name: copie.nom }));
      onSaved(copie.id);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.duplicateFailed"));
    }
  }

  async function onRun(confirmed = false) {
    if (!dashboard || !environnementId) return;
    const env = environnements.find((e) => e.id === environnementId);
    const envLabel = env ? `${env.client?.nom ?? ""} · ${env.classification}` : environnementId;

    if (!confirmed) {
      push({
        level: "info",
        source: dashboard.nom,
        message: t("apiCatalog.console.start", { name: dashboard.nom, environment: envLabel }),
      });
    }
    try {
      const res = await runDashboard.mutateAsync({ id: dashboard.id, environnementId, confirmed });
      setConfirmation(null);
      setResult(res);
      logSources(res.sources, dashboard.nom);
    } catch (err) {
      if (err instanceof ApiError && err.confirmation) {
        setConfirmation(err.confirmation);
        return;
      }
      setConfirmation(null);
      const message = err instanceof ApiError ? err.message : t("dashboards.runFailed");
      push({ level: "error", source: dashboard.nom, message });
      toast.error(message);
    }
  }

  function handleDrop(dragId: string, target: SortableDropTarget) {
    const next = applyDropToGroups([{ groupId: GROUP, ids: attached }], dragId, target);
    setDraft({ ...draft, widgetIds: next.map((n) => n.id) });
  }

  return (
    <EditorPanel
      header={
        <>
          <Input
            className="min-w-0 flex-1"
            value={draft.nom}
            placeholder={t("dashboards.namePlaceholder")}
            onChange={(e) => setDraft({ ...draft, nom: e.target.value })}
          />
          {dirty && (
            <span className="shrink-0 text-xs text-warning">
              {t("apiCatalog.unsavedChanges")}
            </span>
          )}
          <SaveButton saved={updateDashboard.isSuccess} type="button" size="sm" disabled={isSaving || !draft.nom.trim()} onClick={onSave}>
            {isEdit ? t("common.save") : t("common.create")}
          </SaveButton>
          {isEdit && <DuplicateButton dirty={dirty} onDuplicate={onDuplicate} />}
          {isEdit && (
            <ConfirmDeleteButton
              size="icon-sm"
              onConfirm={onDelete}
              title={t("dashboards.deleteTitle")}
              description={t("dashboards.deleteConfirm")}
            />
          )}
        </>
      }
    >
      <UnsavedChangesGuard dirty={dirty} />
      <div className="space-y-4">
      <Textarea
        rows={2}
        value={draft.description}
        placeholder={t("apiCatalog.general.descriptionLabel")}
        onChange={(e) => setDraft({ ...draft, description: e.target.value })}
      />

      {/* Widgets attachés : sélection ORDONNÉE de widgets de catalogue (glisser-déposer). */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label>{t("dashboards.composer.attachedTitle")}</Label>
          {available.length > 0 && (
            <div className="w-64">
              <SearchableSelect aria-label={t("dashboards.composer.attachPlaceholder")}
                value=""
                onValueChange={(id) => id && setDraft({ ...draft, widgetIds: [...draft.widgetIds, id] })}
                placeholder={t("dashboards.composer.attachPlaceholder")}
                options={available.map((w) => ({ value: w.id, label: w.titre }))}
              />
            </div>
          )}
        </div>
        {attached.length === 0 ? (
          <p className="rounded-md border border-dashed p-4 text-xs text-muted-foreground">
            {widgets.length === 0 ? t("dashboards.composer.noWidgetsYet") : t("dashboards.composer.empty")}
          </p>
        ) : (
          <SortableProvider onDrop={handleDrop}>
            <div className="space-y-1">
              {attached.map((id) => {
                const w = widgetById.get(id)!;
                return (
                  <SortableRow key={id} id={id} groupId={GROUP}>
                    <div className="flex items-center gap-2 rounded-md border px-2 py-1.5 text-sm">
                      <span className="min-w-0 flex-1 truncate">{w.titre}</span>
                      <Badge variant="outline" className="shrink-0 text-[11px]">{t(`dashboards.types.${w.type}`)}</Badge>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => setDraft({ ...draft, widgetIds: draft.widgetIds.filter((x) => x !== id) })}
                        title={t("dashboards.composer.detach")}
                      >
                        <X />
                      </Button>
                    </div>
                  </SortableRow>
                );
              })}
            </div>
          </SortableProvider>
        )}
      </div>

      {/* Aperçu du dashboard complet sur un environnement de référence. */}
      <div className="space-y-3 rounded-md border p-3">
        <Label>{t("dashboards.preview")}</Label>
        {!isEdit || dirty ? (
          <p className="text-xs text-muted-foreground">{t("dashboards.saveToPreview")}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-56 flex-1 space-y-1">
                <Label className="text-xs">{t("apiCatalog.runner.environmentLabel")}</Label>
                <SearchableSelect aria-label={t("apiCatalog.runner.environmentLabel")}
                  className="w-full"
                  value={environnementId}
                  onValueChange={setEnvironnementId}
                  placeholder={t("apiCatalog.runner.pickEnvironment")}
                  options={environnements.map((e) => ({ value: e.id, label: `${e.client?.nom ?? ""} · ${e.classification}` }))}
                />
              </div>
              <Button type="button" size="sm" disabled={!environnementId || runDashboard.isPending} onClick={() => onRun(false)}>
                <Play /> {t("dashboards.run")}
              </Button>
              {previewEnv && (
                <Button
                  variant="outline"
                  size="sm"
                  render={<Link to={`/supervision?clientId=${encodeURIComponent(previewEnv.clientId)}&environnementId=${encodeURIComponent(previewEnv.id)}&autorun=1`} />}
                >
                  <Activity /> {t("dashboards.openInSupervision")}
                </Button>
              )}
            </div>

            {result && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {result.sources.map((source) => (
                    <Badge key={source.capabilityKey} variant={source.covered ? "secondary" : "outline"}>
                      {source.capabilityKey}
                      {source.itemCount !== undefined ? ` · ${source.itemCount}` : ""}
                      {source.itemErrors ? (
                        <>
                          {` · ${source.itemErrors} `}
                          <TriangleAlert aria-hidden className="inline size-3" />
                          <span className="sr-only">{t("a11y.itemErrors", { count: source.itemErrors })}</span>
                        </>
                      ) : null}
                    </Badge>
                  ))}
                </div>

                {/* Même composant qu'en Supervision : l'aperçu doit montrer exactement la
                    disposition que verra l'utilisateur final, groupes compris. */}
                <WidgetGroups widgets={result.widgets} />
              </div>
            )}
          </>
        )}
      </div>

      <RunConfirmDialog
        confirmation={confirmation}
        isRunning={runDashboard.isPending}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => onRun(true)}
      />
      </div>
    </EditorPanel>
  );
}
