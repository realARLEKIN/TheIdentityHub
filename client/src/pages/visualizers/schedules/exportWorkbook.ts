import type { TFunction } from "i18next";
import type { Conflict, PlannedItem, ScheduleLoadSummary, WeekPlan } from "@/lib/schedules";
import type { Cell, CellStyle, Sheet } from "@/lib/xlsx";
import { MIN_VISUAL_MIN } from "./layout";
import { XLSX_PALETTE, dateLabel, hhmm } from "./palette";

/**
 * Export Excel de la semaine affichée, pour un client : une feuille « Agenda » mise en page comme
 * l'écran (une colonne par jour, partagée en couloirs quand des exécutions se chevauchent, un bloc
 * coloré par exécution sur des tranches de 15 min), plus la liste des planifications et les
 * chevauchements. Seules les planifications visibles avec les filtres en cours sont exportées.
 */

export type ExportInput = {
  plan: WeekPlan;
  summary: ScheduleLoadSummary;
  /** Planifications visibles (filtres appliqués). */
  items: PlannedItem[];
  /** Chevauchements entre planifications visibles. */
  conflicts: Conflict[];
  categories: { key: string; palette: number }[];
  filters: { hidden: string[]; showInactive: boolean; showFrequent: boolean; query: string };
  t: TFunction;
  lang: string;
  describe: (item: PlannedItem) => string;
};

const SLOT = 15;
const SLOTS = (24 * 60) / SLOT;
const GRID_LINE = "E2E8F0";
const MUTED = "64748B";
/** Largeur d'un couloir (caractères) et nombre de caractères qu'y tient une ligne en corps 9. */
const LANE_WIDTH = 17;
const LINE_CHARS = 19;

/** Texte d'un bloc : nom (repère, état), puis horaires. */
function blockText(item: PlannedItem, start: number, end: number, cont: boolean | undefined, t: TFunction): string {
  const warn = item.conflict === "high" || item.conflict === "medium" ? "⚠ " : "";
  const status = item.status !== "active" ? ` (${t(`visualizer.schedules.status.${item.status}`)})` : "";
  return `${warn}${item.name}${status}\n${cont ? "↳ " : ""}${hhmm(start)}–${hhmm(end)}`;
}

/** Tranches qu'il faut au bloc pour que son texte ne soit pas coupé (une ligne par tranche). */
const slotsForText = (text: string) => text.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / LINE_CHARS)), 0);

type Placed = { item: PlannedItem; s0: number; s1: number; start: number; end: number; cont?: boolean; lane: number };

/** Exécutions d'un jour en tranches de 15 min, réparties en couloirs sans limite (Excel a la place). */
function placeDay(items: PlannedItem[], day: number, t: TFunction): { placed: Placed[]; lanes: number } {
  const runs = items
    .filter((i) => !i.frequent)
    .flatMap((item) => item.runs.filter((r) => r.day === day).map((r) => ({ item, start: r.start, end: r.end, cont: r.cont })))
    .map((r) => {
      const s0 = Math.min(SLOTS - 1, Math.floor(r.start / SLOT));
      const minSlots = Math.max(MIN_VISUAL_MIN / SLOT, slotsForText(blockText(r.item, r.start, r.end, r.cont, t)));
      const s1 = Math.min(SLOTS, Math.max(s0 + minSlots, Math.ceil(r.end / SLOT)));
      return { ...r, s0, s1 };
    })
    .sort((a, b) => a.s0 - b.s0 || b.s1 - a.s1 || a.item.name.localeCompare(b.item.name));
  const laneEnd: number[] = [];
  const placed = runs.map((r) => {
    let lane = laneEnd.findIndex((e) => e <= r.s0);
    if (lane < 0) lane = laneEnd.length;
    laneEnd[lane] = r.s1;
    return { ...r, lane };
  });
  return { placed, lanes: Math.max(1, laneEnd.length) };
}

/** Bande d'une planification fréquente sur un jour : pas, premier et dernier départ. */
function band(item: PlannedItem, day: number) {
  const starts = item.runs.filter((r) => r.day === day && !r.cont).map((r) => r.start).sort((a, b) => a - b);
  if (!starts.length) return null;
  const every = starts.length > 1 ? Math.min(...starts.slice(1).map((s, i) => s - starts[i])) : null;
  return { every, from: starts[0], to: starts[starts.length - 1], count: starts.length };
}

function filtersLine(input: ExportInput): string {
  const { t, filters } = input;
  const e = (k: string, o?: Record<string, unknown>) => t(`visualizer.schedules.export.${k}`, o ?? {});
  const parts: string[] = [];
  if (filters.hidden.length) parts.push(e("hiddenCategories", { list: filters.hidden.map((k) => t(`visualizer.schedules.category.${k}`, { defaultValue: k })).join(", ") }));
  if (!filters.showInactive) parts.push(e("inactiveHidden"));
  if (!filters.showFrequent) parts.push(e("frequentHidden"));
  if (filters.query.trim()) parts.push(e("search", { q: filters.query.trim() }));
  return parts.length ? e("filters", { list: parts.join(" · ") }) : e("noFilter");
}

function agendaSheet(input: ExportInput): Sheet {
  const { plan, summary, items, t, lang } = input;
  const e = (k: string, o?: Record<string, unknown>) => t(`visualizer.schedules.export.${k}`, o ?? {});
  const paletteOf = (cat: string) => XLSX_PALETTE[(input.categories.find((c) => c.key === cat)?.palette ?? 0) % XLSX_PALETTE.length];
  const catLabel = (k: string) => t(`visualizer.schedules.category.${k}`, { defaultValue: k });

  const days = plan.days.map((_, d) => placeDay(items, d, t));
  const firstCol: number[] = [];
  let col = 1;
  for (const d of days) {
    firstCol.push(col);
    col += d.lanes;
  }
  const width = col;
  const rows: Cell[][] = [];
  const merges: Sheet["merges"] = [];
  const heights: Record<number, number> = {};
  const set = (r: number, c: number, v: Cell) => {
    (rows[r] ??= [])[c] = v;
  };
  /** Zone fusionnée : la valeur en haut à gauche, le style sur toutes les cellules (bordures, fond). */
  const block = (r1: number, c1: number, r2: number, c2: number, v: string, s: CellStyle) => {
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) set(r, c, { v: r === r1 && c === c1 ? v : null, s });
    if (r1 !== r2 || c1 !== c2) merges.push({ r1, c1, r2, c2 });
  };

  // En-tête du document.
  const env = summary.environnement;
  const tzKey = summary.platform === "saviynt" ? "utc" : summary.timeZoneSource;
  set(0, 0, { v: e("title", { env: `${env.clientNom} · ${env.classification} (${env.nomTenant})`, solution: env.solutionNom }), s: { bold: true, size: 14 } });
  heights[0] = 22;
  set(1, 0, { v: e("week", { from: dateLabel(plan.days[0], lang, { weekday: "long", day: "numeric", month: "long" }), to: dateLabel(plan.days[6], lang, { weekday: "long", day: "numeric", month: "long", year: "numeric" }), tz: t(`visualizer.schedules.tz.${tzKey}`, { tz: plan.displayTimeZone }) }), s: { bold: true } });
  set(2, 0, { v: filtersLine(input), s: { color: MUTED } });
  set(3, 0, { v: e("readAt", { time: new Date(summary.fetchedAt).toLocaleString(lang), count: items.length }), s: { color: MUTED } });
  // Légende : une case par catégorie exportée, puis les repères.
  const shownCats = input.categories.filter((c) => items.some((i) => i.category === c.key));
  set(4, 0, { v: e("legend"), s: { bold: true, v: "center" } });
  shownCats.forEach((c, i) => {
    const p = XLSX_PALETTE[c.palette % XLSX_PALETTE.length];
    set(4, 1 + i, { v: catLabel(c.key), s: { fill: p.fill, color: p.text, border: { color: p.line, left: p.line }, size: 9, wrap: true, v: "center" } });
  });
  set(5, 0, { v: e("legendNote"), s: { color: MUTED, italic: true, size: 9 } });
  heights[4] = 30;

  // Jours.
  const HEAD = 7;
  const dayStyle = (d: number): CellStyle => ({ bold: true, fill: d >= 5 ? "E2E8F0" : "F1F5F9", h: "center", v: "center", border: { color: "CBD5E1" } });
  set(HEAD, 0, { v: e("time"), s: { bold: true, fill: "F1F5F9", h: "center", v: "center", border: { color: "CBD5E1" } } });
  plan.days.forEach((d, i) => block(HEAD, firstCol[i], HEAD, firstCol[i] + days[i].lanes - 1, dateLabel(d, lang, { weekday: "long", day: "numeric", month: "short" }), dayStyle(i)));
  heights[HEAD] = 20;

  // Planifications fréquentes : une ligne chacune, un résumé par jour plutôt que des centaines de blocs.
  let r = HEAD + 1;
  const frequent = items.filter((i) => i.frequent && i.runs.length);
  for (const item of frequent) {
    const p = paletteOf(item.category);
    const inactive = item.status !== "active";
    set(r, 0, { v: item.name, s: { bold: true, size: 9, color: p.text, fill: p.fill, border: { color: GRID_LINE, left: p.line }, wrap: true, v: "center" } });
    plan.days.forEach((_, d) => {
      const b = band(item, d);
      const s: CellStyle = b ? { fill: p.fill, color: p.text, italic: true, size: 9, h: "center", v: "center", wrap: true, border: { color: GRID_LINE } } : { border: { color: GRID_LINE } };
      const text = b ? `${b.every ? t("visualizer.schedules.every", { count: b.every }) : t("visualizer.schedules.runs", { count: b.count })} · ${hhmm(b.from)}–${hhmm(b.to)}${inactive ? ` (${t(`visualizer.schedules.status.${item.status}`)})` : ""}` : "";
      block(r, firstCol[d], r, firstCol[d] + days[d].lanes - 1, text, s);
    });
    heights[r] = 26;
    r++;
  }

  // Grille de la journée, tranches de 15 min.
  const top = r;
  for (let s = 0; s < SLOTS; s++) {
    const hour = s % 4 === 0;
    set(top + s, 0, { v: hour ? hhmm(s * SLOT) : null, s: { color: MUTED, size: 9, h: "right", v: "top", border: { color: hour ? "CBD5E1" : "F1F5F9" } } });
    for (let c = 1; c < width; c++) set(top + s, c, { v: null, s: { border: { color: hour ? "E2E8F0" : "F8FAFC" } } });
    heights[top + s] = 13;
  }
  days.forEach((dl, d) => {
    for (const p of dl.placed) {
      const pal = paletteOf(p.item.category);
      const inactive = p.item.status !== "active";
      const text = blockText(p.item, p.start, p.end, p.cont, t);
      const style: CellStyle = {
        fill: inactive ? "F8FAFC" : pal.fill,
        color: p.item.conflict === "high" ? "B91C1C" : inactive ? MUTED : pal.text,
        italic: inactive,
        bold: !inactive,
        size: 9,
        wrap: true,
        v: "top",
        border: { color: pal.line, left: pal.line },
      };
      block(top + p.s0, firstCol[d] + p.lane, top + p.s1 - 1, firstCol[d] + p.lane, text, style);
    }
  });

  const cols = [14, ...days.flatMap((d) => Array<number>(d.lanes).fill(LANE_WIDTH))];
  for (const row of rows) for (let c = 0; c < width; c++) if (row && row[c] === undefined) row[c] = null;
  return {
    name: e("sheets.agenda"),
    rows: Array.from({ length: rows.length }, (_, i) => rows[i] ?? []),
    table: false,
    cols,
    heights,
    merges,
    freeze: { rows: HEAD + 1, cols: 1 },
    gridLines: false,
    print: { landscape: true, fitWidth: true, title: `${env.clientNom} · ${env.classification} — ${plan.days[0]} → ${plan.days[6]}` },
  };
}

const nextLabel = (n: PlannedItem["next"], lang: string) => (n ? `${dateLabel(n.date, lang, { weekday: "short", day: "numeric", month: "short", year: "numeric" })} ${hhmm(n.minute)}` : "");

function listSheet(input: ExportInput): Sheet {
  const { items, t, lang, describe } = input;
  const c = (k: string) => t(`visualizer.schedules.export.col.${k}`);
  const sorted = [...items].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  return {
    name: t("visualizer.schedules.export.sheets.list"),
    rows: [
      [c("name"), c("category"), c("target"), c("status"), c("when"), c("schedule"), c("timeZone"), c("duration"), c("durationSource"), c("runs"), c("busy"), c("next"), c("overlap")],
      ...sorted.map((i) => [
        i.name,
        t(`visualizer.schedules.category.${i.category}`, { defaultValue: i.category }),
        i.target,
        t(`visualizer.schedules.status.${i.status}`) + (i.note ? ` · ${i.note}` : ""),
        describe(i),
        i.schedule.text,
        i.timeZone,
        i.durationMin,
        t(`visualizer.schedules.durationSource.${i.durationSource}`),
        i.runsCount,
        i.runsCount * i.durationMin,
        nextLabel(i.next, lang),
        i.conflict ? t(`visualizer.schedules.severity.${i.conflict}`) : "",
      ]),
    ],
  };
}

/** Moments du chevauchement, les 12 premiers (un dépassement toutes les 5 min en compte des milliers). */
function windowsText(x: Conflict, plan: WeekPlan, lang: string, t: TFunction): string {
  const MAX = 12;
  const shown = x.windows.slice(0, MAX).map((w) => `${dateLabel(plan.days[w.day], lang, { weekday: "short" })} ${hhmm(w.start)}–${hhmm(w.end)}`);
  return shown.join("; ") + (x.windows.length > MAX ? ` ${t("visualizer.schedules.export.more", { count: x.windows.length - MAX })}` : "");
}

function overlapsSheet(input: ExportInput): Sheet {
  const { conflicts, items, plan, t, lang } = input;
  const c = (k: string) => t(`visualizer.schedules.export.col.${k}`);
  const byId = new Map(items.map((i) => [i.id, i]));
  const order = { high: 0, medium: 1, low: 2 };
  const sorted = [...conflicts].sort((a, b) => order[a.severity] - order[b.severity] || b.count - a.count);
  return {
    name: t("visualizer.schedules.export.sheets.overlaps"),
    rows: [
      [c("severity"), c("kind"), c("schedules"), c("times"), c("windows"), c("explain")],
      ...sorted.map((x) => [
        t(`visualizer.schedules.severity.${x.severity}`),
        t(`visualizer.schedules.overlaps.kind.${x.kind}`),
        x.items.map((id) => byId.get(id)?.name ?? id).join(" ↔ "),
        x.count,
        windowsText(x, plan, lang, t),
        t(`visualizer.schedules.overlaps.explain.${x.kind}`),
      ]),
    ],
  };
}

export function scheduleWorkbook(input: ExportInput): Sheet[] {
  return [agendaSheet(input), listSheet(input), overlapsSheet(input)];
}

/** « schedules_Acme_Prod_2026-12-07.xlsx » : sans caractère interdit dans un nom de fichier. */
export function scheduleFileName(summary: ScheduleLoadSummary, weekStart: string): string {
  const clean = (s: string) => s.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "");
  return `schedules_${clean(summary.environnement.clientNom)}_${clean(summary.environnement.classification)}_${weekStart}.xlsx`;
}

