import type { PlannedItem } from "@/lib/schedules";

/**
 * Placement des exécutions d'une semaine sur l'agenda (les départs viennent du serveur, déjà dans
 * le fuseau d'affichage) :
 *   - une planification fréquente (au moins un départ par heure) devient une bande fine dans la
 *     gouttière gauche du jour plutôt que des dizaines de blocs ;
 *   - les autres exécutions qui se chevauchent (à l'écran : 30 min au moins) se partagent la largeur
 *     en couloirs ; au-delà de MAX_LANES, les dernières sont regroupées sous une pastille « +N ».
 */

export const MIN_VISUAL_MIN = 30;
export const MAX_LANES = 4;

export type Entry = {
  key: string;
  item: PlannedItem;
  day: number;
  start: number;
  end: number;
  cont?: boolean;
  /** Bande : pas entre deux départs, nombre de départs, et sa colonne dans la gouttière du jour. */
  band?: { every: number; runs: number; slot: number; slots: number };
  lane: number;
  lanes: number;
};

export type Overflow = { key: string; day: number; start: number; end: number; lane: number; lanes: number; hidden: Entry[] };

export type DayLayout = { entries: Entry[]; overflows: Overflow[]; gutter: number };

const visualEnd = (e: { start: number; end: number }) => Math.max(e.end, e.start + MIN_VISUAL_MIN);

export function layoutWeek(items: PlannedItem[]): DayLayout[] {
  const days: DayLayout[] = Array.from({ length: 7 }, () => ({ entries: [], overflows: [], gutter: 0 }));
  const blocks: Omit<Entry, "lane" | "lanes">[][] = Array.from({ length: 7 }, () => []);
  const bands: Omit<Entry, "lane" | "lanes" | "band">[][] = Array.from({ length: 7 }, () => []);
  const bandInfo = new Map<string, { every: number; runs: number }>();

  for (const item of items) {
    if (!item.frequent) {
      for (const r of item.runs) blocks[r.day].push({ key: `${item.id}-${r.day}-${r.start}`, item, day: r.day, start: r.start, end: r.end, cont: r.cont });
      continue;
    }
    // Bandes : départs rapprochés (≤ 1 h d'écart) fusionnés, jour par jour.
    for (let day = 0; day < 7; day++) {
      const runs = item.runs.filter((r) => r.day === day && !r.cont).sort((a, b) => a.start - b.start);
      if (!runs.length) continue;
      const every = runs.length > 1 ? Math.min(...runs.slice(1).map((r, i) => r.start - runs[i].start)) : 60;
      let from = runs[0].start;
      let end = runs[0].end;
      let count = 1;
      const flush = () => {
        const key = `${item.id}-${day}-${from}`;
        bands[day].push({ key, item, day, start: from, end });
        bandInfo.set(key, { every, runs: count });
      };
      for (const r of runs.slice(1)) {
        if (r.start - end > 60) {
          flush();
          from = r.start;
          count = 0;
        }
        end = Math.max(end, r.end);
        count++;
      }
      flush();
    }
  }

  for (let day = 0; day < 7; day++) {
    const ids = [...new Set(bands[day].map((b) => b.item.id))];
    const out = days[day];
    out.gutter = ids.length;
    for (const b of bands[day]) out.entries.push({ ...b, band: { ...bandInfo.get(b.key)!, slot: ids.indexOf(b.item.id), slots: ids.length }, lane: 0, lanes: 1 });

    const list = blocks[day].sort((a, b) => a.start - b.start || b.end - a.end);
    let group: Entry[] = [];
    let groupEnd = -1;
    const close = () => {
      if (!group.length) return;
      const lanes = Math.max(...group.map((e) => e.lane + 1));
      if (lanes <= MAX_LANES) {
        for (const e of group) out.entries.push({ ...e, lanes });
      } else {
        const keep = group.filter((e) => e.lane < MAX_LANES - 1);
        const hidden = group.filter((e) => e.lane >= MAX_LANES - 1);
        for (const e of keep) out.entries.push({ ...e, lanes: MAX_LANES });
        out.overflows.push({ key: `of-${day}-${hidden[0].start}`, day, start: Math.min(...hidden.map((e) => e.start)), end: Math.max(...hidden.map(visualEnd)), lane: MAX_LANES - 1, lanes: MAX_LANES, hidden });
      }
      group = [];
    };
    for (const r of list) {
      if (r.start >= groupEnd) {
        close();
        groupEnd = -1;
      }
      const used = new Set(group.filter((g) => visualEnd(g) > r.start).map((g) => g.lane));
      let lane = 0;
      while (used.has(lane)) lane++;
      group.push({ ...r, lane, lanes: 1 });
      groupEnd = Math.max(groupEnd, visualEnd(r));
    }
    close();
  }
  return days;
}

/** Minutes d'exécution par jour et par heure, planifications actives affichées. */
export function loadOf(items: PlannedItem[]): number[][] {
  const load = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const item of items) {
    if (item.status !== "active") continue;
    for (const r of item.runs) for (let h = Math.floor(r.start / 60); h * 60 < r.end && h < 24; h++) load[r.day][h] += Math.min(r.end, (h + 1) * 60) - Math.max(r.start, h * 60);
  }
  return load;
}
