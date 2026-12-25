import type { TFunction } from "i18next";
import { LANES, point, type FlowStep, type Lane, type LifecycleEvent, type SpecFlow } from "./types";

/**
 * Un flux de cycle de vie : une grille de couloirs (qui fait) et de rangs (dans quel ordre). Les
 * étapes occupent une case, les flèches se tracent seules. L'éditeur et le document partagent
 * cette mise en page : ce qu'on arrange à l'écran est ce qui part au client.
 */
export const BOX = { w: 164, h: 74 };
export const LANE = { pitch: 194, w: 190 };
export const ROW = 112;
export const TOP = 44;
const MARGIN = 13;
export const FLOW_WIDTH = LANES.length * LANE.pitch - 4;

export const laneIndex = (lane: Lane) => LANES.indexOf(lane);
export const boxAt = (lane: Lane, row: number) => ({ x: laneIndex(lane) * LANE.pitch + MARGIN, y: TOP + row * ROW });
export const flowHeight = (flow: SpecFlow) => TOP + Math.max(0, ...flow.steps.map((s) => s.row)) * ROW + BOX.h + 20;

export const newStep = (id: string, lane: Lane, row: number, extra: Partial<FlowStep> = {}): FlowStep => ({ ...point("toConfirm"), id, lane, row, name: "", action: "", applications: [], when: "", condition: "", message: "", platform: "", ...extra });

/** Titre et détail d'une étape, comme les montrent la case et le document. */
export const stepTitle = (s: FlowStep, t: TFunction) => (s.lane === "application" ? s.applications.join(", ") || t("specifications.lifecycle.noApplication") : s.name || t("specifications.lifecycle.unnamed"));
export const stepDetail = (s: FlowStep, t: TFunction) => (s.condition ? t("specifications.lifecycle.onlyIf", { condition: s.condition }) : s.lane === "application" ? s.action : s.when);

type XY = { x: number; y: number };
/** Tracé d'une flèche : jamais à travers une case. Droit ou en équerre si la voie est libre, sinon par les gouttières. */
export function route(flow: SpecFlow, a: FlowStep, b: FlowStep): XY[] {
  const taken = new Set(flow.steps.map((s) => `${laneIndex(s.lane)}:${s.row}`));
  const between = (from: number, to: number) => Array.from({ length: Math.max(0, Math.abs(to - from) - 1) }, (_, i) => Math.min(from, to) + 1 + i);
  const free = (cells: [number, number][]) => cells.every(([l, r]) => !taken.has(`${l}:${r}`));
  const [la, lb] = [laneIndex(a.lane), laneIndex(b.lane)];
  const [pa, pb] = [boxAt(a.lane, a.row), boxAt(b.lane, b.row)];
  const mid = (p: XY) => ({ x: p.x + BOX.w / 2, y: p.y + BOX.h / 2 });
  const [ca, cb] = [mid(pa), mid(pb)];
  const right = lb > la;
  const side = (p: XY, onRight: boolean) => (onRight ? p.x + BOX.w : p.x);

  if (a.row === b.row && la !== lb && free(between(la, lb).map((l) => [l, a.row]))) return [{ x: side(pa, right), y: ca.y }, { x: side(pb, !right), y: cb.y }];
  if (la === lb && b.row > a.row && free(between(a.row, b.row).map((r) => [la, r]))) return [{ x: ca.x, y: pa.y + BOX.h }, { x: cb.x, y: pb.y }];
  if (la !== lb && b.row > a.row) {
    // Descendre puis tourner : la forme la plus lisible quand la colonne de départ est libre.
    if (free([...between(a.row, b.row).map((r): [number, number] => [la, r]), [la, b.row], ...between(la, lb).map((l): [number, number] => [l, b.row])])) {
      return [{ x: ca.x, y: pa.y + BOX.h }, { x: ca.x, y: cb.y }, { x: side(pb, !right), y: cb.y }];
    }
  }
  const gutter = la === lb || !right ? pb.x + BOX.w + (LANE.pitch - BOX.w) / 2 : pb.x - (LANE.pitch - BOX.w) / 2;
  const entry = side(pb, la === lb || !right);
  if (Math.abs(la - lb) === 1 && a.row !== b.row) return [{ x: side(pa, right), y: ca.y }, { x: gutter, y: ca.y }, { x: gutter, y: cb.y }, { x: entry, y: cb.y }];
  const under = pa.y + BOX.h + (ROW - BOX.h) / 2;
  return [{ x: ca.x, y: pa.y + BOX.h }, { x: ca.x, y: under }, { x: gutter, y: under }, { x: gutter, y: cb.y }, { x: entry, y: cb.y }];
}
export const pathOf = (points: XY[]) => points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join("");
export function flowPaths(flow: SpecFlow): string[] {
  const step = new Map(flow.steps.map((s) => [s.id, s]));
  return flow.links.flatMap(({ from, to }) => {
    const [a, b] = [step.get(from), step.get(to)];
    return a && b ? [pathOf(route(flow, a, b))] : [];
  });
}

/* ─── Modifications : chacune rend un nouveau flux, sans case partagée ni rang vide ─── */

function tidy(flow: SpecFlow): SpecFlow {
  const rows = [...new Set(flow.steps.map((s) => s.row))].sort((a, b) => a - b);
  return { ...flow, steps: flow.steps.map((s) => ({ ...s, row: rows.indexOf(s.row) })) };
}
export const stepAt = (flow: SpecFlow, lane: Lane, row: number) => flow.steps.find((s) => s.lane === lane && s.row === row);
/** Ouvre un rang vide à cet endroit. */
const openRow = (steps: FlowStep[], row: number) => steps.map((s) => (s.row >= row ? { ...s, row: s.row + 1 } : s));

export const patchStep = (flow: SpecFlow, id: string, patch: Partial<FlowStep>): SpecFlow => ({ ...flow, steps: flow.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) });

/** Ajoute une étape à la suite d'une autre et la relie ; un déclencheur se relie dans l'autre sens. */
export function addAfter(flow: SpecFlow, afterId: string | undefined, step: FlowStep): SpecFlow {
  const after = flow.steps.find((s) => s.id === afterId);
  if (!after) return tidy({ steps: [...flow.steps, { ...step, row: Math.max(-1, ...flow.steps.map((s) => s.row)) + 1 }], links: flow.links });
  const beside = step.lane !== after.lane && !stepAt(flow, step.lane, after.row);
  const steps = beside ? [...flow.steps, { ...step, row: after.row }] : [...openRow(flow.steps, after.row + 1), { ...step, row: after.row + 1 }];
  if (step.lane === "source") return tidy({ steps, links: [...flow.links, { from: step.id, to: after.id }] });
  // Dans le même couloir, la nouvelle étape s'intercale dans la suite.
  const next = (id: string) => step.lane === after.lane && flow.steps.some((s) => s.id === id && s.lane === after.lane && s.row > after.row);
  return tidy({ steps, links: [...flow.links.map((l) => (l.from === after.id && next(l.to) ? { ...l, from: step.id } : l)), { from: after.id, to: step.id }] });
}

/** Place une étape dans une case libre ; `insert` ouvre d'abord un rang à cet endroit. Une case prise ne change rien. */
export function moveStep(flow: SpecFlow, id: string, lane: Lane, row: number, insert = false): SpecFlow {
  const steps = insert ? openRow(flow.steps, row) : flow.steps;
  if (steps.some((s) => s.id !== id && s.lane === lane && s.row === row)) return flow;
  return tidy({ ...flow, steps: steps.map((s) => (s.id === id ? { ...s, lane, row } : s)) });
}
/** Change de couloir sur place, ou sur un nouveau rang juste dessous si la case est prise. */
export const setLane = (flow: SpecFlow, id: string, lane: Lane): SpecFlow => {
  const s = flow.steps.find((x) => x.id === id);
  if (!s || s.lane === lane) return flow;
  return stepAt(flow, lane, s.row) ? moveStep(flow, id, lane, s.row + 1, true) : moveStep(flow, id, lane, s.row);
};
/** Monte ou descend d'un rang, en échangeant avec l'étape qui s'y trouve. */
export function shiftStep(flow: SpecFlow, id: string, by: 1 | -1): SpecFlow {
  const s = flow.steps.find((x) => x.id === id);
  if (!s) return flow;
  const other = stepAt(flow, s.lane, s.row + by);
  if (other) return { ...flow, steps: flow.steps.map((x) => (x.id === id ? { ...x, row: other.row } : x.id === other.id ? { ...x, row: s.row } : x)) };
  return s.row + by < 0 ? moveStep(flow, id, s.lane, 0, true) : moveStep(flow, id, s.lane, s.row + by);
}

const uniqueLinks = (links: SpecFlow["links"]) => [...new Map(links.filter((l) => l.from !== l.to).map((l) => [`${l.from}>${l.to}`, l])).values()];
/** Retire une étape : ce qui la précédait se relie à ce qui la suivait. */
export function removeStep(flow: SpecFlow, id: string): SpecFlow {
  const before = flow.links.filter((l) => l.to === id && l.from !== id);
  const after = flow.links.filter((l) => l.from === id && l.to !== id);
  const bridges = before.flatMap((b) => after.map((a) => ({ from: b.from, to: a.to })));
  return tidy({ steps: flow.steps.filter((s) => s.id !== id), links: uniqueLinks([...flow.links.filter((l) => l.from !== id && l.to !== id), ...bridges]) });
}
export const link = (flow: SpecFlow, from: string, to: string): SpecFlow => ({ ...flow, links: uniqueLinks([...flow.links, { from, to }]) });
export const unlink = (flow: SpecFlow, from: string, to: string): SpecFlow => ({ ...flow, links: flow.links.filter((l) => l.from !== from || l.to !== to) });

/* ─── Flux par type d'identité ─── */

export const flowOf = (event: LifecycleEvent, typeId: string | undefined): SpecFlow => (typeId && event.typeFlows[typeId]) || event.flow;

export type FlowDifference = { kind: "added" | "changed" | "removed"; step: FlowStep };
const FIELDS = ["lane", "name", "action", "when", "condition", "message"] as const;
/**
 * Ce qui distingue le flux d'un type du flux commun : une copie garde les identifiants des étapes.
 * `null` : trop différent, ou seulement par ses flèches, pour se lire en quelques lignes.
 */
export function flowDifferences(shared: SpecFlow, own: SpecFlow): FlowDifference[] | null {
  const of = new Map(shared.steps.map((s) => [s.id, s]));
  const differs = (a: FlowStep, b: FlowStep) => FIELDS.some((f) => a[f] !== b[f]) || a.applications.join("\n") !== b.applications.join("\n");
  const out: FlowDifference[] = own.steps.flatMap((step): FlowDifference[] => {
    const base = of.get(step.id);
    return !base ? [{ kind: "added", step }] : differs(base, step) ? [{ kind: "changed", step }] : [];
  });
  for (const step of shared.steps) if (!own.steps.some((s) => s.id === step.id)) out.push({ kind: "removed", step });
  if (out.length > Math.max(1, shared.steps.length / 2)) return null;
  const links = (f: SpecFlow) => f.links.map((l) => `${l.from}>${l.to}`).sort().join();
  return !out.length && links(shared) !== links(own) ? null : out;
}
