import type { IscIdentityModel, IscMechanism, IscModelEdge, IscModelNode } from "@/lib/visualizers";

/** Outils de lecture du modèle de lignage, partagés par le canevas, le panneau et la matrice. */

export const ALL_MECHANISMS: IscMechanism[] = ["C", "U", "E", "D", "X", "P", "K", "O", "S"];

/** Couleur d'un mécanisme : tons moyens, lisibles sur fond clair comme sombre. */
export const MECH_COLOR: Record<IscMechanism, string> = {
  C: "#16a34a",
  U: "#d97706",
  E: "#0891b2",
  D: "#dc2626",
  X: "#9f1239",
  P: "#7c3aed",
  K: "#0d9488",
  O: "#64748b",
  S: "#2563eb",
};
/** Le plus « vivant » l'emporte quand un lien porte plusieurs mécanismes. */
const MECH_PRIORITY: IscMechanism[] = ["S", "U", "E", "D", "X", "P", "K", "O", "C"];

export type Filters = { profileId: string | "all"; layers: Set<IscMechanism> };

export const splitPort = (p: string) => {
  const i = p.indexOf("|");
  return i < 0 ? { nodeId: p, attr: undefined as string | undefined } : { nodeId: p.slice(0, i), attr: p.slice(i + 1) };
};

export function edgeVisible(e: IscModelEdge, f: Filters): boolean {
  if (e.profileIds?.length && f.profileId !== "all" && !e.profileIds.includes(f.profileId)) return false;
  if (e.mechanisms?.length && !e.mechanisms.some((m) => f.layers.has(m))) return false;
  return true;
}

export function mainMechanism(e: IscModelEdge, f: Filters): IscMechanism | null {
  if (!e.mechanisms?.length) return null;
  return MECH_PRIORITY.find((m) => e.mechanisms!.includes(m) && f.layers.has(m)) ?? null;
}

/**
 * Amont et aval d'un port, en O(éléments atteints) grâce à un index d'adjacence construit une
 * seule fois par liste de liens — la matrice l'appelle pour chaque attribut et chaque profil.
 */
const adjacencyCache = new WeakMap<IscModelEdge[], { fwd: Map<string, string[]>; back: Map<string, string[]> }>();

function adjacency(edges: IscModelEdge[]) {
  let a = adjacencyCache.get(edges);
  if (!a) {
    a = { fwd: new Map(), back: new Map() };
    for (const e of edges) {
      (a.fwd.get(e.from) ?? a.fwd.set(e.from, []).get(e.from)!).push(e.to);
      (a.back.get(e.to) ?? a.back.set(e.to, []).get(e.to)!).push(e.from);
    }
    adjacencyCache.set(edges, a);
  }
  return a;
}

export function lineage(edges: IscModelEdge[], from: string) {
  // Index mis en cache par tableau de liens : réutilisé tant que les filtres ne changent pas.
  const { fwd, back } = adjacency(edges);
  const walk = (adj: Map<string, string[]>) => {
    const seen = new Set<string>([from]);
    const stack = [from];
    while (stack.length) {
      for (const b of adj.get(stack.pop()!) ?? []) {
        if (!seen.has(b)) {
          seen.add(b);
          stack.push(b);
        }
      }
    }
    return seen;
  };
  return { up: walk(back), down: walk(fwd) };
}

export function nodeIndex(model: IscIdentityModel) {
  return new Map(model.nodes.map((n) => [n.id, n]));
}

/** Libellé court d'un port : « Workday · HIRE_DATE », « email » (attribut d'identité), titre d'un nœud de logique. */
export function portLabel(nodes: Map<string, IscModelNode>, p: string): string {
  const { nodeId, attr } = splitPort(p);
  const n = nodes.get(nodeId);
  if (attr === undefined) return n?.title ?? p;
  return n?.kind === "identity" ? attr : `${n?.title ?? nodeId} · ${attr}`;
}

/** Destinations d'un attribut d'identité : champ cible, logique traversée, mécanismes. */
export function destinations(edges: IscModelEdge[], nodes: Map<string, IscModelNode>, from: string) {
  const out: { to: string; via: string | null; mechanisms: IscMechanism[] }[] = [];
  const visit = (p: string, via: string | null, depth: number) => {
    for (const e of edges.filter((x) => x.from === p)) {
      const n = nodes.get(splitPort(e.to).nodeId);
      if (!n) continue;
      if (n.kind === "target") out.push({ to: e.to, via, mechanisms: e.mechanisms ?? [] });
      else if ((n.kind === "transform" || n.kind === "rule") && depth < 4) visit(e.to, via ?? e.to, depth + 1);
    }
  };
  visit(from, null, 0);
  return out;
}
