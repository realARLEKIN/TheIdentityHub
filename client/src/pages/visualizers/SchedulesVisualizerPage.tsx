import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { AlertTriangle, CalendarClock, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { PageHeader } from "@/components/PageHeader";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { summarizeTime, type Cron } from "@/lib/cron";
import { cn } from "@/lib/utils";
import { AgendaGrid } from "./schedules/AgendaGrid";
import { MOCK_SNAPSHOTS, type ScheduleItem, type ScheduleSnapshot } from "./schedules/fixtures";
import { parseItem, planWeek, startOfWeek, type WeekPlan } from "./schedules/layout";
import { PALETTE, hhmm } from "./schedules/palette";

/**
 * Agenda des traitements de fond d'un environnement : agrégations de sources et workflows planifiés
 * (SailPoint ISC), déclencheurs de jobs (Saviynt), placés sur une semaine pour voir ce qui tourne
 * quand, ce qui se chevauche et les heures chargées.
 *
 * MAQUETTE : données fictives (schedules/fixtures.ts) ; la lecture réelle viendra ensuite.
 */

/** Mémoire de la session : dernier environnement et onglet (oubliés au rechargement). */
const view: { snap: string; tab: string } = { snap: MOCK_SNAPSHOTS[0].id, tab: "agenda" };

export function SchedulesVisualizerPage() {
  const { t, i18n } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.visualizers") }, { label: t("nav.schedules") }]);

  const [snapId, setSnapId] = useState(view.snap);
  const [tab, setTab] = useState(view.tab);
  const snap = MOCK_SNAPSHOTS.find((s) => s.id === snapId) ?? MOCK_SNAPSHOTS[0];
  const now = useMemo(() => new Date(), []);
  const [weekStart, setWeekStart] = useState(() => startOfWeek(now));
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [showInactive, setShowInactive] = useState(true);
  const [showFrequent, setShowFrequent] = useState(true);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  const switchSnap = (id: string) => {
    view.snap = id;
    setSnapId(id);
    setHidden(new Set());
    setSelected(null);
  };

  const fullPlan = useMemo(() => planWeek(snap.items, weekStart, now), [snap, weekStart, now]);
  const frequent = useMemo(() => new Set(fullPlan.entries.filter((e) => e.band).map((e) => e.item.id)), [fullPlan]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return snap.items.filter(
      (i) =>
        !hidden.has(i.category) &&
        (showInactive || i.status === "active") &&
        (showFrequent || !frequent.has(i.id)) &&
        (!q || `${i.name} ${i.target} ${i.cron}`.toLowerCase().includes(q))
    );
  }, [snap, hidden, showInactive, showFrequent, frequent, query]);
  const plan = useMemo(() => planWeek(visible, weekStart, now), [visible, weekStart, now]);
  const paletteOf = (cat: string) => snap.categories.find((c) => c.key === cat)?.palette ?? 0;
  const days = Array.from({ length: 7 }, (_, i) => new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i));
  const fmt = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "short", year: "numeric" });
  const shiftWeek = (n: number) => setWeekStart((w) => new Date(w.getFullYear(), w.getMonth(), w.getDate() + 7 * n));
  const sel = snap.items.find((i) => i.id === selected) ?? null;

  return (
    <div className="space-y-4">
      <PageHeader title={t("visualizer.schedules.title")} description={t("visualizer.schedules.description")} />

      <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <span>{t("visualizer.schedules.mock")}</span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full max-w-md">
          <SearchableSelect
            aria-label={t("a11y.environment")}
            className="w-full"
            value={snap.id}
            onValueChange={switchSnap}
            options={MOCK_SNAPSHOTS.map((s) => ({ value: s.id, label: s.label }))}
          />
        </div>
        <Badge variant="secondary">{t(`visualizer.schedules.platform.${snap.platform}`)}</Badge>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="outline" size="icon-sm" aria-label={t("visualizer.schedules.prevWeek")} onClick={() => shiftWeek(-1)}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="sm" onClick={() => setWeekStart(startOfWeek(now))}>
            {t("visualizer.schedules.thisWeek")}
          </Button>
          <Button variant="outline" size="icon-sm" aria-label={t("visualizer.schedules.nextWeek")} onClick={() => shiftWeek(1)}>
            <ChevronRight />
          </Button>
          <span className="ml-2 text-sm tabular-nums">
            {fmt.format(days[0])} – {fmt.format(days[6])}
          </span>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <aside className="space-y-4">
          {sel ? <Detail item={sel} plan={fullPlan} tz={snap.timeZone} palette={paletteOf(sel.category)} onClose={() => setSelected(null)} /> : <EmptyDetail />}
          <div className="relative">
            <Search className="pointer-events-none absolute top-2 left-2 size-3.5 text-muted-foreground" aria-hidden />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("visualizer.schedules.search")} aria-label={t("visualizer.schedules.search")} className="h-8 pl-7 text-xs" />
          </div>
          <section className="space-y-1.5">
            <h2 className="text-xs font-semibold text-muted-foreground uppercase">{t("visualizer.schedules.categories")}</h2>
            {snap.categories.map((c) => {
              const n = snap.items.filter((i) => i.category === c.key).length;
              return (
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
                  <span className="flex-1">{t(`visualizer.schedules.category.${c.key}`, { defaultValue: c.key })}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{n}</span>
                </label>
              );
            })}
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
          <Stats snap={snap} plan={fullPlan} />
          <section className="space-y-1 rounded-md border bg-muted/30 p-2">
            <h2 className="text-xs font-semibold text-muted-foreground uppercase">{t("visualizer.schedules.readFrom")}</h2>
            <ul className="space-y-1">
              {snap.reads.map((r) => (
                <li key={r} className="font-mono text-[10px] leading-snug break-words">
                  {r}
                </li>
              ))}
            </ul>
          </section>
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
          </TabsList>
          <TabsContent value="agenda">
            <AgendaGrid days={days} entries={plan.entries} load={plan.load} paletteOf={paletteOf} selected={selected} onSelect={setSelected} now={now} />
            <p className="mt-2 text-xs text-muted-foreground">{t("visualizer.schedules.legend", { tz: snap.timeZone })}</p>
          </TabsContent>
          <TabsContent value="list">
            <ListView items={visible} plan={plan} paletteOf={paletteOf} selected={selected} onSelect={setSelected} />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

function Stats({ snap, plan }: { snap: ScheduleSnapshot; plan: WeekPlan }) {
  const { t, i18n } = useTranslation();
  const total = [...plan.runs.values()].reduce((a, b) => a + b, 0);
  let peak = { day: 0, hour: 0, n: 0 };
  plan.load.forEach((hours, day) => hours.forEach((n, hour) => n > peak.n && (peak = { day, hour, n })));
  const dayName = new Intl.DateTimeFormat(i18n.language, { weekday: "long" }).format(new Date(2024, 0, 1 + peak.day));
  return (
    <section className="grid grid-cols-2 gap-2 text-center">
      <Stat label={t("visualizer.schedules.stats.schedules")} value={snap.items.length} />
      <Stat label={t("visualizer.schedules.stats.runs")} value={total.toLocaleString()} />
      <div className="col-span-2 rounded-md border p-2 text-left text-xs">
        <div className="text-muted-foreground">{t("visualizer.schedules.stats.peak")}</div>
        <div className="font-medium capitalize">
          {dayName} {hhmm(peak.hour * 60)}–{hhmm(peak.hour * 60 + 60)} · {t("visualizer.schedules.busyMinutes", { count: peak.n })}
        </div>
      </div>
      {plan.errors.size > 0 && (
        <div className="col-span-2 rounded-md border border-destructive/40 p-2 text-left text-xs text-destructive">{t("visualizer.schedules.stats.unread", { count: plan.errors.size })}</div>
      )}
    </section>
  );
}

const Stat = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="rounded-md border p-2">
    <div className="text-lg font-semibold tabular-nums">{value}</div>
    <div className="text-[11px] text-muted-foreground">{label}</div>
  </div>
);

/** « Lun–Ven · 06:00 », « Tous les jours · toutes les 10 min »… */
function useDescribe() {
  const { t, i18n } = useTranslation();
  const wd = (d: number) => new Intl.DateTimeFormat(i18n.language, { weekday: "short" }).format(new Date(2024, 0, 7 + d));
  return (item: ScheduleItem): string => {
    const cron = parseItem(item);
    if (typeof cron === "string") return t("visualizer.schedules.unreadable", { reason: cron });
    return `${describeDays(cron, wd, t)} · ${describeTime(cron, t)}`;
  };
}

function describeDays(c: Cron, wd: (d: number) => string, t: TFunction) {
  const parts: string[] = [];
  if (!c.daysAny) parts.push(t("visualizer.schedules.desc.monthDays", { days: [...c.days].join(", ") }));
  if (!c.weekdaysAny && c.weekdays.size < 7) {
    const days = [1, 2, 3, 4, 5, 6, 0].filter((d) => c.weekdays.has(d));
    const isWorkweek = days.length === 5 && days.every((d) => d >= 1 && d <= 5);
    parts.push(isWorkweek ? `${wd(1)}–${wd(5)}` : days.map(wd).join(", "));
  }
  if (c.months.size < 12) parts.push(t("visualizer.schedules.desc.months", { months: [...c.months].join(", ") }));
  return parts.length ? parts.join(" · ") : t("visualizer.schedules.desc.everyDay");
}

function describeTime(c: Cron, t: TFunction) {
  const s = summarizeTime(c);
  if (s.kind === "everyMinutes")
    return s.hours.length ? t("visualizer.schedules.desc.everyMinutesBetween", { count: s.step, from: hhmm(s.hours[0] * 60), to: hhmm(s.hours[s.hours.length - 1] * 60 + 59) }) : t("visualizer.schedules.every", { count: s.step });
  if (s.kind === "everyHours") return t("visualizer.schedules.desc.everyHours", { count: s.step, minute: String(s.minute).padStart(2, "0") });
  return s.times.length > 6 ? t("visualizer.schedules.desc.manyTimes", { count: s.times.length }) : s.times.join(", ");
}

function ListView({ items, plan, paletteOf, selected, onSelect }: { items: ScheduleItem[]; plan: WeekPlan; paletteOf: (c: string) => number; selected: string | null; onSelect: (id: string) => void }) {
  const { t, i18n } = useTranslation();
  const describe = useDescribe();
  const nextFmt = new Intl.DateTimeFormat(i18n.language, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const rows = [...items].sort((a, b) => (plan.next.get(a.id)?.getTime() ?? Infinity) - (plan.next.get(b.id)?.getTime() ?? Infinity));
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full min-w-[48rem] text-xs">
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
          {rows.map((i) => {
            const runs = plan.runs.get(i.id) ?? 0;
            const next = plan.next.get(i.id);
            return (
              <tr key={i.id} onClick={() => onSelect(i.id)} className={cn("cursor-pointer border-b last:border-0 hover:bg-muted/40", selected === i.id && "bg-muted")}>
                <td className="p-2">
                  <div className="flex items-center gap-2">
                    <span className={cn("size-2.5 shrink-0 rounded-full", PALETTE[paletteOf(i.category) % PALETTE.length].dot)} aria-hidden />
                    <span className="font-medium">{i.name}</span>
                    {i.status !== "active" && <Badge variant="outline">{t(`visualizer.schedules.status.${i.status}`)}</Badge>}
                  </div>
                  <div className="pl-4.5 text-muted-foreground">{i.target}</div>
                </td>
                <td className="p-2">
                  <div>{describe(i)}</div>
                  <code className="text-[10px] text-muted-foreground">{i.cron}</code>
                </td>
                <td className="p-2 text-right tabular-nums">{runs.toLocaleString()}</td>
                <td className="p-2 text-right tabular-nums">{formatDuration(runs * i.durationMin)}</td>
                <td className="p-2 whitespace-nowrap">{i.status === "active" && next ? nextFmt.format(next) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function formatDuration(min: number) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h} h ${String(min % 60).padStart(2, "0")}` : `${h} h`;
}

function EmptyDetail() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
      <CalendarClock className="size-5" aria-hidden />
      {t("visualizer.schedules.pick")}
    </div>
  );
}

function Detail({ item, plan, tz, palette, onClose }: { item: ScheduleItem; plan: WeekPlan; tz: string; palette: number; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const describe = useDescribe();
  const runs = plan.runs.get(item.id) ?? 0;
  const next = plan.next.get(item.id);
  const nextFmt = new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const rows: [string, React.ReactNode][] = [
    [t("visualizer.schedules.field.target"), item.target],
    [t("visualizer.schedules.field.schedule"), describe(item)],
    [t("visualizer.schedules.field.cron"), <code key="c">{item.cron}</code>],
    [t("visualizer.schedules.field.timeZone"), item.timeZone ?? t("visualizer.schedules.tenantTz", { tz })],
    [t("visualizer.schedules.field.duration"), formatDuration(item.durationMin)],
    [t("visualizer.schedules.field.week"), `${t("visualizer.schedules.runs", { count: runs })} · ${formatDuration(runs * item.durationMin)}`],
    [t("visualizer.schedules.field.next"), item.status === "active" && next ? nextFmt.format(next) : "—"],
  ];
  return (
    <div className="space-y-3 rounded-lg border bg-card p-3">
      <div className="flex items-start gap-2">
        <span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", PALETTE[palette % PALETTE.length].dot)} aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold break-words">{item.name}</h2>
          <div className="mt-1 flex flex-wrap gap-1">
            <Badge variant="secondary">{t(`visualizer.schedules.category.${item.category}`, { defaultValue: item.category })}</Badge>
            <Badge variant={item.status === "active" ? "outline" : "destructive"}>{t(`visualizer.schedules.status.${item.status}`)}</Badge>
          </div>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label={t("common.close", { defaultValue: "Close" })} onClick={onClose}>
          <X />
        </Button>
      </div>
      <dl className="grid grid-cols-[7rem_1fr] gap-x-2 gap-y-1 text-xs">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="break-words">{v}</dd>
          </div>
        ))}
      </dl>
      {item.chain && (
        <div className="space-y-1 text-xs">
          <h3 className="font-medium">{t("visualizer.schedules.field.chain")}</h3>
          <ol className="list-decimal space-y-0.5 pl-5">
            {item.chain.map((c) => (
              <li key={c.name}>
                {c.name} <span className="text-muted-foreground">· {formatDuration(c.durationMin)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <div className="space-y-1 text-xs">
        <h3 className="font-medium">{t("visualizer.schedules.field.origin")}</h3>
        <code className="block text-[10px] break-words text-muted-foreground">{item.origin}</code>
        <pre className="max-h-48 overflow-auto rounded bg-muted p-2 text-[10px] leading-snug">{JSON.stringify(item.raw, null, 2)}</pre>
      </div>
    </div>
  );
}
