/**
 * Union-find (disjoint-set) : relie deux valeurs distinctes dès que leur score de similarité
 * dépasse le seuil ; les composantes connexes résultantes forment les clusters.
 *
 * Ce n'est PAS un clustering par centroïde — une chaîne A~B~C peut regrouper A et C dans le même
 * cluster même si leur score direct est sous le seuil. Compromis délibéré (simplicité,
 * complétude), documenté dans l'UI plutôt que caché — voir docs/archive/PLAN-toolbox.md Lot E.1.
 */
export class UnionFind {
  private parent: number[];

  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, i) => i);
  }

  find(i: number): number {
    while (this.parent[i] !== i) {
      this.parent[i] = this.parent[this.parent[i]];
      i = this.parent[i];
    }
    return i;
  }

  union(a: number, b: number): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) this.parent[rootA] = rootB;
  }
}

/** Regroupe les indices [0..size) en composantes connexes d'après un `UnionFind` déjà rempli. */
export function extractClusters(unionFind: UnionFind, size: number): number[][] {
  const groups = new Map<number, number[]>();
  for (let i = 0; i < size; i++) {
    const root = unionFind.find(i);
    const group = groups.get(root) ?? [];
    group.push(i);
    groups.set(root, group);
  }
  return [...groups.values()];
}
