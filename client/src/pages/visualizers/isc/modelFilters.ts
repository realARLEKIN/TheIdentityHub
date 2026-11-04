import type { IscIdentityModel, IscModelEdge, IscModelNode } from "@/lib/visualizers";
import { splitPort } from "./lineage";

/**
 * Filtres partagés par le Flux et la Matrice (bouton « Filtres ») : ils élaguent le MODÈLE avant
 * affichage, si bien que les deux vues, la recherche et le panneau d'explication voient la même
 * chose. Fonction pure ; les choix sont mémorisés par environnement (voir useWorkspace).
 */
export type ModelFilters = {
  /** Nœuds source / cible masqués (ids `src:…`, `tgt:…`). */
  hiddenNodes: string[];
  /** Seulement les attributs d'identité concernés par un contrôle. */
  onlyChecks: boolean;
  /** Masquer les attributs qu'aucun profil ne calcule. */
  hideUnmapped: boolean;
  /** Masquer les attributs provisionnés nulle part. */
  hideNeverProvisioned: boolean;
  /** Transforms et règles dessinés comme de simples liens (graphe plus court). */
  collapseLogic: boolean;
};

export const NO_FILTERS: ModelFilters = { hiddenNodes: [], onlyChecks: false, hideUnmapped: false, hideNeverProvisioned: false, collapseLogic: false };

export const activeFilterCount = (f: ModelFilters) =>
  f.hiddenNodes.length + [f.onlyChecks, f.hideUnmapped, f.hideNeverProvisioned, f.collapseLogic].filter(Boolean).length;

const isLogic = (n: IscModelNode | undefined) => n?.kind === "transform" || n?.kind === "rule";
const mergeEdge = (a: IscModelEdge, b: IscModelEdge): IscModelEdge => ({
  from: a.from,
  to: b.to,
  profileIds: a.profileIds || b.profileIds ? [...new Set([...(a.profileIds ?? []), ...(b.profileIds ?? [])])] : undefined,
  mechanisms: b.mechanisms ?? a.mechanisms,
  usageTypes: b.usageTypes ?? a.usageTypes,
  inferred: a.inferred || b.inferred,
});

/** Remplace chaque nœud de logique par des liens directs de ses entrées vers ses sorties. */
function collapse(nodes: IscModelNode[], edges: IscModelEdge[]): { nodes: IscModelNode[]; edges: IscModelEdge[] } {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let current = edges;
  // Les transforms s'enchaînent (référence dans une référence) : on répète jusqu'au point fixe.
  for (let guard = 0; guard < 20; guard++) {
    const logic = current.find((e) => isLogic(byId.get(splitPort(e.to).nodeId)) || isLogic(byId.get(splitPort(e.from).nodeId)));
    if (!logic) break;
    const id = isLogic(byId.get(splitPort(logic.to).nodeId)) ? splitPort(logic.to).nodeId : splitPort(logic.from).nodeId;
    const into = current.filter((e) => splitPort(e.to).nodeId === id);
    const out = current.filter((e) => splitPort(e.from).nodeId === id);
    const kept = current.filter((e) => splitPort(e.to).nodeId !== id && splitPort(e.from).nodeId !== id);
    const seen = new Set(kept.map((e) => `${e.from}>${e.to}`));
    for (const a of into) for (const b of out) {
      const m = mergeEdge(a, b);
      const k = `${m.from}>${m.to}`;
      if (!seen.has(k)) {
        seen.add(k);
        kept.push(m);
      }
    }
    current = kept;
  }
  return { nodes: nodes.filter((n) => !isLogic(n)), edges: current };
}

export function applyModelFilters(model: IscIdentityModel, f: ModelFilters): IscIdentityModel {
  if (!activeFilterCount(f)) return model;
  const hidden = new Set(f.hiddenNodes);
  let nodes = model.nodes.filter((n) => !hidden.has(n.id));
  let edges = model.edges.filter((e) => !hidden.has(splitPort(e.from).nodeId) && !hidden.has(splitPort(e.to).nodeId));

  // Attributs d'identité gardés selon les filtres d'attributs.
  const identity = nodes.find((n) => n.kind === "identity");
  if (identity?.rows && (f.onlyChecks || f.hideUnmapped || f.hideNeverProvisioned)) {
    const withCheck = new Set(model.checks.flatMap((c) => c.ports).filter((p) => p.startsWith(`${identity.id}|`)));
    const keep = identity.rows.filter((r) => {
      const p = `${identity.id}|${r.name}`;
      if (f.onlyChecks && !withCheck.has(p)) return false;
      if (f.hideUnmapped && !edges.some((e) => e.to === p)) return false;
      if (f.hideNeverProvisioned && !edges.some((e) => e.from === p)) return false;
      return true;
    });
    const kept = new Set(keep.map((r) => `${identity.id}|${r.name}`));
    edges = edges.filter((e) => {
      const touches = (p: string) => splitPort(p).nodeId === identity.id;
      return (!touches(e.from) || kept.has(e.from)) && (!touches(e.to) || kept.has(e.to));
    });
    nodes = nodes.map((n) => (n === identity ? { ...n, rows: keep } : n));
    // Ce que plus rien ne relie disparaît : une logique qui ne mène plus nulle part (une logique
    // sans entrée reste : valeur statique, règle aux entrées illisibles).
    for (let changed = true; changed; ) {
      changed = false;
      for (const n of nodes.filter(isLogic)) {
        if (edges.some((e) => splitPort(e.from).nodeId === n.id)) continue;
        nodes = nodes.filter((x) => x.id !== n.id);
        edges = edges.filter((e) => splitPort(e.to).nodeId !== n.id && splitPort(e.from).nodeId !== n.id);
        changed = true;
      }
    }
    const used = new Set(edges.flatMap((e) => [e.from, e.to]));
    nodes = nodes
      .map((n) => (n.kind === "source" || n.kind === "target" ? { ...n, rows: n.rows?.filter((r) => used.has(`${n.id}|${r.name}`)) } : n))
      .filter((n) => !(n.kind === "source" || n.kind === "target") || (n.rows?.length ?? 0) > 0);
  }

  if (f.collapseLogic) ({ nodes, edges } = collapse(nodes, edges));

  const ids = new Set(nodes.map((n) => n.id));
  const checks = model.checks.filter((c) => c.ports.every((p) => ids.has(splitPort(p).nodeId)));
  return { ...model, nodes, edges, checks };
}

/* ─── Mémorisation par environnement ─── */
const key = (envId: string) => `identityhub.visualizer.filters.${envId}`;
export function readFilters(envId: string): ModelFilters {
  try {
    const v = JSON.parse(localStorage.getItem(key(envId)) ?? "null");
    return v && typeof v === "object" ? { ...NO_FILTERS, ...v, hiddenNodes: Array.isArray(v.hiddenNodes) ? v.hiddenNodes : [] } : NO_FILTERS;
  } catch {
    return NO_FILTERS;
  }
}
export function saveFilters(envId: string, f: ModelFilters) {
  try {
    localStorage.setItem(key(envId), JSON.stringify(f));
  } catch {
    /* stockage indisponible : les filtres valent le temps de la page */
  }
}
