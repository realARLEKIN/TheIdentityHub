import { fromIscSchedule, fromWorkflow, matchesDay, parseCron, RuleError, summarize, type IscSchedule, type Rule, type RuleSummary, type WorkflowSchedule } from "./rule";
import { addDays, instantToWall, isoDate, wallToInstant } from "./zone";

/**
 * Une semaine d'agenda : les départs de chaque planification placés dans le fuseau d'affichage,
 * la charge heure par heure, et les chevauchements qui méritent l'attention.
 *
 * Chevauchements (sur les instants réels, durée estimée de chaque exécution) :
 *   - `overrun`      : une exécution n'est pas finie quand la suivante de la même planification part ;
 *   - `sameTarget`   : deux planifications du même objet en même temps (agrégations comptes et droits
 *                      d'une même source ISC ; déclencheurs Saviynt du même job, qui s'attendent) ;
 *   - `sameCategory` : deux traitements de même nature en même temps (charge sur les mêmes ressources) ;
 *   - `concurrent`   : le reste des exécutions simultanées, pour mémoire.
 * Les planifications « fréquentes » (au moins un départ par heure) chevauchent tout par nature :
 * elles ne comptent que pour `overrun` et `sameTarget`.
 */

export type ScheduleSource =
  | { kind: "cron"; expression: string }
  | { kind: "isc"; schedule: IscSchedule }
  | { kind: "workflow"; attributes: WorkflowSchedule };

export type ScheduleItem = {
  id: string;
  name: string;
  category: string;
  /** Objet planifié, affiché (« Workday », « DATA · ApplicationDataImportJob »). */
  target: string;
  /** Clé de l'objet pour les chevauchements « même objet » (null : sans objet commun). */
  targetKey: string | null;
  status: "active" | "paused" | "disabled";
  /** Fuseau (IANA) dans lequel la planification est écrite, et d'où il vient. */
  timeZone: string;
  timeZoneSource: "item" | "tenant" | "utc" | "fallback";
  source: ScheduleSource;
  /** Durée estimée d'une exécution (minutes) et d'où elle vient. */
  durationMin: number;
  durationSource: "history" | "estimate";
  maxDurationMin?: number;
  /** Appel du catalogue d'où vient la planification. */
  origin: string;
  raw: unknown;
  /** Lecture impossible côté plateforme (message), la planification reste listée. */
  note?: string;
};

export type Run = { day: number; start: number; end: number; cont?: boolean };
export type Severity = "high" | "medium" | "low";
export type ConflictKind = "overrun" | "sameTarget" | "sameCategory" | "concurrent";

export type Conflict = {
  kind: ConflictKind;
  severity: Severity;
  items: string[];
  count: number;
  /** Premières fenêtres de chevauchement (jour de la semaine, minutes). */
  windows: { day: number; start: number; end: number }[];
};

export type PlannedItem = Omit<ScheduleItem, "source"> & {
  schedule: { kind: ScheduleSource["kind"]; text: string };
  summary: RuleSummary | null;
  error?: string;
  runs: Run[];
  runsCount: number;
  truncated?: boolean;
  frequent: boolean;
  next: { date: string; minute: number } | null;
  conflict: Severity | null;
};

export type WeekPlan = {
  displayTimeZone: string;
  weekStart: string;
  days: string[];
  now: { day: number; minute: number } | null;
  items: PlannedItem[];
  conflicts: Conflict[];
  /** Minutes d'exécution par jour et par heure (7 × 24), planifications actives. */
  load: number[][];
};

const SEVERITY: Record<ConflictKind, Severity> = { overrun: "high", sameTarget: "high", sameCategory: "medium", concurrent: "low" };
const RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
const MAX_RUNS = 20_000;
const MAX_WINDOWS = 12;
const DAY = 86_400_000;

export function compile(source: ScheduleSource): Rule {
  if (source.kind === "cron") return parseCron(source.expression);
  if (source.kind === "isc") return fromIscSchedule(source.schedule);
  return fromWorkflow(source.attributes);
}

export function sourceText(source: ScheduleSource): string {
  if (source.kind === "cron") return source.expression;
  if (source.kind === "workflow") return source.attributes.cronString ?? JSON.stringify(source.attributes);
  // Planification structurée ISC, en une ligne : « MONTHLY · months 1,4,7,10 · days 7 · hours 2 ».
  const sc = source.schedule;
  const sel = (label: string, v: { type?: string; values?: unknown[]; interval?: number | null } | null | undefined) =>
    v?.values?.length ? `${label} ${v.values.join(v.type === "RANGE" ? "–" : ",")}${v.interval && v.interval > 1 ? ` /${v.interval}` : ""}` : "";
  return [sc.type ?? "?", sel("months", sc.months), sel("days", sc.days), sel("hours", sc.hours), sc.expiration ? `until ${sc.expiration}` : ""].filter(Boolean).join(" · ");
}

/** Départs (instants) entre `from` et `to`, jours lus dans le fuseau de la planification. */
export function starts(rule: Rule, tz: string, from: number, to: number, cap = MAX_RUNS): number[] {
  const out: number[] = [];
  const a = instantToWall(from - DAY, tz);
  const b = instantToWall(to + DAY, tz);
  let [y, m, d] = [a.y, a.m, a.d];
  const last = isoDate(b.y, b.m, b.d);
  while (isoDate(y, m, d) <= last && out.length < cap) {
    if (matchesDay(rule, y, m, d)) {
      for (const h of rule.hours)
        for (const mi of rule.minutes) {
          const t = wallToInstant(y, m, d, h, mi, tz);
          // Une heure murale peut ne pas exister (passage à l'heure d'été) : elle a glissé, on la garde une fois.
          if (t >= from && t < to && (rule.until === undefined || t <= rule.until) && out[out.length - 1] !== t) out.push(t);
        }
    }
    [y, m, d] = addDays(y, m, d, 1);
  }
  return out.sort((x, y2) => x - y2);
}

/** Prochain départ après `now` (sur un an), ou null. */
export function nextStart(rule: Rule, tz: string, now: number): number | null {
  for (let i = 0; i < 13; i++) {
    const s = starts(rule, tz, now + i * 30 * DAY, now + (i + 1) * 30 * DAY, 1);
    if (s.length) return s[0];
  }
  return null;
}

/** Lundi de la semaine d'une date « AAAA-MM-JJ ». */
export function mondayOf(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const [yy, mm, dd] = addDays(y, m, d, -((dow + 6) % 7));
  return isoDate(yy, mm, dd);
}

export function planWeek(items: ScheduleItem[], displayTz: string, weekStartRaw: string, now: number): WeekPlan {
  const weekStart = mondayOf(weekStartRaw);
  const [y0, m0, d0] = weekStart.split("-").map(Number);
  const days = Array.from({ length: 7 }, (_, i) => isoDate(...addDays(y0, m0, d0, i)));
  const from = wallToInstant(y0, m0, d0, 0, 0, displayTz);
  const to = wallToInstant(...addDays(y0, m0, d0, 7), 0, 0, displayTz);
  const dayIndex = (iso: string) => days.indexOf(iso);
  const place = (t: number) => {
    const w = instantToWall(t, displayTz);
    return { day: dayIndex(isoDate(w.y, w.m, w.d)), minute: w.h * 60 + w.mi };
  };
  const nowWall = place(now);

  const load = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const instants = new Map<string, number[]>();
  const planned: PlannedItem[] = items.map((item) => {
    const { source, ...rest } = item;
    const base = { ...rest, schedule: { kind: source.kind, text: sourceText(source) }, runs: [] as Run[], runsCount: 0, frequent: false, next: null, conflict: null };
    let rule: Rule;
    try {
      rule = compile(source);
    } catch (e) {
      return { ...base, summary: null, error: e instanceof RuleError ? e.message : String(e) };
    }
    const list = starts(rule, item.timeZone, from, to);
    const dur = Math.max(1, Math.round(item.durationMin));
    const runs: Run[] = [];
    for (const t of list) {
      const p = place(t);
      if (p.day < 0) continue;
      let start = p.minute;
      let left = dur;
      let day = p.day;
      let cont = false;
      // Une exécution qui passe minuit continue sur le jour suivant.
      while (left > 0 && day < 7) {
        const end = Math.min(1440, start + left);
        runs.push(cont ? { day, start, end, cont } : { day, start, end });
        if (item.status === "active") for (let h = Math.floor(start / 60); h * 60 < end; h++) load[day][h] += Math.min(end, (h + 1) * 60) - Math.max(start, h * 60);
        left -= end - start;
        start = 0;
        day++;
        cont = true;
      }
    }
    const perDay = new Map<number, number>();
    for (const t of list) perDay.set(place(t).day, (perDay.get(place(t).day) ?? 0) + 1);
    if (item.status === "active") instants.set(item.id, list);
    const nx = item.status === "active" ? nextStart(rule, item.timeZone, now) : null;
    const nw = nx === null ? null : instantToWall(nx, displayTz);
    return {
      ...base,
      summary: summarize(rule),
      runs,
      runsCount: list.length,
      truncated: list.length >= MAX_RUNS || undefined,
      frequent: Math.max(0, ...perDay.values()) >= 24,
      next: nw ? { date: isoDate(nw.y, nw.m, nw.d), minute: nw.h * 60 + nw.mi } : null,
    };
  });

  const conflicts = findConflicts(planned, instants, place);
  for (const c of conflicts)
    for (const id of c.items) {
      const p = planned.find((x) => x.id === id)!;
      if (!p.conflict || RANK[c.severity] < RANK[p.conflict]) p.conflict = c.severity;
    }
  return { displayTimeZone: displayTz, weekStart, days, now: nowWall.day >= 0 ? nowWall : null, items: planned, conflicts, load };
}

function findConflicts(items: PlannedItem[], instants: Map<string, number[]>, place: (t: number) => { day: number; minute: number }): Conflict[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const found = new Map<string, Conflict>();
  const add = (kind: ConflictKind, ids: string[], s: number, e: number) => {
    const key = `${kind}|${ids.join("|")}`;
    let c = found.get(key);
    if (!c) found.set(key, (c = { kind, severity: SEVERITY[kind], items: ids, count: 0, windows: [] }));
    c.count++;
    if (c.windows.length < MAX_WINDOWS) {
      const a = place(s);
      const b = place(e);
      if (a.day >= 0) c.windows.push({ day: a.day, start: a.minute, end: b.day === a.day ? b.minute : 1440 });
    }
  };

  type Span = { id: string; s: number; e: number };
  const spans: Span[] = [];
  for (const [id, list] of instants) {
    const dur = Math.max(1, Math.round(byId.get(id)!.durationMin)) * 60000;
    list.forEach((s, i) => {
      spans.push({ id, s, e: s + dur });
      if (i + 1 < list.length && list[i + 1] < s + dur) add("overrun", [id], list[i + 1], s + dur);
    });
  }
  spans.sort((a, b) => a.s - b.s);
  const active: Span[] = [];
  for (const sp of spans) {
    for (let i = active.length - 1; i >= 0; i--) if (active[i].e <= sp.s) active.splice(i, 1);
    const a = byId.get(sp.id)!;
    for (const o of active) {
      if (o.id === sp.id) continue;
      const b = byId.get(o.id)!;
      const ids = [a.id, b.id].sort();
      const [s, e] = [sp.s, Math.min(sp.e, o.e)];
      if (a.targetKey && a.targetKey === b.targetKey) add("sameTarget", ids, s, e);
      else if (a.frequent || b.frequent) continue;
      else if (a.category === b.category) add("sameCategory", ids, s, e);
      else add("concurrent", ids, s, e);
    }
    active.push(sp);
  }
  return [...found.values()].sort((x, y) => RANK[x.severity] - RANK[y.severity] || y.count - x.count);
}
