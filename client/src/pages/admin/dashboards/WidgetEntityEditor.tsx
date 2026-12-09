import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Play } from "lucide-react";
import {
  useCreateDashboardWidget,
  useDeleteDashboardWidget,
  useDuplicateDashboardWidget,
  useRunDashboardWidget,
  useUpdateDashboardWidget,
} from "@/hooks/useDashboards";
import { useConsole } from "@/contexts/console-context";
import { useI18nMessage } from "@/lib/i18nMessage";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { EditorPanel } from "@/components/EditorPanel";
import { DuplicateButton } from "@/components/DuplicateButton";
import { WidgetCard, WidgetView, widgetSpan } from "@/components/dashboard/WidgetView";
import { WidgetEditor } from "./WidgetEditor";
import { RunConfirmDialog } from "../api-catalog/RunConfirmDialog";
import { ApiError } from "@/lib/api";
import type {
  ApiCapability,
  DashboardWidget,
  Environnement,
  RunConfirmation,
  Widget,
  WidgetRunResult,
} from "@/lib/types";
import { UnsavedChangesGuard } from "@/hooks/useUnsavedChanges";
import { SaveButton } from "@/components/SaveButton";

/** Config vierge d'un widget (l'id local ne sert qu'à l'éditeur ; le serveur en attribue un). */
function newWidget(capabilityKey: string): Widget {
  return {
    id: crypto.randomUUID(),
    type: "stat",
    titre: "",
    capabilityKey,
    aggregation: { mode: "count" },
    valueMappings: [],
    layout: { w: 1 },
  };
}

function toDraft(widget: DashboardWidget | null, capabilities: ApiCapability[]): Widget {
  if (!widget) return newWidget(capabilities[0]?.cle ?? "");
  // On ne garde que la config d'affichage (les métadonnées d'entité ne concernent pas l'éditeur).
  const { solutionId: _s, ordre: _o, ...config } = widget;
  return structuredClone(config);
}

/** Config envoyée au serveur : sans l'id (attribué/porté par l'entité). */
function toPayload(draft: Widget): Omit<Widget, "id"> {
  const { id: _id, ...config } = draft;
  return config;
}

export function WidgetEntityEditor({
  solutionId,
  widget,
  capabilities,
  environnements,
  onSaved,
  onDeleted,
}: {
  solutionId: string;
  widget: DashboardWidget | null;
  capabilities: ApiCapability[];
  environnements: Environnement[];
  onSaved: (id: string) => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const tMessage = useI18nMessage();
  const { push, logSources } = useConsole();
  const isEdit = !!widget;

  const [draft, setDraft] = useState<Widget>(() => toDraft(widget, capabilities));
  const snapshot = useRef(JSON.stringify(toDraft(widget, capabilities)));
  const [environnementId, setEnvironnementId] = useState("");
  const [result, setResult] = useState<WidgetRunResult | null>(null);
  const [confirmation, setConfirmation] = useState<RunConfirmation | null>(null);

  const createWidget = useCreateDashboardWidget(solutionId);
  const updateWidget = useUpdateDashboardWidget(solutionId);
  const deleteWidget = useDeleteDashboardWidget(solutionId);
  const duplicateWidget = useDuplicateDashboardWidget(solutionId);
  const runWidget = useRunDashboardWidget();

  const dirty = JSON.stringify(draft) !== snapshot.current;
  const isSaving = createWidget.isPending || updateWidget.isPending;

  async function onSave() {
    try {
      const payload = toPayload(draft);
      if (isEdit) {
        const updated = await updateWidget.mutateAsync({ id: widget!.id, data: payload });
        snapshot.current = JSON.stringify(toDraft(updated, capabilities));
        toast.success(t("dashboards.widgetCatalog.saveSuccess"));
        onSaved(updated.id);
      } else {
        const created = await createWidget.mutateAsync(payload);
        toast.success(t("dashboards.widgetCatalog.createSuccess"));
        onSaved(created.id);
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("dashboards.widgetCatalog.saveFailed"));
    }
  }

  async function onDelete() {
    try {
      await deleteWidget.mutateAsync(widget!.id);
      toast.success(t("dashboards.widgetCatalog.deleteSuccess"));
      onDeleted();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("dashboards.widgetCatalog.deleteFailed"));
    }
  }

  /** La copie s'ouvre aussitôt : on duplique presque toujours pour la retoucher. */
  async function onDuplicate() {
    try {
      const copie = await duplicateWidget.mutateAsync({ id: widget!.id, suffixe: t("common.copySuffix") });
      toast.success(t("common.duplicateSuccess", { name: copie.titre }));
      onSaved(copie.id);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.duplicateFailed"));
    }
  }

  async function onRun(confirmed = false) {
    if (!widget || !environnementId) return;
    const env = environnements.find((e) => e.id === environnementId);
    const envLabel = env ? `${env.client?.nom ?? ""} · ${env.classification}` : environnementId;

    if (!confirmed) {
      push({
        level: "info",
        source: widget.titre,
        message: t("apiCatalog.console.start", { name: widget.titre, environment: envLabel }),
      });
    }
    try {
      const res = await runWidget.mutateAsync({ id: widget.id, environnementId, confirmed });
      setConfirmation(null);
      setResult(res);
      logSources(res.sources, widget.titre);
    } catch (err) {
      if (err instanceof ApiError && err.confirmation) {
        setConfirmation(err.confirmation);
        return;
      }
      setConfirmation(null);
      const message = err instanceof ApiError ? err.message : t("dashboards.runFailed");
      push({ level: "error", source: widget.titre, message });
      toast.error(message);
    }
  }

  const previewWidget = result?.widget ?? null;

  return (
    <EditorPanel
      header={
        <>
          {/* Le titre s'édite DANS l'en-tête resté visible : c'est l'identité du widget, la
              reléguer dans le formulaire la ferait défiler hors de vue. */}
          <Input
            className="min-w-0 flex-1"
            value={draft.titre}
            placeholder={t("dashboards.widget.titlePlaceholder")}
            onChange={(e) => setDraft({ ...draft, titre: e.target.value })}
          />
          {dirty && (
            <span className="shrink-0 text-xs text-warning">
              {t("apiCatalog.unsavedChanges")}
            </span>
          )}
          <SaveButton saved={updateWidget.isSuccess} type="button" size="sm" disabled={isSaving || !draft.titre.trim()} onClick={onSave}>
            {isEdit ? t("common.save") : t("common.create")}
          </SaveButton>
          {isEdit && <DuplicateButton dirty={dirty} onDuplicate={onDuplicate} />}
          {isEdit && (
            <ConfirmDeleteButton
              size="icon-sm"
              onConfirm={onDelete}
              title={t("dashboards.widgetCatalog.deleteTitle")}
              description={t("dashboards.widgetCatalog.deleteConfirm")}
            />
          )}
        </>
      }
    >
      <UnsavedChangesGuard dirty={dirty} />
      <div className="space-y-4">
      {capabilities.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          {t("dashboards.noCapabilities")}
        </p>
      ) : (
        <WidgetEditor
          headerless
          widget={draft}
          capabilities={capabilities}
          onChange={setDraft}
          onRemove={() => {}}
        />
      )}

      {/* Aperçu du seul widget, sur un environnement de référence. */}
      <div className="space-y-3 rounded-md border p-3">
        <span className="text-sm font-medium">{t("dashboards.widgetCatalog.previewTitle")}</span>
        {!isEdit || dirty ? (
          <p className="text-xs text-muted-foreground">{t("dashboards.saveToPreview")}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-56 flex-1">
                <SearchableSelect aria-label={t("apiCatalog.runner.pickEnvironment")}
                  className="w-full"
                  value={environnementId}
                  onValueChange={setEnvironnementId}
                  placeholder={t("apiCatalog.runner.pickEnvironment")}
                  options={environnements.map((e) => ({ value: e.id, label: `${e.client?.nom ?? ""} · ${e.classification}` }))}
                />
              </div>
              <Button type="button" size="sm" disabled={!environnementId || runWidget.isPending} onClick={() => onRun(false)}>
                <Play /> {t("dashboards.run")}
              </Button>
            </div>

            {result && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {result.sources.map((source) => (
                    <Badge key={source.capabilityKey} variant={source.covered ? "secondary" : "outline"}>
                      {source.capabilityKey}
                      {source.itemCount !== undefined ? ` · ${source.itemCount}` : ""}
                    </Badge>
                  ))}
                </div>
                {previewWidget && (
                  <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2 @4xl:grid-cols-4">
                    <WidgetCard
                      titre={previewWidget.titre}
                      className={widgetSpan(previewWidget.largeur)}
                      compliance={previewWidget.type === "table" ? previewWidget.compliance : undefined}
                    >
                      {!previewWidget.covered ? (
                        <p className="text-xs text-muted-foreground">{t("dashboards.widget.uncovered")}</p>
                      ) : previewWidget.error ? (
                        <p className="text-xs text-destructive">{tMessage(previewWidget.error)}</p>
                      ) : previewWidget.data ? (
                        <WidgetView data={previewWidget.data} type={previewWidget.type} compliance={previewWidget.type === "table" ? undefined : previewWidget.compliance} />
                      ) : null}
                    </WidgetCard>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      <RunConfirmDialog
        confirmation={confirmation}
        isRunning={runWidget.isPending}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => onRun(true)}
      />
      </div>
    </EditorPanel>
  );
}
