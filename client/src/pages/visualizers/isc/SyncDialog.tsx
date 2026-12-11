import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCcw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { isProduction } from "@/lib/comparator";
import { useApiErrorMessage, useI18nMessage } from "@/lib/i18nMessage";
import { syncCandidates, type SyncGroup } from "@/lib/iscSync";
import { syncIscIdentities, type IscSyncResult } from "@/lib/visualizers";
import { useIscCallLog } from "./iscConsole";

/**
 * Synchronisation des attributs d'identités en écart — écrit dans le tenant.
 * Une identité (`identities` fixe), ou depuis un balayage : on choisit les attributs en écart
 * (`groups`), puis on garde toutes les identités concernées (en masse) ou une partie (par lot).
 */
export function SyncDialog({
  open,
  onOpenChange,
  environmentId,
  identities,
  groups,
  initialAttrs,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  environmentId: string;
  identities?: { id: string; name: string }[];
  groups?: SyncGroup[];
  initialAttrs?: string[];
}) {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const i18n = useI18nMessage();
  const { data: envs } = useEnvironnements();
  const env = envs?.find((e) => e.id === environmentId);
  const { logCalls, logFailure } = useIscCallLog(environmentId);

  const [attrs, setAttrs] = useState<string[]>(() => initialAttrs ?? groups?.map((g) => g.attr) ?? []);
  // Identités décochées : un lot se fait en retirant celles qu'on ne veut pas toucher.
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<IscSyncResult[] | null>(null);

  const candidates = useMemo(() => identities ?? syncCandidates(groups ?? [], attrs), [identities, groups, attrs]);
  const chosen = candidates.filter((x) => !excluded.has(x.id));
  const names = new Map(candidates.map((x) => [x.id, x.name]));
  const picked = (groups ?? []).filter((g) => attrs.includes(g.attr));
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function run() {
    setBusy(true);
    const what = t("visualizer.isc.sync.console", { count: chosen.length });
    try {
      const r = await syncIscIdentities({ environmentId, identityIds: chosen.map((x) => x.id) });
      setResults(r.results);
      const failed = r.results.filter((x) => !x.ok).length;
      logCalls(what, r.trace, t("visualizer.isc.sync.consoleDone", { count: r.results.length - failed, failed, seconds: (r.durationMs / 1000).toFixed(1) }));
      (failed ? toast.warning : toast.success)(t(failed ? "visualizer.isc.sync.doneWithErrors" : "visualizer.isc.sync.done", { count: r.results.length - failed, failed }));
    } catch (err) {
      const m = apiError(err, "visualizer.isc.sync.failed");
      logFailure(what, m);
      toast.error(m);
    } finally {
      setBusy(false);
    }
  }

  const failures = results?.filter((x) => !x.ok) ?? [];
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("visualizer.isc.sync.title")}</DialogTitle>
          <DialogDescription>{t("visualizer.isc.sync.description")}</DialogDescription>
        </DialogHeader>

        {results ? (
          <div className="space-y-2 text-sm">
            <p className="flex items-center gap-1.5">
              <CheckCircle2 aria-hidden className="size-4 text-success" /> {t("visualizer.isc.sync.started", { count: results.length - failures.length })}
            </p>
            {failures.length > 0 && (
              <ul role="alert" className="max-h-48 space-y-1 overflow-auto rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs">
                {failures.map((x) => (
                  <li key={x.identityId} className="flex items-start gap-1.5">
                    <XCircle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-destructive" />
                    <span>
                      <b>{names.get(x.identityId) ?? x.identityId}</b> · {(x.error?.i18n && i18n(x.error.i18n)) || x.error?.message}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">{t("visualizer.isc.sync.rescan")}</p>
          </div>
        ) : (
          <>
            {groups && (
              <fieldset>
                <legend className="mb-1.5 text-xs font-semibold text-foreground/80">{t("visualizer.isc.sync.attributes")}</legend>
                <ul className="max-h-40 space-y-1 overflow-auto rounded-md border p-1.5">
                  {groups.map((g) => (
                    <li key={g.attr}>
                      <label className="flex cursor-pointer items-start gap-2 rounded px-1.5 py-1 text-sm hover:bg-muted/50">
                        <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={attrs.includes(g.attr)} onChange={() => setAttrs(toggle(attrs, g.attr))} />
                        <span className="min-w-0 flex-1">
                          <span className="font-medium">{g.label}</span>{" "}
                          <span className="text-xs text-muted-foreground">{t("visualizer.isc.sync.identitiesCount", { count: g.identities.length })}</span>
                          {!g.bySync && <span className="block text-xs text-warning">{t("visualizer.isc.sync.notSynced")}</span>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                {picked.some((g) => g.truncated) && <p className="mt-1 text-xs text-muted-foreground">{t("visualizer.isc.sync.truncated")}</p>}
              </fieldset>
            )}

            <fieldset>
              <legend className="mb-1.5 flex w-full items-center gap-2 text-xs font-semibold text-foreground/80">
                <span className="flex-1">{t("visualizer.isc.sync.identities", { count: chosen.length, total: candidates.length })}</span>
                {candidates.length > 1 && (
                  <>
                    <Button variant="link" size="inline" onClick={() => setExcluded(new Set())}>
                      {t("visualizer.isc.sync.all")}
                    </Button>
                    <Button variant="link" size="inline" onClick={() => setExcluded(new Set(candidates.map((x) => x.id)))}>
                      {t("visualizer.isc.sync.none")}
                    </Button>
                  </>
                )}
              </legend>
              {candidates.length ? (
                <ul className="max-h-48 space-y-0.5 overflow-auto rounded-md border p-1.5">
                  {candidates.map((x) => (
                    <li key={x.id}>
                      <label className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-0.5 text-sm hover:bg-muted/50">
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          checked={!excluded.has(x.id)}
                          onChange={() => setExcluded((s) => (s.has(x.id) ? new Set([...s].filter((y) => y !== x.id)) : new Set([...s, x.id])))}
                        />
                        <span className="truncate">{x.name}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{t("visualizer.isc.sync.noIdentity")}</p>
              )}
            </fieldset>

            {env && isProduction(env.classification) && (
              <p className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-2.5 text-xs">
                <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
                {t("visualizer.isc.sync.production", { tenant: env.tenantName })}
              </p>
            )}
          </>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            {results ? t("visualizer.isc.sync.close") : t("common.cancel")}
          </Button>
          {!results && (
            <Button onClick={run} disabled={busy || !chosen.length}>
              {busy ? <Loader2 className="animate-spin" /> : <RefreshCcw />} {t("visualizer.isc.sync.run", { count: chosen.length })}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
