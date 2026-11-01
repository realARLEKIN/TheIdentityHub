import type { IscIdentityModel, IscModelEdge, IscModelNode } from "@/lib/visualizers";
import { splitPort, type Filters } from "./lineage";

/**
 * Placement du canevas de lignage, façon n8n : cinq couloirs fixes (sources → correspondances des
 * profils → attributs d'identité → logique de provisioning → comptes cibles).
 *
 * Calculé ici plutôt que par elkjs : les couloirs sont fixes et la hauteur des lignes connue, donc
 * les positions se déduisent sans mesurer le DOM ni charger le moteur de graphe. Les colonnes
 * « logique » sont placées à la hauteur moyenne de ce qu'elles relient, ce qui garde les liens
 * courts et limite les croisements.
 */

export const LANES = ["sources", "identityLogic", "identity", "provisioningLogic", "targets"] as const;
export const ATTR_W = 250;
export const LOGIC_W = 230;
export const GAP = 110;
export const HEADER_H = 46;
export const ROW_H = 22;
export const PAD = 6;
export const LOGIC_H = 58;
export const laneX = (lane: (typeof LANES)[number]) => {
  const i = LANES.indexOf(lane);
  return i * (ATTR_W + GAP) + (lane === "identityLogic" || lane === "provisioningLogic" ? (ATTR_W - LOGIC_W) / 2 : 0);
};

export type VisibleModel = { nodes: IscModelNode[]; edges: IscModelEdge[] };

/** Ce que les filtres laissent voir : lignes de source réellement utilisées, logique reliée. */
export function visibleModel(model: IscIdentityModel, f: Filters, edgeVisible: (e: IscModelEdge) => boolean): VisibleModel {
  const edges = model.edges.filter(edgeVisible);
  const used = new Set(edges.flatMap((e) => [e.from, e.to]));
  const usedNodes = new Set([...used].map((p) => splitPort(p).nodeId));
  const nodes: IscModelNode[] = [];
  for (const n of model.nodes) {
    if (n.kind === "source") {
      const rows = (n.rows ?? []).filter((r) => used.has(`${n.id}|${r.name}`));
      if (rows.length) nodes.push({ ...n, rows });
    } else if (n.kind === "transform" || n.kind === "rule") {
      if (usedNodes.has(n.id)) nodes.push(n);
    } else if (n.kind === "target") {
      // Lignes écrites par au moins une couche visible (ou sync désactivée, gardée pour mémoire).
      const rows = (n.rows ?? []).filter((r) => used.has(`${n.id}|${r.name}`) || (r.mechanisms ?? []).some((m) => f.layers.has(m)));
      if (rows.length) nodes.push({ ...n, rows });
    } else nodes.push(n);
  }
  return { nodes, edges };
}

type Placed = { node: IscModelNode; x: number; y: number; h: number };

export function layout(v: VisibleModel): Map<string, Placed> {
  const placed = new Map<string, Placed>();
  const heightOf = (n: IscModelNode) => (n.rows ? HEADER_H + PAD * 2 + n.rows.length * ROW_H : LOGIC_H);
  for (const lane of ["sources", "identity", "targets"] as const) {
    let y = 0;
    for (const n of v.nodes.filter((x) => x.lane === lane)) {
      const h = heightOf(n);
      placed.set(n.id, { node: n, x: laneX(lane), y, h });
      y += h + 28;
    }
  }
  const portY = (p: string): number | null => {
    const { nodeId, attr } = splitPort(p);
    const at = placed.get(nodeId);
    if (!at) return null;
    if (attr === undefined) return at.y + LOGIC_H / 2;
    const i = at.node.rows?.findIndex((r) => r.name === attr) ?? -1;
    return i < 0 ? null : at.y + HEADER_H + PAD + i * ROW_H + ROW_H / 2;
  };
  for (const lane of ["identityLogic", "provisioningLogic"] as const) {
    // Deux passes : une logique reliée à une autre logique (règle → transform) se place après elle.
    const items = v.nodes.filter((x) => x.lane === lane);
    const wanted = (n: IscModelNode) => {
      const ys = v.edges
        .filter((e) => e.from === n.id || e.to === n.id)
        .map((e) => portY(e.from === n.id ? e.to : e.from))
        .filter((y): y is number => y !== null);
      return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length - LOGIC_H / 2 : 0;
    };
    const order = items.map((n) => ({ n, want: wanted(n) })).sort((a, b) => a.want - b.want);
    let y = 0;
    for (const it of order) {
      const top = Math.max(it.want, y);
      placed.set(it.n.id, { node: it.n, x: laneX(lane), y: top, h: LOGIC_H });
      y = top + LOGIC_H + 12;
    }
  }
  return placed;
}

