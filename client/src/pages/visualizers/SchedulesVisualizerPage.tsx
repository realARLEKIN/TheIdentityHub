import { useEffect, useMemo, useState } from "react";
import { useEnvironmentFollowsClient, useEnvironmentsOfActiveClient } from "@/hooks/useActiveClient";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, Copy, Download, FileSpreadsheet, Loader2, RefreshCw, Search, X, XCircle } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { PageHeader } from "@/components/PageHeader";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApiErrorMessage, useI18nMessage } from "@/lib/i18nMessage";
import {
  getLastScheduleLoad,
  getScheduleReadiness,
  getScheduleWeek,
  installSchedulePack,
  listScheduleEnvironments,
  loadSchedules,
  type Conflict,
  type PlannedItem,
  type ScheduleCallStatus,
  type ScheduleLoadSummary,
  type ScheduleReadiness,
  type Severity,
  type WeekPlan,
} from "@/lib/schedules";
import type { I18nMessage } from "@/lib/types";
import { cn } from "@/lib/utils";
import { downloadXlsx } from "@/lib/xlsx";
import { AgendaGrid } from "./schedules/AgendaGrid";
import { useDescribe } from "./schedules/describe";
import { layoutWeek, loadOf, type Overflow } from "./schedules/layout";
import { PALETTE, dateLabel, formatDuration, hhmm } from "./schedules/palette";
import { scheduleFileName, scheduleWorkbook } from "./schedules/exportWorkbook";

/**
 * Agenda des traitements de fond d'un environnement : agrégations de sources, workflows planifiés,
 * recherches planifiées et campagnes de certification (SailPoint ISC), déclencheurs de jobs
 * (Saviynt, lus par un contrôle d'analytique SQL). Une semaine à la fois, dans le fuseau du tenant
 * ISC (UTC pour Saviynt), avec les chevauchements à surveiller.
 */

/** Mémoire de la session : environnement, onglet et semaine (oubliés au rechargement). */
const view: { env?: string; tab: string; week?: string; filters: Record<string, Record<string, unknown>> } = { tab: "agenda", filters: {} };

/**
 * État d'un filtre gardé pour la session, par environnement : il survit au changement de semaine
 * (la vue de semaine est remontée pendant le chargement) et au retour sur la page.
 */
function useKept<T>(envId: string, key: string, init: T): [T, (v: T | ((prev: T) => T)) => void] {
  const kept = (view.filters[envId] ??= {});
  const [value, setValue] = useState<T>(() => (key in kept ? (kept[key] as T) : init));
  const set = (v: T | ((prev: T) => T)) =>
    setValue((prev) => {
      const next = typeof v === "function" ? (v as (p: T) => T)(prev) : v;
      kept[key] = next;
      return next;
    });
  return [value, set];
}

const KNOWN_PALETTE: Record<string, number> = { accountAggregation: 0, groupAggregation: 1, workflow: 2, scheduledSearch: 3, campaign: 4, otherAggregation: 5 };
const SEVERITY_TONE: Record<Severity, string> = {
  high: "border-destructive/40 bg-destructive/10 text-destructive",
  medium: "border-warning/40 bg-warning/10 text-warning",
  low: "border-border bg-muted/40 text-muted-foreground",
};

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const shiftIso = (iso: string, days: number) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

export function SchedulesVisualizerPage() {
  const { t, i18n } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.explore") }, { label: t("nav.schedules") }]);
  const apiError = useApiErrorMessage();
  const qc = useQueryClient();

  const [params, setParams] = useSearchParams();
  const envId = params.get("env") ?? "";
  const envs = useQuery({ queryKey: ["schedules", "environments"], queryFn: listScheduleEnvironments });
  // Client actif (barre du haut) : seuls ses environnements sont proposés.
  const duClient = useEnvironmentsOfActiveClient(envs.data);
  useEnvironmentFollowsClient(envId, () => setParams({}, { replace: true }));
  const env = duClient?.find((e) => e.id === envId);

  useEffect(() => {
    if (envId || !duClient) return;
    const back = view.env && duClient.some((e) => e.id === view.env) ? view.env : duClient.length === 1 ? duClient[0].id : null;
    if (back) setParams({ env: back }, { replace: true });
  }, [duClient, envId, setParams]);
  useEffect(() => {
    if (envId) view.env = envId;
  }, [envId]);

  const readiness = useQuery({ queryKey: ["schedules", "readiness", env?.solutionId], queryFn: () => getScheduleReadiness(env!.solutionId), enabled: Boolean(env) });
  const last = useQuery({ queryKey: ["schedules", "load", envId], queryFn: () => getLastScheduleLoad(envId), enabled: Boolean(envId) });
  const [week, setWeekState] = useState(view.week ?? todayIso());
  const setWeek = (w: string) => {
    view.week = w;
    setWeekState(w);
  };
  const plan = useQuery({
    queryKey: ["schedules", "week", envId, week, last.data?.fetchedAt],
    queryFn: () => getScheduleWeek(envId, week),
    enabled: Boolean(envId && last.data),
    // Semaine suivante en chargement : la précédente reste affichée (même environnement seulement).
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[2] === envId ? prev : undefined),
  });

  const load = useMutation({
    mutationFn: () => loadSchedules(envId),
    onSuccess: (summary) => {
      qc.setQueryData(["schedules", "load", envId], summary);
      const failed = summary.statuses.filter((st) => st.status === "error" || st.status === "missing").length;
      if (failed && !summary.count) toast.error(t("visualizer.schedules.errors.loadFailed"));
      else toast.success(t("visualizer.schedules.loaded", { count: summary.count }));
    },
    onError: (err) => toast.error(apiError(err, "visualizer.schedules.errors.loadFailed")),
  });
  const install = useMutation({
    mutationFn: () => installSchedulePack(env!.solutionId),
    onSuccess: async (r) => {
      qc.setQueryData(["schedules", "readiness", env!.solutionId], r.readiness);
      await qc.invalidateQueries({ queryKey: ["schedules", "environments"] });
      const failed = r.calls.filter((c) => c.outcome === "error");
      if (failed.length) toast.error(t("visualizer.schedules.installFailed", { count: failed.length }));
      else toast.success(t("visualizer.schedules.installed", { count: r.calls.filter((c) => c.outcome === "created").length }));
    },
    onError: (err) => toast.error(apiError(err, "visualizer.schedules.errors.installFailed")),
  });

  const requiredMissing = readiness.data?.items.some((i) => i.required && i.status === "missing") ?? false;
  const showSetup = Boolean(env && readiness.data && (readiness.data.items.some((i) => i.status === "missing") || (readiness.data.setup && (!last.data || last.data.statuses.some((st) => st.status === "error")))));

  return (
    <div className="space-y-4">
      <PageHeader title={t("visualizer.schedules.title")} description={t("visualizer.schedules.description")} />

      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full max-w-md">
          <SearchableSelect
            aria-label={t("a11y.environment")}
            className="w-full"
            value={envId}
            onValueChange={(id) => setParams({ env: id })}
            placeholder={t("visualizer.schedules.pickEnvironment")}
            options={(duClient ?? []).map((e) => ({ value: e.id, label: `${e.clientName} · ${e.classification} (${e.tenantName}) — ${e.solutionName}` }))}
          />
        </div>
        {env && <Badge variant="secondary">{t(`visualizer.schedules.platform.${env.platform}`)}</Badge>}
        {env && (
          <Button size="sm" onClick={() => load.mutate()} disabled={load.isPending || requiredMissing}>
            {load.isPending ? <Loader2 className="animate-spin" /> : last.data ? <RefreshCw /> : <Download />} {t(last.data ? "visualizer.schedules.reload" : "visualizer.schedules.loadAction")}
          </Button>
        )}
        {last.data && (
          <span className="text-xs text-muted-foreground">{t("visualizer.schedules.readAt", { time: new Date(last.data.fetchedAt).toLocaleTimeString(i18n.language), count: last.data.count })}</span>
        )}
      </div>

      {duClient && duClient.length === 0 && <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{t("visualizer.schedules.noEnvironment")}</p>}
      {showSetup && readiness.data && <SetupCard readiness={readiness.data} installing={install.isPending} onInstall={() => install.mutate()} />}
      {last.data && <LoadStatus summary={last.data} />}
      {last.data && plan.data && <WeekView plan={plan.data} summary={last.data} week={week} setWeek={setWeek} />}
      {last.data && plan.isLoading && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />}
      {/* Semaine non calculée : le dire plutôt que laisser la page vide. */}
      {last.data && plan.isError && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {apiError(plan.error, "visualizer.schedules.errors.loadFailed")}
        </p>
      )}
    </div>
  );
}

/* ─── Préparation : appels du catalogue, contrôle SQL Saviynt ─────────────── */

function SetupCard({ readiness, installing, onInstall }: { readiness: ScheduleReadiness; installing: boolean; onInstall: () => void }) {
  const { t, i18n } = useTranslation();
  const missing = readiness.items.filter((i) => i.status === "missing");
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("visualizer.schedules.setup.copied"));
    } catch {
      toast.error(t("visualizer.schedules.setup.copyFailed"));
    }
  };
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4">
      <div>
        <h2 className="text-sm font-semibold">{t("visualizer.schedules.setup.title")}</h2>
        <p className="text-xs text-muted-foreground">{t("visualizer.schedules.setup.intro")}</p>
      </div>
      <ul className="space-y-1 text-xs">
        {readiness.items.map((i) => (
          <li key={i.key} className="flex flex-wrap items-center gap-2">
            {i.status === "ready" ? <CheckCircle2 className="size-3.5 text-success" aria-hidden /> : <XCircle className={cn("size-3.5", i.required ? "text-destructive" : "text-muted-foreground")} aria-hidden />}
            <span className="font-medium">{i.label}</span>
            <code className="text-[11px] text-muted-foreground">
              {i.expected.method} {i.expected.path}
            </code>
            <span className="text-muted-foreground">— {i18n.language.startsWith("fr") ? i.usage.fr : i.usage.en}</span>
            {i.required && i.status === "missing" && <Badge variant="destructive">{t("visualizer.schedules.setup.required")}</Badge>}
          </li>
        ))}
      </ul>
      {missing.length > 0 && (
        <Button size="sm" onClick={onInstall} disabled={installing}>
          {installing ? <Loader2 className="animate-spin" /> : <Download />} {t("visualizer.schedules.setup.install", { count: missing.length })}
        </Button>
      )}
      {readiness.setup && (
        <div className="space-y-2 rounded-md border bg-muted/30 p-3">
          <h3 className="text-xs font-semibold">{t("visualizer.schedules.setup.savTitle")}</h3>
          <ol className="list-decimal space-y-0.5 pl-5 text-xs text-muted-foreground">
            <li>{t("visualizer.schedules.setup.savStep1", { name: readiness.setup.analyticsName })}</li>
            <li>{t("visualizer.schedules.setup.savStep2")}</li>
            <li>{t("visualizer.schedules.setup.savStep3")}</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => copy(readiness.setup!.analyticsName)}>
              <Copy /> {t("visualizer.schedules.setup.copyName")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => copy(readiness.setup!.sql)}>
              <Copy /> {t("visualizer.schedules.setup.copySql")}
            </Button>
          </div>
          <pre className="max-h-64 overflow-auto rounded bg-background p-2 text-[11px] leading-snug">{readiness.setup.sql}</pre>
        </div>
      )}
    </section>
  );
}

/* ─── Résultat de la lecture ──────────────────────────────────────────────── */

function LoadStatus({ summary }: { summary: ScheduleLoadSummary }) {
  const { t } = useTranslation();
  const tr = useI18nMessage();
  const text = (m: I18nMessage | string | undefined) => (typeof m === "string" ? m : tr(m));
  const problems = summary.statuses.filter((s) => (s.status !== "ok" && s.status !== "notRun") || s.failures?.length);
  if (!problems.length && summary.timeZoneSource !== "fallback") return null;
  return (
    <div className="space-y-1.5 text-xs">
      {summary.timeZoneSource === "fallback" && (
        <p className="flex items-center gap-1.5 text-warning">
          <AlertTriangle className="size-3.5" aria-hidden /> {t("visualizer.schedules.tzFallback")}
        </p>
      )}
      {problems.map((s: ScheduleCallStatus) => (
        <details key={s.key} className={cn("rounded-md border px-2 py-1", s.status === "error" ? "border-destructive/40" : "border-warning/40")}>
          <summary className="cursor-pointer">
            <code className="text-[11px]">{s.key}</code> — {t(`visualizer.schedules.callStatus.${s.status}`)}
            {s.failures?.length ? ` · ${t("visualizer.schedules.failures", { count: s.failures.length })}` : ""}
            {s.message ? ` · ${text(s.message)}` : ""}
          </summary>
          {s.failures && (
            <>
              {/* Échecs regroupés par connecteur : un type de source qui échoue en bloc saute aux yeux. */}
              {s.failures.some((f) => f.detail) && (
                <p className="mt-1 pl-3">
                  {t("visualizer.schedules.failuresByConnector")}{" "}
                  {Object.entries(
                    s.failures.reduce<Record<string, number>>((acc, f) => {
                      const k = f.detail || "?";
                      acc[k] = (acc[k] ?? 0) + 1;
                      return acc;
                    }, {})
                  )
                    .sort(([, a], [, b]) => b - a)
                    .map(([k, n]) => `${k} ×${n}`)
                    .join(", ")}
                </p>
              )}
              <ul className="mt-1 space-y-0.5 pl-3 text-muted-foreground">
                {s.failures.slice(0, 20).map((f, i) => (
                  <li key={i}>
                    {f.name}
                    {f.detail ? ` (${f.detail})` : ""}: {text(f.message)} {f.httpStatus ? `(HTTP ${f.httpStatus})` : ""}
                  </li>
                ))}
              </ul>
            </>
          )}
        </details>
      ))}
    </div>
  );
}

/* ─── Semaine : filtres, agenda, liste, chevauchements ────────────────────── */

function WeekView({ plan, summary, week, setWeek }: { plan: WeekPlan; summary: ScheduleLoadSummary; week: string; setWeek: (w: string) => void }) {
  const { t, i18n } = useTranslation();
  const [tab, setTab] = useState(view.tab);
  const envId = summary.environment.id;
  const [hidden, setHidden] = useKept<Set<string>>(envId, "hidden", new Set());
  const [showInactive, setShowInactive] = useKept(envId, "showInactive", true);
  const [showFrequent, setShowFrequent] = useKept(envId, "showFrequent", true);
  const [query, setQuery] = useKept(envId, "query", "");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [overflow, setOverflow] = useState<Overflow | null>(null);

  const categories = useMemo(() => {
    const keys = [...new Set(plan.items.map((i) => i.category))];
    let next = 0;
    return keys.map((key) => ({ key, palette: KNOWN_PALETTE[key] ?? next++, count: plan.items.filter((i) => i.category === key).length }));
  }, [plan.items]);
  const paletteOf = (cat: string) => categories.find((c) => c.key === cat)?.palette ?? 0;
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return plan.items.filter(
      (i) => !hidden.has(i.category) && (showInactive || i.status === "active") && (showFrequent || !i.frequent) && (!q || `${i.name} ${i.target} ${i.schedule.text}`.toLowerCase().includes(q))
    );
  }, [plan.items, hidden, showInactive, showFrequent, query]);
  const layout = useMemo(() => layoutWeek(visible), [visible]);
  const load = useMemo(() => loadOf(visible), [visible]);
  const visibleIds = new Set(visible.map((i) => i.id));
  const conflicts = plan.conflicts.filter((c) => c.items.every((id) => visibleIds.has(id)));
  const describe = useDescribe();
  const exportExcel = () => {
    if (!visible.length) return toast.error(t("visualizer.schedules.export.empty"));
    const sheets = scheduleWorkbook({ plan, summary, items: visible, conflicts, categories, t, lang: i18n.language, describe });
    downloadXlsx(scheduleFileName(summary, plan.weekStart), sheets);
    toast.success(t("visualizer.schedules.export.done", { count: visible.length }));
  };
  const byId = new Map(plan.items.map((i) => [i.id, i]));
  const select = (ids: string[]) => {
    setOverflow(null);
    setSelected(new Set(ids));
  };
  const selectedItems = [...selected].map((id) => byId.get(id)).filter((x): x is PlannedItem => Boolean(x));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon-sm" aria-label={t("visualizer.schedules.prevWeek")} onClick={() => setWeek(shiftIso(plan.weekStart, -7))}>
          <ChevronLeft />
        </Button>
        <Button variant="outline" size="sm" onClick={() => setWeek(todayIso())} disabled={week === todayIso()}>
          {t("visualizer.schedules.thisWeek")}
        </Button>
        <Button variant="outline" size="icon-sm" aria-label={t("visualizer.schedules.nextWeek")} onClick={() => setWeek(shiftIso(plan.weekStart, 7))}>
          <ChevronRight />
        </Button>
        <span className="text-sm tabular-nums">
          {dateLabel(plan.weekStart, i18n.language)} – {dateLabel(plan.days[6], i18n.language)}
        </span>
        <Badge variant="outline" className="ml-auto">
          {t(`visualizer.schedules.tz.${summary.timeZoneSource}`, { tz: plan.displayTimeZone })}
        </Badge>
        <Button variant="outline" size="sm" onClick={exportExcel} title={t("visualizer.schedules.export.hint")}>
          <FileSpreadsheet /> {t("visualizer.schedules.export.action")}
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <aside className="space-y-4">
          {overflow ? (
            <OverflowPanel overflow={overflow} day={plan.days[overflow.day]} onPick={(id) => select([id])} onClose={() => setOverflow(null)} />
          ) : selectedItems.length ? (
            selectedItems.map((it) => <Detail key={it.id} item={it} plan={plan} paletteOf={paletteOf} onClose={() => select([...selected].filter((x) => x !== it.id))} onSelect={select} />)
          ) : (
            <div className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
              <CalendarClock className="size-5" aria-hidden />
              {t("visualizer.schedules.pick")}
            </div>
          )}
          <div className="relative">
            <Search className="pointer-events-none absolute top-2 left-2 size-3.5 text-muted-foreground" aria-hidden />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("visualizer.schedules.search")} aria-label={t("visualizer.schedules.search")} className="h-8 pl-7 text-xs" />
          </div>
          <section className="space-y-1.5">
            <h2 className="text-xs font-semibold text-muted-foreground uppercase">{t("visualizer.schedules.categories")}</h2>
            {categories.map((c) => (
              <label key={c.key} className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={!hidden.has(c.key)}
                  onCheckedChange={(v) =>
                    setHidden((h) => {
                      const next = new Set(h);
                      if (v) next.delete(c.key);
                      else next.add(c.key);
                      return next;
                    })
                  }
                />
                <span className={cn("size-2.5 rounded-full", PALETTE[c.palette % PALETTE.length].dot)} aria-hidden />
                <span className="flex-1 truncate">{t(`visualizer.schedules.category.${c.key}`, { defaultValue: c.key })}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{c.count}</span>
              </label>
            ))}
          </section>
          <section className="space-y-2">
            <label className="flex items-center justify-between gap-2 text-sm">
              {t("visualizer.schedules.showInactive")}
              <Switch size="sm" checked={showInactive} onCheckedChange={setShowInactive} />
            </label>
            <label className="flex items-center justify-between gap-2 text-sm">
              {t("visualizer.schedules.showFrequent")}
              <Switch size="sm" checked={showFrequent} onCheckedChange={setShowFrequent} />
            </label>
          </section>
          <Stats plan={plan} visible={visible} load={load} conflicts={conflicts} />
        </aside>

        <Tabs
          value={tab}
          onValueChange={(v) => {
            view.tab = String(v);
            setTab(String(v));
          }}
          className="min-w-0 gap-2"
        >
          <TabsList>
            <TabsTrigger value="agenda">{t("visualizer.schedules.tabs.agenda")}</TabsTrigger>
            <TabsTrigger value="list">{t("visualizer.schedules.tabs.list")}</TabsTrigger>
            <TabsTrigger value="overlaps">
              {t("visualizer.schedules.tabs.overlaps")}
              {conflicts.some((c) => c.severity === "high") && <span className="ml-1 size-1.5 rounded-full bg-destructive" aria-hidden />}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="agenda">
            <AgendaGrid days={plan.days} layout={layout} load={load} paletteOf={paletteOf} selected={selected} onSelect={(id) => select(id ? [id] : [])} onOverflow={setOverflow} now={plan.now} />
            <p className="mt-2 text-xs text-muted-foreground">{t("visualizer.schedules.legend", { tz: plan.displayTimeZone })}</p>
          </TabsContent>
          <TabsContent value="list">
            <ListView items={visible} paletteOf={paletteOf} selected={selected} onSelect={(id) => select([id])} />
          </TabsContent>
          <TabsContent value="overlaps">
            <ConflictsView conflicts={conflicts} byId={byId} days={plan.days} onSelect={select} />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

function Stats({ plan, visible, load, conflicts }: { plan: WeekPlan; visible: PlannedItem[]; load: number[][]; conflicts: Conflict[] }) {
  const { t, i18n } = useTranslation();
  const runs = visible.reduce((n, i) => n + i.runsCount, 0);
  let peak = { day: 0, hour: 0, n: 0 };
  load.forEach((hours, day) => hours.forEach((n, hour) => n > peak.n && (peak = { day, hour, n })));
  const unread = plan.items.filter((i) => i.error).length;
  const high = conflicts.filter((c) => c.severity === "high").length;
  const medium = conflicts.filter((c) => c.severity === "medium").length;
  return (
    <section className="grid grid-cols-2 gap-2 text-center">
      <Stat label={t("visualizer.schedules.stats.schedules")} value={visible.length} />
      <Stat label={t("visualizer.schedules.stats.runs")} value={runs.toLocaleString(i18n.language)} />
      {peak.n > 0 && (
        <div className="col-span-2 rounded-md border p-2 text-left text-xs">
          <div className="text-muted-foreground">{t("visualizer.schedules.stats.peak")}</div>
          <div className="font-medium">
            <span className="capitalize">{dateLabel(plan.days[peak.day], i18n.language, { weekday: "long" })}</span> {hhmm(peak.hour * 60)}–{hhmm(peak.hour * 60 + 60)} · {t("visualizer.schedules.busyMinutes", { count: peak.n })}
          </div>
        </div>
      )}
      {(high > 0 || medium > 0) && <div className="col-span-2 rounded-md border border-warning/40 p-2 text-left text-xs">{t("visualizer.schedules.stats.overlaps", { high, medium })}</div>}
      {unread > 0 && <div className="col-span-2 rounded-md border border-destructive/40 p-2 text-left text-xs text-destructive">{t("visualizer.schedules.stats.unread", { count: unread })}</div>}
    </section>
  );
}

const Stat = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="rounded-md border p-2">
    <div className="text-lg font-semibold tabular-nums">{value}</div>
    <div className="text-[11px] text-muted-foreground">{label}</div>
  </div>
);

const nextKey = (n: PlannedItem["next"]) => (n ? `${n.date}${String(n.minute).padStart(4, "0")}` : "~");
const nextLabel = (next: PlannedItem["next"], lang: string) => (next ? `${dateLabel(next.date, lang, { weekday: "short", day: "numeric", month: "short" })} ${hhmm(next.minute)}` : "—");

function ListView({ items, paletteOf, selected, onSelect }: { items: PlannedItem[]; paletteOf: (c: string) => number; selected: Set<string>; onSelect: (id: string) => void }) {
  const { t, i18n } = useTranslation();
  const describe = useDescribe();
  const rows = [...items].sort((a, b) => nextKey(a.next).localeCompare(nextKey(b.next)));
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full min-w-[52rem] text-xs">
        <thead className="border-b bg-muted/40 text-left text-muted-foreground">
          <tr>
            <th className="p-2 font-medium">{t("visualizer.schedules.col.name")}</th>
            <th className="p-2 font-medium">{t("visualizer.schedules.col.schedule")}</th>
            <th className="p-2 text-right font-medium">{t("visualizer.schedules.col.runs")}</th>
            <th className="p-2 text-right font-medium">{t("visualizer.schedules.col.busy")}</th>
            <th className="p-2 font-medium">{t("visualizer.schedules.col.next")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((i) => (
            <tr key={i.id} onClick={() => onSelect(i.id)} className={cn("cursor-pointer border-b last:border-0 hover:bg-muted/40", selected.has(i.id) && "bg-muted")}>
              <td className="p-2">
                <div className="flex items-center gap-2">
                  <span className={cn("size-2.5 shrink-0 rounded-full", PALETTE[paletteOf(i.category) % PALETTE.length].dot)} aria-hidden />
                  <span className="font-medium">{i.name}</span>
                  {i.status !== "active" && <Badge variant="outline">{t(`visualizer.schedules.status.${i.status}`)}</Badge>}
                  {(i.conflict === "high" || i.conflict === "medium") && <AlertTriangle className={cn("size-3", i.conflict === "high" ? "text-destructive" : "text-warning")} aria-label={t(`visualizer.schedules.severity.${i.conflict}`)} />}
                </div>
                <div className="pl-4.5 text-muted-foreground">{i.target}</div>
              </td>
              <td className={cn("p-2", i.error && "text-destructive")}>
                <div>{describe(i)}</div>
                <code className="text-[11px] break-all text-muted-foreground">
                  {i.schedule.kind === "cron" ? `${i.schedule.text} · ` : ""}
                  {i.timeZone}
                </code>
              </td>
              <td className="p-2 text-right tabular-nums">{i.runsCount.toLocaleString(i18n.language)}</td>
              <td className="p-2 text-right tabular-nums">{formatDuration(i.runsCount * i.durationMin)}</td>
              <td className="p-2 whitespace-nowrap">{nextLabel(i.next, i18n.language)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const windowLabel = (w: { day: number; start: number; end: number }, days: string[], lang: string) => `${dateLabel(days[w.day], lang, { weekday: "short" })} ${hhmm(w.start)}–${hhmm(w.end)}`;

function ConflictsView({ conflicts, byId, days, onSelect }: { conflicts: Conflict[]; byId: Map<string, PlannedItem>; days: string[]; onSelect: (ids: string[]) => void }) {
  const { t, i18n } = useTranslation();
  const [showLow, setShowLow] = useState(false);
  const shown = conflicts.filter((c) => showLow || c.severity !== "low");
  const lowCount = conflicts.filter((c) => c.severity === "low").length;
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">{t("visualizer.schedules.overlaps.intro")}</p>
      <label className="flex items-center gap-2 text-xs">
        <Switch size="sm" checked={showLow} onCheckedChange={setShowLow} />
        {t("visualizer.schedules.overlaps.showLow", { count: lowCount })}
      </label>
      {shown.length === 0 && <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{t("visualizer.schedules.overlaps.none")}</p>}
      <ul className="space-y-2">
        {shown.map((c) => (
          <li key={`${c.kind}-${c.items.join("|")}`} className={cn("rounded-lg border p-2 text-xs", SEVERITY_TONE[c.severity])}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={c.severity === "high" ? "destructive" : "secondary"}>{t(`visualizer.schedules.severity.${c.severity}`)}</Badge>
              <span className="font-medium">{t(`visualizer.schedules.overlaps.kind.${c.kind}`)}</span>
              <span className="opacity-80">· {t("visualizer.schedules.overlaps.times", { count: c.count })}</span>
              <Button variant="ghost" size="xs" className="ml-auto" onClick={() => onSelect(c.items)}>
                {t("visualizer.schedules.overlaps.show")}
              </Button>
            </div>
            <div className="mt-1">
              {c.items.map((id, i) => (
                <span key={id}>
                  {i > 0 && " ↔ "}
                  <Button type="button" variant="link" size="inline" onClick={() => onSelect([id])}>
                    {byId.get(id)?.name ?? id}
                  </Button>
                </span>
              ))}
            </div>
            <div className="mt-1 opacity-80">{t(`visualizer.schedules.overlaps.explain.${c.kind}`)}</div>
            <div className="mt-1 flex flex-wrap gap-1">
              {c.windows.slice(0, 6).map((w, i) => (
                <code key={i} className="rounded bg-background/60 px-1 text-[11px]">
                  {windowLabel(w, days, i18n.language)}
                </code>
              ))}
              {c.count > 6 && <span className="text-[11px] opacity-70">…</span>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function OverflowPanel({ overflow, day, onPick, onClose }: { overflow: Overflow; day: string; onPick: (id: string) => void; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  return (
    <div className="space-y-2 rounded-lg border bg-card p-3">
      <div className="flex items-start gap-2">
        <h2 className="flex-1 text-sm font-semibold">{t("visualizer.schedules.moreRunsTitle", { count: overflow.hidden.length, day: dateLabel(day, i18n.language, { weekday: "long", day: "numeric", month: "long" }) })}</h2>
        <Button variant="ghost" size="icon-sm" aria-label={t("common.close", { defaultValue: "Close" })} onClick={onClose}>
          <X />
        </Button>
      </div>
      <ul className="space-y-1 text-xs">
        {overflow.hidden.map((e) => (
          <li key={e.key}>
            <button type="button" className="w-full rounded px-1 py-0.5 text-left hover:bg-muted" onClick={() => onPick(e.item.id)}>
              <span className="tabular-nums">
                {hhmm(e.start)}–{hhmm(e.end)}
              </span>{" "}
              <span className="font-medium">{e.item.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Detail({ item, plan, paletteOf, onClose, onSelect }: { item: PlannedItem; plan: WeekPlan; paletteOf: (c: string) => number; onClose: () => void; onSelect: (ids: string[]) => void }) {
  const { t, i18n } = useTranslation();
  const describe = useDescribe();
  const mine = plan.conflicts.filter((c) => c.items.includes(item.id) && c.severity !== "low");
  const byId = new Map(plan.items.map((i) => [i.id, i]));
  const rows: [string, React.ReactNode][] = [
    [t("visualizer.schedules.field.target"), item.target],
    [t("visualizer.schedules.field.schedule"), describe(item)],
    [
      t("visualizer.schedules.field.source"),
      <code key="c" className="break-all">
        {item.schedule.text}
      </code>,
    ],
    [t("visualizer.schedules.field.timeZone"), `${item.timeZone} · ${t(`visualizer.schedules.tzSource.${item.timeZoneSource}`)}`],
    [t("visualizer.schedules.field.duration"), `${formatDuration(item.durationMin)} · ${t(`visualizer.schedules.durationSource.${item.durationSource}`)}${item.maxDurationMin ? ` · max ${formatDuration(item.maxDurationMin)}` : ""}`],
    [t("visualizer.schedules.field.week"), `${t("visualizer.schedules.runs", { count: item.runsCount })} · ${formatDuration(item.runsCount * item.durationMin)}`],
    [t("visualizer.schedules.field.next"), nextLabel(item.next, i18n.language)],
  ];
  return (
    <div className="space-y-3 rounded-lg border bg-card p-3">
      <div className="flex items-start gap-2">
        <span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", PALETTE[paletteOf(item.category) % PALETTE.length].dot)} aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold break-words">{item.name}</h2>
          <div className="mt-1 flex flex-wrap gap-1">
            <Badge variant="secondary">{t(`visualizer.schedules.category.${item.category}`, { defaultValue: item.category })}</Badge>
            <Badge variant={item.status === "active" ? "outline" : "destructive"}>{t(`visualizer.schedules.status.${item.status}`)}</Badge>
            {item.note && <Badge variant="destructive">{item.note}</Badge>}
          </div>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label={t("common.close", { defaultValue: "Close" })} onClick={onClose}>
          <X />
        </Button>
      </div>
      {item.error && <p className="text-xs text-destructive">{t("visualizer.schedules.unreadable", { reason: item.error })}</p>}
      <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-1 text-xs">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="min-w-0 break-words">{v}</dd>
          </div>
        ))}
      </dl>
      {mine.length > 0 && (
        <div className="space-y-1 text-xs">
          <h3 className="font-medium">{t("visualizer.schedules.field.overlaps")}</h3>
          <ul className="space-y-1">
            {mine.map((c) => {
              const other = c.items.find((id) => id !== item.id);
              return (
                <li key={`${c.kind}-${c.items.join("|")}`} className={cn("rounded border px-1.5 py-1", SEVERITY_TONE[c.severity])}>
                  {t(`visualizer.schedules.overlaps.kind.${c.kind}`)}
                  {other && (
                    <>
                      {" — "}
                      <Button type="button" variant="link" size="inline" onClick={() => onSelect([item.id, other])}>
                        {byId.get(other)?.name ?? other}
                      </Button>
                    </>
                  )}
                  <span className="opacity-75"> · {t("visualizer.schedules.overlaps.times", { count: c.count })}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <details className="text-xs">
        <summary className="cursor-pointer font-medium">{t("visualizer.schedules.field.origin")}</summary>
        <code className="mt-1 block text-[11px] break-words text-muted-foreground">{item.origin}</code>
        <pre className="mt-1 max-h-48 overflow-auto rounded bg-muted p-2 text-[11px] leading-snug">{JSON.stringify(item.raw, null, 2)}</pre>
      </details>
    </div>
  );
}
