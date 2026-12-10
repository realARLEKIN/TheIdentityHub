import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Loader2, PackagePlus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { installPlatformKit, listPlatformKits, type KitInstallResult, type PlatformKit } from "@/lib/api";
import { useApiErrorMessage } from "@/lib/i18nMessage";

export const KITS_QUERY = ["platform-kits"] as const;

/** État d'un kit : pas encore installé, à compléter (appels manquants, doublons), ou prêt. */
export function kitState(kit: PlatformKit): "none" | "partial" | "ready" {
  const s = kit.solutions[0];
  if (!s) return "none";
  return s.missingCalls || s.missingTypes || s.duplicates || s.legacyPackCalls ? "partial" : "ready";
}

/**
 * Cartes des kits de plateforme (accueil, Solutions) : une Solution prête à l'emploi en une
 * action — méthode d'authentification, Solution, appels du catalogue de chaque fonctionnalité.
 */
export function PlatformKitCards() {
  const { t } = useTranslation();
  const kits = useQuery({ queryKey: KITS_QUERY, queryFn: listPlatformKits });
  const [open, setOpen] = useState<PlatformKit | null>(null);
  if (kits.isLoading) return <Skeleton className="h-28 w-full" />;
  if (!kits.data?.length) return null;
  return (
    <>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {kits.data.map((kit) => {
          const state = kitState(kit);
          const s = kit.solutions[0];
          return (
            <Card key={kit.key}>
              <CardContent className="flex h-full flex-col gap-2 pt-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{kit.label}</span>
                  {state === "ready" ? (
                    <span className="inline-flex items-center gap-1 text-xs text-success">
                      <CheckCircle2 aria-hidden className="size-3.5" /> {t("kits.state.ready")}
                    </span>
                  ) : state === "partial" ? (
                    <span className="inline-flex items-center gap-1 text-xs text-warning">
                      <AlertTriangle aria-hidden className="size-3.5" /> {t("kits.state.partial")}
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">{t("kits.state.none")}</span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t("kits.summary", { calls: kit.totalCalls, features: kit.features.map((f) => t(`kits.features.${f.key}`)).join(" · ") })}
                </p>
                {s && (
                  <p className="text-xs">
                    {t("kits.solution", { name: s.name })}
                    {s.missingCalls > 0 && ` · ${t("kits.missingCalls", { count: s.missingCalls })}`}
                    {s.duplicates > 0 && ` · ${t("kits.duplicates", { count: s.duplicates })}`}
                    {s.legacyPackCalls > 0 && ` · ${t("kits.legacyPack", { count: s.legacyPackCalls })}`}
                  </p>
                )}
                {s && s.legacyOwnCalls > 0 && <p className="text-xs text-warning">{t("kits.legacyOwn", { count: s.legacyOwnCalls })}</p>}
                <div className="mt-auto pt-1">
                  <Button size="sm" variant={state === "none" ? "default" : "outline"} onClick={() => setOpen(kit)}>
                    {state === "none" ? <PackagePlus /> : <RefreshCw />}
                    {t(state === "none" ? "kits.setUp" : "kits.update")}
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
      {open && <KitDialog kit={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Ce que le kit va faire, puis ce qu'il a fait, avec les étapes suivantes. */
export function KitDialog({ kit, onClose, solutionId: initialSolutionId }: { kit: PlatformKit; onClose: () => void; solutionId?: string }) {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<KitInstallResult | null>(null);
  // Plusieurs Solutions de la même plateforme : l'utilisateur choisit celle à compléter.
  const [solutionId, setSolutionId] = useState(initialSolutionId ?? kit.solutions[0]?.id ?? "");
  const existing = kit.solutions.find((s) => s.id === solutionId);

  async function run() {
    setBusy(true);
    try {
      // Sur une Solution existante : mise à jour (les réglages du pack sont réappliqués, les interrupteurs d'alignement gardés).
      const r = await installPlatformKit(kit.key, existing ? { solutionId: existing.id, refresh: true } : {});
      setResult(r);
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(apiError(err, "kits.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t(existing ? "kits.dialog.updateTitle" : "kits.dialog.title", { kit: kit.label })}</DialogTitle>
          <DialogDescription>{t("kits.dialog.description")}</DialogDescription>
        </DialogHeader>
        {!result && kit.solutions.length > 1 && (
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">{t("kits.dialog.pickSolution")}</span>
            <select className="h-8 rounded-md border bg-background px-2 text-sm" value={solutionId} onChange={(e) => setSolutionId(e.target.value)}>
              {kit.solutions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {result ? <KitResult result={result} /> : <KitPlan kit={kit} existing={existing} />}
        <DialogFooter>
          {result ? (
            <>
              <Button variant="outline" render={<Link to={`/admin/api-catalog?solution=${result.solution.id}`} />} onClick={onClose}>
                {t("kits.next.catalog")}
              </Button>
              <Button render={<Link to="/clients" />} onClick={onClose}>
                {t("kits.next.environment")}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={onClose} disabled={busy}>
                {t("common.cancel")}
              </Button>
              <Button onClick={run} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : existing ? <RefreshCw /> : <PackagePlus />}
                {t(existing ? "kits.update" : "kits.setUp")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function KitPlan({ kit, existing }: { kit: PlatformKit; existing: PlatformKit["solutions"][number] | undefined }) {
  const { t } = useTranslation();
  return (
    <ol className="list-decimal space-y-1.5 pl-5 text-sm">
      {existing ? (
        <li>{t("kits.plan.reuse", { name: existing.name })}</li>
      ) : (
        <>
          <li>{t("kits.plan.auth", { name: kit.authMethodName, fields: kit.authFields.join(", ") })}</li>
          <li>
            {t("kits.plan.solution", { name: kit.solutionName })} <code className="text-xs break-all text-muted-foreground">{kit.urlApi}</code>
          </li>
        </>
      )}
      {kit.sharedCalls > 0 && <li>{t("kits.plan.shared", { count: kit.sharedCalls })}</li>}
      {kit.features.map((f) => (
        <li key={f.key}>{t(`kits.plan.${f.key}`, { count: f.calls, folder: f.folder, types: kit.comparatorTypes })}</li>
      ))}
      {existing && existing.legacyPackCalls > 0 && <li>{t("kits.plan.legacy", { count: existing.legacyPackCalls })}</li>}
      <li>{t("kits.plan.merge")}</li>
    </ol>
  );
}

function KitResult({ result }: { result: KitInstallResult }) {
  const { t } = useTranslation();
  const errors = result.features.flatMap((f) => f.errors);
  const sharedCreated = result.shared.filter((s) => s.outcome === "created").length;
  return (
    <div className="space-y-2 text-sm" role="status">
      <p className="flex items-center gap-1.5 font-medium text-success">
        <CheckCircle2 aria-hidden className="size-4" /> {t(result.solution.created ? "kits.result.created" : "kits.result.updated", { name: result.solution.name })}
      </p>
      <ul className="list-disc space-y-1 pl-5 text-xs">
        {result.authMethod && <li>{t(result.authMethod.created ? "kits.result.authCreated" : "kits.result.authReused", { name: result.authMethod.name })}</li>}
        {sharedCreated > 0 && <li>{t("kits.result.shared", { count: sharedCreated })}</li>}
        {result.features.map((f) => (
          <li key={f.key}>
            {t(`kits.features.${f.key}`)} — {t("kits.result.calls", { created: f.created, already: f.already, updated: f.updated })}
            {f.types && ` · ${t("kits.result.types", { created: f.types.created, updated: f.types.updated })}`}
          </li>
        ))}
        {result.refreshed > 0 && <li>{t("kits.result.refreshed", { count: result.refreshed })}</li>}
        {(result.merged.removed.length > 0 || result.merged.moved.length > 0) && <li>{t("kits.result.merged", { removed: result.merged.removed.length, moved: result.merged.moved.length })}</li>}
        {result.merged.kept.length > 0 && <li>{t("kits.result.kept", { names: result.merged.kept.join(", ") })}</li>}
      </ul>
      {errors.length > 0 && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs">
          {t("kits.result.errors")} {errors.join(" · ")}
        </p>
      )}
      <p className="rounded-md bg-muted/60 p-2 text-xs text-muted-foreground">{t("kits.result.next")}</p>
    </div>
  );
}
