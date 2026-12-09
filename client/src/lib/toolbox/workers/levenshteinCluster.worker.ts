import { normalizeForComparison, similarityScore } from "../levenshtein";
import { UnionFind, extractClusters } from "../clustering";

export type ClusterWorkerInput = {
  values: string[];
  threshold: number; // 0..1
  ignoreCase: boolean;
  ignorePunctuation: boolean;
};

export type ClusterWorkerMessage =
  | { type: "progress"; processed: number; total: number }
  | { type: "done"; clusters: number[][] };

/**
 * Calcul en Web Worker : jamais sur le thread principal (docs/archive/PLAN-toolbox.md Lot E.2). Compare
 * toutes les paires de valeurs distinctes (O(n²)), avec une progression renvoyée périodiquement
 * pour alimenter une barre de progression côté écran plutôt qu'un gel apparent de l'UI.
 */
self.onmessage = (event: MessageEvent<ClusterWorkerInput>) => {
  const { values, threshold, ignoreCase, ignorePunctuation } = event.data;
  const normalized = values.map((v) => normalizeForComparison(v, { ignoreCase, ignorePunctuation }));
  const unionFind = new UnionFind(values.length);

  const total = (values.length * (values.length - 1)) / 2;
  const progressEvery = Math.max(1, Math.floor(total / 200));
  let processed = 0;

  for (let i = 0; i < values.length; i++) {
    for (let j = i + 1; j < values.length; j++) {
      if (similarityScore(normalized[i], normalized[j]) >= threshold) {
        unionFind.union(i, j);
      }
      processed++;
      if (processed % progressEvery === 0) {
        (self as unknown as Worker).postMessage({ type: "progress", processed, total } satisfies ClusterWorkerMessage);
      }
    }
  }

  const clusters = extractClusters(unionFind, values.length);
  (self as unknown as Worker).postMessage({ type: "done", clusters } satisfies ClusterWorkerMessage);
};
