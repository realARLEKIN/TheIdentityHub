import { detectFormat } from "@/lib/toolbox/format";
import type { ApiExecutionResult, ApiMethod, SequenceRunResult } from "@/lib/types";

/**
 * Modèle d'un côté (gauche ou droite) du comparateur générique de la Toolbox (Lot G du plan).
 * Chaque côté se configure indépendamment — voir docs/archive/PLAN-toolbox.md §Lot G.
 */
export type CompareSourceKind = "paste" | "upload" | "api";

export type CompareSideMeta = {
  environnementNom: string;
  classification: string;
  clientNom: string | null;
  solutionNom: string;
  requestNom: string;
  method: ApiMethod | null;
};

export type CompareSideState = {
  kind: CompareSourceKind;
  /** Libellé lisible : "Collé", "extrait.json", "sources.get · PROD (Acme)"… */
  label: string;
  loadedAt: string | null;
  /** Texte brut — uniquement renseigné pour paste/upload (jamais pour un appel API). */
  raw: string | null;
  /** Valeur réellement comparée — cf. les deux fonctions de dérivation ci-dessous. */
  comparable: unknown;
  format: "json" | "xml" | "csv" | "text" | null;
  meta?: CompareSideMeta;
};

export const EMPTY_COMPARE_SIDE: CompareSideState = {
  kind: "paste",
  label: "",
  loadedAt: null,
  raw: null,
  comparable: null,
  format: null,
};

/**
 * Dérivation pour paste/upload : `JSON.parse(raw)` si ça réussit, sinon `raw` tel quel — un XML,
 * un CSV ou un texte libre échoue naturellement le parse JSON et bascule donc le côté en texte
 * brut, ce qui fait automatiquement basculer le moteur de diff (G.3) en mode ligne à ligne.
 * `format` reste la détection heuristique (`detectFormat`, même heuristique que `DataInputPanel`)
 * indépendamment du résultat du parse — c'est elle qui pilote le pré-formatage XML avant diff texte.
 */
export function buildPasteCompareSide(raw: string, kind: "paste" | "upload", label: string): CompareSideState {
  const detected = detectFormat(raw);
  let comparable: unknown;
  try {
    comparable = JSON.parse(raw);
  } catch {
    comparable = raw;
  }
  return {
    kind,
    label,
    loadedAt: new Date().toISOString(),
    raw,
    comparable,
    format: detected ?? "text",
  };
}

/**
 * Dérivation pour un appel API : `result.extracted` s'il est défini et non vide, sinon tentative
 * `JSON.parse(result.rawBody)`, sinon `result.rawBody` tel quel — cf. docs/archive/PLAN-toolbox.md §G.1.
 */
export function buildApiCompareSide(
  result: ApiExecutionResult | SequenceRunResult,
  meta: CompareSideMeta,
  label: string
): CompareSideState {
  const extractedEmpty =
    result.extracted === undefined || result.extracted === null || (Array.isArray(result.extracted) && result.extracted.length === 0);

  let comparable: unknown;
  if (!extractedEmpty) {
    comparable = result.extracted;
  } else if (typeof result.rawBody === "string") {
    try {
      comparable = JSON.parse(result.rawBody);
    } catch {
      comparable = result.rawBody;
    }
  } else {
    comparable = result.rawBody;
  }

  return {
    kind: "api",
    label,
    loadedAt: new Date().toISOString(),
    raw: null,
    comparable,
    format: typeof comparable === "string" ? "text" : "json",
    meta,
  };
}

/** Un côté « structuré » exploitable directement par `diffExtracted` : objet, tableau, ou scalaire non-texte. */
export function isStructuredComparable(comparable: unknown): boolean {
  return typeof comparable !== "string";
}
