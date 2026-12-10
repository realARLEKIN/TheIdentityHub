import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, ArrowRight, Download, Loader2, Play, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18nMessage } from "@/lib/i18nMessage";
import type { Inventory, InventoryRow, InventoryStatus, InventoryType, WriteStatus } from "@/lib/comparator";
import { downloadXlsx } from "@/lib/xlsx";
import { cn } from "@/lib/utils";
import { FOCUS_RING } from "@/lib/focusRing";
import type { CompareTarget } from "./CompareView";

type Filter = "changes" | "all" | InventoryStatus;
const FILTERS: Filter[] = ["changes", "diff", "onlyLeft", "onlyRight", "all"];
export const STATUS_TEXT: Record<InventoryStatus, string> = {
  same: "text-success",
  diff: "text-warning",
  onlyLeft: "text-teal-700 dark:text-teal-400",
  onlyRight: "text-indigo-700 dark:text-indigo-400",
};
const STATUS_BG: Record<InventoryStatus, string> = { same: "bg-success", diff: "bg-warning", onlyLeft: "bg-teal-600", onlyRight: "bg-indigo-600" };
const ORDER: InventoryStatus[] = ["same", "diff", "onlyLeft", "onlyRight"];

export function WriteBadge({ status, enabled }: { status: WriteStatus; enabled: boolean }) {
  const { t } = useTranslation();
  const key = status === "unsupported" ? "compareOnly" : enabled ? "canAlign" : status === "toVerify" ? "toVerify" : "alignOff";
  return (
    <span
      className={cn(
        "shrink-0 rounded border px-1 text-[11px] font-semibold whitespace-nowrap",
        key === "canAlign" ? "border-success text-success" : key === "toVerify" ? "border-warning text-warning" : "border-border text-muted-foreground"
      )}
    >
      {t(`comparator.write.${key}`)}
    </span>
  );
}

function Stack({ counts }: { counts: InventoryType["counts"] }) {
  const total = ORDER.reduce((n, s) => n + counts[s], 0) || 1;
  return (
    <span aria-hidden className="flex h-1.5 overflow-hidden rounded-full bg-muted">
      {ORDER.map((s) => (
        <span key={s} className={STATUS_BG[s]} style={{ width: `${(counts[s] / total) * 100}%` }} />
      ))}
    </span>
  );
}

/** Type et filtre affichés, gardés en mémoire le temps de la session (retour depuis un autre menu). */
const view: { typeId: string | null; filter: Filter } = { typeId: null, filter: "changes" };

export function InventoryView({
  inventory,
  running,
  canRun,
  onRun,
  onRefreshType,
  refreshing,
  onOpen,
  onPair,
}: {
  inventory: Inventory | null;
  running: boolean;
  canRun: boolean;
  onRun: () => void;
  /** Relit un type seul. */
  onRefreshType: (typeId: string) => void;
  /** Type en cours de relecture. */
  refreshing: string | null;
  onOpen: (t: CompareTarget) => void;
  onPair: (typeId: string, left: string, right: string) => void;
}) {
  const { t } = useTranslation();
  const i18n = useI18nMessage();
  const [typeId, setTypeIdState] = useState<string | null>(view.typeId);
  const setTypeId = (v: string | null) => {
    view.typeId = v;
    setTypeIdState(v);
  };
  const [filter, setFilterState] = useState<Filter>(view.filter);
  const setFilter = (v: Filter) => {
    view.filter = v;
    setFilterState(v);
  };
  const [q, setQ] = useState("");
  const current = inventory?.types.find((x) => x.typeId === typeId) ?? inventory?.types[0];
  useEffect(() => {
    // Au fil de l'eau : on se place sur le premier type prêt, sans sauter ensuite quand les autres arrivent.
    if (inventory && !inventory.types.some((x) => x.typeId === typeId)) setTypeId(inventory.types.find((x) => !x.pending)?.typeId ?? null);
  }, [inventory, typeId]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (current?.rows ?? []).filter(
      (r) => (filter === "all" || (filter === "changes" ? r.status !== "same" : r.status === filter)) && (!term || `${r.left?.name ?? ""} ${r.right?.name ?? ""}`.toLowerCase().includes(term))
    );
  }, [current, filter, q]);

  if (!inventory) {
    return (
      <div className="flex h-full min-h-60 flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        <p className="max-w-md">{t("comparator.inventory.empty")}</p>
        <Button size="sm" onClick={onRun} disabled={!canRun || running}>
          {running ? <Loader2 className="animate-spin" /> : <Play />} {t("comparator.run")}
        </Button>
      </div>
    );
  }

  function exportXlsx() {
    if (!inventory) return;
    const st = (s: InventoryStatus) => t(`comparator.status.${s}`);
    const summary = [
      [t("comparator.export.type"), st("same"), st("diff"), st("onlyLeft"), st("onlyRight"), t("comparator.export.error")],
      ...inventory.types.map((x) => [x.label, x.counts.same, x.counts.diff, x.counts.onlyLeft, x.counts.onlyRight, x.error ? i18n(x.error.i18n) || x.error.message : (x.warnings ?? []).map((w) => `${t(`comparator.${w.side}`)}: ${i18n(w.i18n) || w.message}`).join("\n")]),
    ];
    const sheets = inventory.types.map((x) => ({
      name: x.label,
      rows: [
        [t("comparator.export.status"), `${t("comparator.left")} · ${inventory.environments.left}`, `${t("comparator.right")} · ${inventory.environments.right}`, t("comparator.export.match"), t("comparator.export.fields"), t("comparator.export.suggestion")],
        ...x.rows.map((r) => [st(r.status), r.left?.name ?? "", r.right?.name ?? "", r.match ? t(`comparator.match.${r.match}`) : "", (r.changes ?? []).join("\n"), r.suggestion ?? ""]),
      ],
    }));
    const stamp = new Date(inventory.comparedAt).toISOString().slice(0, 16).replace(/[:T]/g, "-");
    downloadXlsx(`comparison-${stamp}.xlsx`, [
      {
        name: t("comparator.export.summary"),
        rows: [[t("comparator.left"), inventory.environments.left], [t("comparator.right"), inventory.environments.right], [t("comparator.export.comparedAt"), new Date(inventory.comparedAt).toLocaleString()], [], ...summary],
      },
      ...sheets,
    ]);
  }

  const totalDiffs = inventory.types.reduce((n, x) => n + x.counts.diff + x.counts.onlyLeft + x.counts.onlyRight, 0);
  return (
    <div className="flex h-full min-h-[480px] flex-col gap-2 lg:flex-row">
      <section className="flex min-h-0 shrink-0 flex-col overflow-hidden rounded-lg border bg-card max-lg:max-h-[45svh] lg:w-[280px]">
        <header className="flex items-center gap-2 border-b px-3 py-2">
          <h2 className="flex-1 text-sm font-semibold">{t("comparator.inventory.types")}</h2>
          <span className="text-xs text-muted-foreground">{t("comparator.inventory.differences", { count: totalDiffs })}</span>
        </header>
        <ul className="min-h-0 flex-1 space-y-0.5 overflow-auto p-1.5">
          {inventory.types.map((x) => (
            <li key={x.typeId}>
              <button
                type="button"
                aria-current={x.typeId === current?.typeId ? "true" : undefined}
                onClick={() => setTypeId(x.typeId)}
                className={cn("grid w-full gap-1 rounded-md px-2 py-1.5 text-left hover:bg-muted", FOCUS_RING, x.typeId === current?.typeId && "bg-primary/10 hover:bg-primary/10")}
              >
                <span className="flex items-center justify-between gap-2 text-sm font-medium">
                  <span className="truncate">{x.label}</span>
                  <WriteBadge status={x.writeStatus} enabled={x.writeEnabled} />
                </span>
                {x.pending ? (
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Loader2 aria-hidden className="size-3 shrink-0 animate-spin" /> {t("comparator.inventory.loadingType")}
                  </span>
                ) : x.error ? (
                  <span role="alert" className="flex items-start gap-1 text-xs text-destructive">
                    <AlertTriangle className="mt-0.5 size-3 shrink-0" /> <span className="line-clamp-2">{i18n(x.error.i18n) || x.error.message}</span>
                  </span>
                ) : (
                  <>
                    <Stack counts={x.counts} />
                    {x.warnings?.length ? (
                      <span className="flex items-center gap-1 text-xs text-warning">
                        <AlertTriangle aria-hidden className="size-3 shrink-0" /> {t("comparator.inventory.partialRead")}
                      </span>
                    ) : null}
                    <span className="flex flex-wrap gap-x-2 text-xs">
                      {ORDER.map((s) => (
                        <span key={s} className={STATUS_TEXT[s]}>
                          {x.counts[s]} {t(`comparator.status.${s}`).toLowerCase()}
                        </span>
                      ))}
                    </span>
                  </>
                )}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
        <header className="flex flex-wrap items-center gap-2 border-b px-3 py-1.5">
          <h2 className="text-sm font-semibold">{current?.label}</h2>
          {current && !current.pending && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-1.5 text-xs text-muted-foreground"
              disabled={running || refreshing !== null}
              onClick={() => onRefreshType(current.typeId)}
              title={t("comparator.inventory.refreshTypeHint", { type: current.label })}
            >
              {refreshing === current.typeId ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              {t("comparator.inventory.refreshType")}
              {current.readAt && (
                <span className="font-normal">· {new Date(current.readAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
              )}
            </Button>
          )}
          <ToggleGroup size="sm" value={filter} onValueChange={setFilter} aria-label={t("comparator.inventory.filter")}>
            {FILTERS.map((f) => (
              <ToggleGroupItem key={f} value={f}>
                {t(`comparator.filters.${f}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <span className="flex-1" />
          <div className="relative">
            <Search aria-hidden className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input id="cmp-inv-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("comparator.inventory.search")} aria-label={t("comparator.inventory.search")} className="h-7 w-44 pl-7 text-xs" />
          </div>
        </header>
        {current?.warnings?.length ? (
          <ul role="status" className="space-y-0.5 border-b bg-warning/10 px-3 py-1.5 text-xs">
            {current.warnings.map((w, i) => (
              <li key={i} className="flex items-start gap-1.5">
                <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
                <span>
                  <b className={w.side === "left" ? "text-teal-700 dark:text-teal-400" : "text-indigo-700 dark:text-indigo-400"}>{t(`comparator.${w.side}`)}</b> · {i18n(w.i18n) || w.message}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="min-h-0 flex-1 overflow-auto" aria-busy={running || undefined}>
          {current?.pending ? (
            <p role="status" className="flex items-center gap-1.5 p-4 text-sm text-muted-foreground">
              <Loader2 aria-hidden className="size-4 shrink-0 animate-spin" /> {t("comparator.inventory.loadingType")}
            </p>
          ) : current?.error ? (
            /* role=alert : l'échec de lecture est annoncé, pas seulement coloré. */
            <p role="alert" className="flex items-start gap-1.5 p-4 text-sm text-destructive">
              <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" /> {i18n(current.error.i18n) || current.error.message}
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-muted text-xs tracking-wide text-foreground/75 uppercase">
                <tr>
                  <th className="px-3 py-2 text-left font-medium text-teal-700 dark:text-teal-400">{t("comparator.left")}</th>
                  <th className="px-3 py-2 text-left font-medium text-indigo-700 dark:text-indigo-400">{t("comparator.right")}</th>
                  <th className="px-3 py-2 text-left font-medium">{t("comparator.inventory.status")}</th>
                  <th className="px-3 py-2 text-left font-medium">{t("comparator.inventory.what")}</th>
                  <th className="px-3 py-2">
                    <span className="sr-only">{t("comparator.inventory.actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <InventoryLine key={`${r.left?.id ?? ""}|${r.right?.id ?? ""}|${i}`} r={r} type={current!} onOpen={onOpen} onPair={onPair} />
                ))}
                {!rows.length && (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                      {filter === "changes" ? t("comparator.inventory.aligned") : t("comparator.inventory.noRow")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
        {/* pr-20 : le bouton flottant de l'assistant ne recouvre pas « Exporter » (ni son focus). */}
        <footer className="flex flex-wrap items-center gap-2 border-t py-1.5 pr-20 pl-3 text-xs text-muted-foreground">
          <span role="status">{t("comparator.inventory.count", { count: rows.length, shown: rows.length, total: current?.rows.length ?? 0 })}</span>
          <span className="flex-1" />
          <Button variant="outline" size="sm" className="h-7" onClick={exportXlsx} disabled={inventory.types.some((x) => x.pending)}>
            <Download /> {t("comparator.export.button")}
          </Button>
        </footer>
      </section>
    </div>
  );
}

function InventoryLine({ r, type, onOpen, onPair }: { r: InventoryRow; type: InventoryType; onOpen: (t: CompareTarget) => void; onPair: (typeId: string, left: string, right: string) => void }) {
  const { t } = useTranslation();
  const open = () => onOpen({ typeId: type.typeId, left: r.left?.id ?? null, right: r.right?.id ?? null });
  const missing = <span className="text-muted-foreground italic">{t("comparator.inventory.missing")}</span>;
  return (
    <tr className="cursor-pointer border-b align-top hover:bg-muted/40" onClick={open}>
      <td className="px-3 py-1.5 font-mono text-xs">{r.left ? r.left.name : missing}</td>
      <td className="px-3 py-1.5 font-mono text-xs">{r.right ? r.right.name : missing}</td>
      <td className="px-3 py-1.5">
        <span className={cn("inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap", STATUS_TEXT[r.status])}>
          <span aria-hidden className={cn("size-1.5 rounded-full", STATUS_BG[r.status])} />
          {t(`comparator.status.${r.status}`)}
        </span>
        {r.match && r.match !== "exact" && <span className="ml-1 text-xs text-muted-foreground">· {t(`comparator.match.${r.match}`)}</span>}
      </td>
      <td className="px-3 py-1.5 text-xs text-muted-foreground">
        {r.status === "diff" ? (
          <span title={(r.changes ?? []).join("\n")}>
            <span className="font-mono">{(r.changes ?? []).slice(0, 3).join(", ")}</span>
            {(r.changes?.length ?? 0) > 3 && ` ${t("comparator.inventory.more", { count: r.changes!.length - 3 })}`}
          </span>
        ) : r.suggestion ? (
          <span className="text-primary">
            {t("comparator.inventory.renamed", { name: r.suggestion })}{" "}
            <Button
              type="button"
              variant="link"
              size="inline"
              onClick={(e) => {
                e.stopPropagation();
                if (r.left) onPair(type.typeId, r.left.name, r.suggestion!);
                else if (r.right) onPair(type.typeId, r.suggestion!, r.right.name);
              }}
            >
              {t("comparator.inventory.pair")}
            </Button>
          </span>
        ) : r.status === "onlyLeft" || r.status === "onlyRight" ? (
          t(r.status === "onlyLeft" ? "comparator.inventory.canCreateRight" : "comparator.inventory.canCreateLeft")
        ) : (
          "—"
        )}
      </td>
      <td className="px-3 py-1 text-right whitespace-nowrap">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={(e) => {
            e.stopPropagation();
            open();
          }}
          aria-label={t("comparator.inventory.compareNamed", { name: r.left?.name ?? r.right?.name ?? "" })}
          className={cn("text-primary hover:bg-primary/10 hover:text-primary", r.status === "same" && "text-muted-foreground")}
        >
          {t("comparator.inventory.compare")} <ArrowRight aria-hidden className="size-3.5" />
        </Button>
      </td>
    </tr>
  );
}
