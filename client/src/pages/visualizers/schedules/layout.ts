import { CronError, occurrences, parseCron, type Cron } from "@/lib/cron";
import type { ScheduleItem } from "./fixtures";

/**
 * Placement d'une semaine sur l'agenda : chaque planification donne ses départs, placés jour par
 * jour en couloirs quand ils se chevauchent. Une planification très fréquente (plus d'un départ par
 * heure en moyenne) devient une bande continue « toutes les N min » plutôt que des dizaines de blocs.
 */

export const MIN_VISUAL_MIN = 20;
const DAY_MS = 86_400_000;

export type Entry = {
  key: string;
  item: ScheduleItem;
  day: number;
  /** Minutes depuis minuit (début, fin réelle). */
  start: number;
  end: number;
  /** Bande (planification d'au moins une exécution par heure) : pas, départs, et sa place dans la gouttière du jour. */
  band?: { every: number; runs: number; slot: number; slots: number };
  lane: number;
  lanes: number;
};

export type WeekPlan = {
  entries: Entry[];
  /** Nombre de départs dans la semaine, par planification. */
  runs: Map<string, number>;
  next: Map<string, Date>;
  /** Planifications non interprétées (forme cron non gérée). */
  errors: Map<string, string>;
  /** Minutes d'exécution par jour et par heure (7 × 24), toutes planifications confondues. */
  load: number[][];
};

export function startOfWeek(d: Date) {
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
  return s;
}

export function parseItem(item: ScheduleItem): Cron | string {
  try {
    return parseCron(item.cron, item.flavor);
  } catch (e) {
    return e instanceof CronError ? e.message : String(e);
  }
}

export function planWeek(items: ScheduleItem[], weekStart: Date, now: Date): WeekPlan {
  const weekEnd = new Date(weekStart.getTime() + 7 * DAY_MS + 3_600_000); // marge d'un changement d'heure
  const raw: Omit<Entry, "lane" | "lanes">[] = [];
  const runs = new Map<string, number>();
  const next = new Map<string, Date>();
  const errors = new Map<string, string>();
  const load = Array.from({ length: 7 }, () => Array<number>(24).fill(0));

  for (const item of items) {
    const cron = parseItem(item);
    if (typeof cron === "string") {
      errors.set(item.id, cron);
      continue;
    }
    const nx = occurrences(cron, now, new Date(now.getTime() + 400 * DAY_MS), 1)[0];
    if (nx) next.set(item.id, nx);
    const starts = occurrences(cron, weekStart, weekEnd).filter((d) => dayIndex(weekStart, d) < 7);
    runs.set(item.id, starts.length);
    const byDay = new Map<number, number[]>();
    for (const d of starts) {
      const k = dayIndex(weekStart, d);
      byDay.set(k, [...(byDay.get(k) ?? []), d.getHours() * 60 + d.getMinutes()]);
    }
    const dur = Math.max(item.durationMin, 1);
    for (const [day, mins] of byDay) {
      for (const m of mins)
        for (let x = m; x < Math.min(1440, m + dur); x = (Math.floor(x / 60) + 1) * 60) load[day][Math.floor(x / 60)] += Math.min(m + dur, (Math.floor(x / 60) + 1) * 60) - x;
      if (mins.length >= 24) {
        // Bandes : départs rapprochés (≤ 1 h d'écart) fusionnés.
        const every = mins.length > 1 ? Math.min(...mins.slice(1).map((m, i) => m - mins[i])) : 60;
        let from = mins[0];
        let prev = mins[0];
        let count = 1;
        const flush = () => raw.push({ key: `${item.id}-${day}-${from}`, item, day, start: from, end: Math.min(1440, prev + dur), band: { every, runs: count, slot: 0, slots: 1 } });
        for (const m of mins.slice(1)) {
          if (m - prev > 60) {
            flush();
            from = m;
            count = 0;
          }
          prev = m;
          count++;
        }
        flush();
      } else {
        for (const m of mins) raw.push({ key: `${item.id}-${day}-${m}`, item, day, start: m, end: Math.min(1440, m + dur) });
      }
    }
  }
  return { entries: lanes(raw), runs, next, errors, load };
}

function dayIndex(weekStart: Date, d: Date) {
  return Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - weekStart.getTime()) / DAY_MS);
}

/** Couloirs par jour : groupes de blocs qui se chevauchent, chacun dans la première colonne libre. */
function lanes(raw: Omit<Entry, "lane" | "lanes">[]): Entry[] {
  const out: Entry[] = [];
  for (let day = 0; day < 7; day++) {
    // Les bandes vont dans une gouttière à gauche du jour, une colonne fine par planification.
    const bands = raw.filter((e) => e.day === day && e.band);
    const ids = [...new Set(bands.map((e) => e.item.id))];
    for (const b of bands) out.push({ ...b, band: { ...b.band!, slot: ids.indexOf(b.item.id), slots: ids.length }, lane: 0, lanes: 1 });
    const list = raw.filter((e) => e.day === day && !e.band).sort((a, b) => a.start - b.start || b.end - a.end);
    let group: Entry[] = [];
    let groupEnd = -1;
    const close = () => {
      const n = Math.max(1, ...group.map((e) => e.lane + 1));
      for (const e of group) e.lanes = n;
      group = [];
    };
    for (const r of list) {
      const vEnd = Math.max(r.end, r.start + MIN_VISUAL_MIN);
      if (r.start >= groupEnd) {
        close();
        groupEnd = -1;
      }
      const used = new Set(group.filter((g) => Math.max(g.end, g.start + MIN_VISUAL_MIN) > r.start).map((g) => g.lane));
      let lane = 0;
      while (used.has(lane)) lane++;
      const e: Entry = { ...r, lane, lanes: 1 };
      group.push(e);
      out.push(e);
      groupEnd = Math.max(groupEnd, vEnd);
    }
    close();
  }
  return out;
}
