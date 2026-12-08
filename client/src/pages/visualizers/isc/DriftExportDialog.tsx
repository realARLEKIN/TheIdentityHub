import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AlertTriangle, Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { exportIscDrifts, type IscDriftFilter } from "@/lib/visualizers";
import { downloadFile, driftCsv, driftFileName, driftWorkbook, type DriftFileContext } from "@/lib/iscDriftFile";
import { cn } from "@/lib/utils";
import { useIscCallLog } from "./iscConsole";

/** Ce qu'on exporte : une identité, ou le balayage d'un profil (au besoin une seule cellule). */
export type DriftExportTarget =
  | { kind: "identity"; identityId: string; identityName: string; profileId?: string; profileName: string }
  | { kind: "scan"; profileId: string; profileName: string; sample: number; cell?: { attr: string; column: string; label: string } | null };

/**
 * Export des écarts (issue #2). Les valeurs sont relues sur le tenant au moment du clic, pour le
 * fichier seulement : rien n'est gardé dans Identity Hub, l'écran du balayage n'en montre toujours pas.
 */
export function DriftExportDialog({
  open,
  onOpenChange,
  environnementId,
  target,
  sources,
  sourceNames,
  includeIdentity,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  environnementId: string;
  target: DriftExportTarget;
  /** Filtre « sources cibles » de l'écran (null = toutes). */
  sources: string[] | null;
  sourceNames: string[] | null;
  includeIdentity: boolean;
}) {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const { data: envs } = useEnvironnements();
  const env = envs?.find((e) => e.id === environnementId);
  const [scope, setScope] = useState<"drifts" | "all">(target.kind === "identity" ? "all" : "drifts");
  const [format, setFormat] = useState<"xlsx" | "csv">("xlsx");
  const [includeValues, setIncludeValues] = useState(true);
  const [busy, setBusy] = useState(false);
  const { logCalls, logFailure } = useIscCallLog(environnementId);

  const scopeLabel =
    target.kind === "identity"
      ? target.identityName
      : target.cell
        ? t("visualizer.isc.data.export.scopeCell", { count: target.sample, cell: `${target.cell.attr} · ${target.cell.label}` })
        : t("visualizer.isc.data.scan.first", { count: target.sample });

  async function run() {
    setBusy(true);
    const filter: IscDriftFilter = {
      scope,
      includeValues,
      // Une cellule : sa seule colonne, quel que soit le filtre de l'écran.
      includeIdentity: target.kind === "scan" && target.cell ? target.cell.column === "identity" : includeIdentity,
      sources: target.kind === "scan" && target.cell ? null : sources,
      cell: target.kind === "scan" && target.cell ? { attr: target.cell.attr, column: target.cell.column } : null,
    };
    try {
      const data = await exportIscDrifts({
        environnementId,
        ...(target.kind === "identity" ? { identityId: target.identityId, profileId: target.profileId } : { profileId: target.profileId, sample: target.sample }),
        ...filter,
      });
      const ctx: DriftFileContext = {
        environment: env ? `${env.client?.nom ?? ""} · ${env.classification}` : environnementId,
        tenant: env?.nomTenant ?? "",
        profile: data.meta.profileName ?? target.profileName,
        scopeLabel,
        filter,
        sourceNames: filter.sources ? sourceNames : null,
      };
      const extra = target.kind === "identity" ? target.identityName : target.cell ? `${target.cell.attr}-${target.cell.label}` : undefined;
      if (format === "xlsx") downloadFile(driftFileName(ctx, "xlsx", extra), driftWorkbook(t, data, ctx), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      else downloadFile(driftFileName(ctx, "csv", extra), driftCsv(t, data, filter), "text/csv;charset=utf-8");
      const n = data.rows.length;
      logCalls(t("visualizer.isc.console.export", { scope: scopeLabel }), data.trace, t("visualizer.isc.console.exportDone", { count: n, scope: scopeLabel }));
      if (data.meta.rowsTruncated) toast.warning(t("visualizer.isc.data.export.doneTruncated", { count: n, max: data.meta.rowsMax }));
      else toast.success(n ? t("visualizer.isc.data.export.done", { count: n }) : t("visualizer.isc.data.export.doneEmpty"));
      onOpenChange(false);
    } catch (err) {
      const m = apiError(err, "visualizer.isc.data.export.failed");
      logFailure(t("visualizer.isc.console.export", { scope: scopeLabel }), m);
      toast.error(m);
    } finally {
      setBusy(false);
    }
  }

  const choice = (selected: boolean) =>
    cn("flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-sm has-focus-visible:ring-2 has-focus-visible:ring-ring", selected ? "border-primary ring-1 ring-primary" : "hover:bg-muted/50");

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("visualizer.isc.data.export.title")}</DialogTitle>
          <DialogDescription>
            {[target.profileName, env ? `${env.client?.nom ?? ""} · ${env.classification}` : null, scopeLabel, sources && !(target.kind === "scan" && target.cell) ? t("visualizer.isc.data.export.targetsList", { list: (sourceNames ?? []).join(", ") }) : null]
              .filter(Boolean)
              .join(" · ")}
          </DialogDescription>
        </DialogHeader>

        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-xs font-semibold text-foreground/80">{t("visualizer.isc.data.export.what")}</legend>
          {(["drifts", "all"] as const).map((s) => (
            <label key={s} className={choice(scope === s)}>
              <input type="radio" name="drift-scope" className="mt-0.5 accent-primary" checked={scope === s} onChange={() => setScope(s)} />
              <span>
                <span className="font-medium">{t(`visualizer.isc.data.export.${s === "drifts" ? "scopeDrifts" : "scopeAll"}`)}</span>
                <span className="block text-xs text-muted-foreground">{t(`visualizer.isc.data.export.${s === "drifts" ? "scopeDriftsHint" : "scopeAllHint"}`)}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <fieldset>
          <legend className="mb-1.5 text-xs font-semibold text-foreground/80">{t("visualizer.isc.data.export.format")}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {(["xlsx", "csv"] as const).map((f) => (
              <label key={f} className={choice(format === f)}>
                <input type="radio" name="drift-format" className="mt-0.5 accent-primary" checked={format === f} onChange={() => setFormat(f)} />
                <span>
                  <span className="font-medium">{t(`visualizer.isc.data.export.${f}`)}</span>
                  <span className="block text-xs text-muted-foreground">{t(`visualizer.isc.data.export.${f}Hint`)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <label className="flex cursor-pointer items-start gap-2.5 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={includeValues} onChange={(e) => setIncludeValues(e.target.checked)} />
          <span>
            <span className="font-medium">{t("visualizer.isc.data.export.values")}</span>
            <span className="block text-xs text-muted-foreground">{t("visualizer.isc.data.export.valuesHint")}</span>
          </span>
        </label>

        <p className="flex items-start gap-2 rounded-lg border border-amber-500/60 bg-amber-500/10 p-2.5 text-xs">
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" />
          {includeValues ? t("visualizer.isc.data.export.privacyValues") : t("visualizer.isc.data.export.privacyNames")}
        </p>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button onClick={run} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Download />} {busy ? t("visualizer.isc.data.export.reading") : t("visualizer.isc.data.export.run")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
