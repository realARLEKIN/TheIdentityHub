import { useTranslation } from "react-i18next";
import { Ban, CircleCheck, CircleX, Download, Loader2, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { bulkRunFileUrl } from "@/lib/api";
import { useI18nMessage } from "@/lib/i18nMessage";
import type { BulkRowFailure, BulkRunProgress } from "@/lib/types";

/**
 * Suivi d'un lot, en direct : où l'on en est, et surtout QUELLES lignes échouent et pourquoi.
 *
 * Le décompte d'échecs n'a d'intérêt que s'il mène aux lignes concernées : chaque échec porte
 * donc son numéro de ligne, l'étape fautive, la solution qui a refusé et le motif — de quoi
 * corriger le fichier sans fouiller un journal.
 */
export function RunProgressPanel({
  progress,
  onCancel,
  isCancelling,
  stepFilter,
  stepFilterLabel,
  onClearFilter,
  labelOf,
}: {
  progress: BulkRunProgress;
  onCancel: () => void;
  isCancelling: boolean;
  /** Chemin de l'étape choisie dans la revue : seuls ses échecs (et ceux de ses étapes imbriquées) restent. */
  stepFilter?: string | null;
  stepFilterLabel?: string | null;
  onClearFilter?: () => void;
  /** Libellé d'une étape par son chemin, pour les étapes sans nom (le serveur ne traduit pas). */
  labelOf?: (path: string) => string | null;
}) {
  const { t } = useTranslation();
  const tMessage = useI18nMessage();

  /**
   * Le serveur émet ses motifs en clé + paramètres (il ignore la langue de l'écran). On traduit
   * donc ici, et on ne retombe sur le message à plat — le statut HTTP — que s'il n'y a pas de
   * motif traduisible (erreur inattendue remontée telle quelle).
   */
  const motif = (f: BulkRowFailure) =>
    f.i18n ? [f.httpStatus ? `HTTP ${f.httpStatus}` : null, tMessage(f.i18n)].filter(Boolean).join(" — ") : f.message;

  const enCours = progress.status === "running";
  const echecs = stepFilter
    ? progress.failures.filter((f) => f.path === stepFilter || f.path?.startsWith(`${stepFilter}.`))
    : progress.failures;
  const pourcent = progress.totalRows > 0 ? Math.round((progress.processedRows / progress.totalRows) * 100) : 0;
  const duree = Math.max(1, Math.round(((progress.finishedAt ?? Date.now()) - progress.startedAt) / 1000));

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex items-center gap-2">
        {enCours ? (
          <Loader2 className="size-4 animate-spin text-primary" />
        ) : progress.status === "cancelled" ? (
          <Ban className="size-4 text-muted-foreground" />
        ) : progress.failedRows > 0 ? (
          <CircleX className="size-4 text-destructive" />
        ) : (
          <CircleCheck className="size-4 text-success" />
        )}
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{t(`bulk.run.status.${progress.status}`)}</span>
        {progress.simulate && <Badge variant="outline">{t("bulk.run.simulateBadge")}</Badge>}
      </div>

      {/* Barre de progression : la seule information utile pendant plusieurs minutes d'attente. */}
      <div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary transition-[width] duration-(--motion-base) ease-standard" style={{ width: `${pourcent}%` }} />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("bulk.run.processed", { done: progress.processedRows, total: progress.totalRows, percent: pourcent })}
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-md border p-2">
          <dt className="text-muted-foreground">{t("bulk.run.okRows")}</dt>
          <dd className="text-base font-semibold text-success">{progress.okRows}</dd>
        </div>
        <div className="rounded-md border p-2">
          <dt className="text-muted-foreground">{t("bulk.run.failedRows")}</dt>
          <dd className="text-base font-semibold text-destructive">{progress.failedRows}</dd>
        </div>
        <div className="rounded-md border p-2">
          <dt className="text-muted-foreground">{t("bulk.run.callsMade")}</dt>
          <dd className="text-base font-semibold">{progress.callsMade}</dd>
        </div>
        <div className="rounded-md border p-2">
          {/* Appels évités par la mémoïsation des recherches : c'est ce qui rend un gros lot tenable. */}
          <dt className="text-muted-foreground">{t("bulk.run.callsSaved")}</dt>
          <dd className="flex items-center gap-1 text-base font-semibold text-primary">
            <Zap className="size-3.5" />
            {progress.callsSaved}
          </dd>
        </div>
        {progress.skippedRows > 0 && (
          <div className="col-span-2 rounded-md border p-2">
            <dt className="text-muted-foreground">{t("bulk.run.skippedRows")}</dt>
            <dd className="text-base font-semibold">{progress.skippedRows}</dd>
          </div>
        )}
      </dl>

      <p className="text-xs text-muted-foreground">
        {t("bulk.run.elapsed", { seconds: duree })}
        {progress.throttled > 0 && ` · ${t("bulk.run.throttled", { count: progress.throttled })}`}
      </p>

      {progress.stoppedByCircuitBreaker && (
        <p className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
          {t("bulk.run.circuitBreakerTripped")}
        </p>
      )}

      {/* Échecs au fil de l'eau, du plus récent au plus ancien : on surveille ce qui casse MAINTENANT. */}
      <div className="flex min-h-0 flex-1 flex-col">
        <p className="mb-1 text-xs font-medium">{t("bulk.run.failuresTitle")}</p>
        {stepFilter && (
          <p className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1 truncate">{t("bulk.flow.filteredBy", { step: stepFilterLabel ?? stepFilter })}</span>
            <Button type="button" variant="link" size="inline" onClick={onClearFilter}>
              {t("bulk.flow.clearFilter")}
            </Button>
          </p>
        )}
        {echecs.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("bulk.run.noFailures")}</p>
        ) : (
          <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
            {[...echecs].reverse().map((f, i) => (
              <li
                key={`${f.row}-${f.stepIndex}-${i}`}
                className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <Badge variant="destructive" className="shrink-0">
                    {t("bulk.run.rowNumber", { row: f.row })}
                  </Badge>
                  <span className="min-w-0 flex-1 truncate" title={f.stepLabel}>
                    {f.stepLabel || (f.path && labelOf?.(f.path)) || ""}
                  </span>
                </div>
                {f.solutionName && <p className="mt-0.5 text-muted-foreground">{f.solutionName}</p>}
                <p className="mt-1 break-words text-muted-foreground">{motif(f)}</p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {enCours && (
          <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={isCancelling}>
            <Ban /> {t("bulk.run.cancel")}
          </Button>
        )}
        {!enCours && !progress.simulate && (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              render={<a href={bulkRunFileUrl(progress.runId, "results")} download />}
            >
              <Download /> {t("bulk.run.downloadResults")}
            </Button>
            {progress.failedRows > 0 && (
              // Fichier de reprise : les lignes en échec, colonnes d'origine conservées — il se
              // redépose tel quel une fois la cause corrigée.
              <Button
                type="button"
                variant="outline"
                size="sm"
                render={<a href={bulkRunFileUrl(progress.runId, "failures")} download />}
              >
                <Download /> {t("bulk.run.downloadFailures")}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
