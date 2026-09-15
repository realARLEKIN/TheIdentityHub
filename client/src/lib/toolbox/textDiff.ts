import { formatXml } from "./xml";
import type { CompareSideState } from "./compareSource";

/**
 * Diff ligne à ligne (repli du comparateur générique — Lot G du plan Toolbox) pour les cas où le
 * JSON n'est pas exploitable des deux côtés (XML, CSV, texte libre, JSON invalide). Module pur,
 * sans nouvelle dépendance — un LCS de diff ligne à ligne est un algorithme raisonnable à écrire
 * soi-même à cette échelle, même choix de principe que pour Levenshtein (Lot E).
 */
export type DiffLineType = "equal" | "added" | "removed";
export type DiffLine = { type: DiffLineType; text: string };

/**
 * Programmation dynamique classique (plus longue sous-séquence commune) puis remontée de la
 * table pour reconstituer les lignes égales/ajoutées/retirées. O(n·m) en temps et en mémoire —
 * raisonnable pour la taille de texte attendue ici (pas de diff de fichiers volumineux en v1,
 * même compromis que le reste de la Toolbox).
 */
export function diffLines(a: string, b: string): DiffLine[] {
  const linesA = a.split("\n");
  const linesB = b.split("\n");
  const n = linesA.length;
  const m = linesB.length;

  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = linesA[i] === linesB[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (linesA[i] === linesB[j]) {
      result.push({ type: "equal", text: linesA[i] });
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      result.push({ type: "removed", text: linesA[i] });
      i++;
    } else {
      result.push({ type: "added", text: linesB[j] });
      j++;
    }
  }
  while (i < n) {
    result.push({ type: "removed", text: linesA[i] });
    i++;
  }
  while (j < m) {
    result.push({ type: "added", text: linesB[j] });
    j++;
  }
  return result;
}

/**
 * Réduit le bruit de formatage avant diff texte : un côté détecté XML est repassé par le
 * formatter du Lot B pour un texte indenté (sinon deux XML équivalents mais mis en forme
 * différemment généreraient un diff illisible ligne à ligne). Sert aussi la bascule manuelle
 * structuré → texte (un côté JSON déjà parsé est re-sérialisé lisiblement).
 */
export function toDiffText(side: CompareSideState): string {
  if (side.raw !== null) {
    if (side.format === "xml") {
      const formatted = formatXml(side.raw, { indent: "  " });
      return formatted.ok ? formatted.value : side.raw;
    }
    return side.raw;
  }
  if (typeof side.comparable === "string") return side.comparable;
  return JSON.stringify(side.comparable, null, 2);
}
