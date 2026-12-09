import { JSONPath } from "jsonpath-plus";

export type JsonPathResult =
  | { ok: true; matches: unknown[] }
  | { ok: false; message: string };

/**
 * Évalue une expression JSONPath STANDARD (`$.a.b[0]`) — distincte du chemin pointillé simple
 * du catalogue d'appels API (`server/src/lib/objectPath.ts`, ex. `data.access_token`). Les deux
 * langages ne sont PAS interchangeables ; voir le bandeau d'avertissement du testeur de chemin
 * (docs/archive/PLAN-toolbox.md §0, point d'architecture à trancher).
 */
export function evaluateJsonPath(json: unknown, path: string): JsonPathResult {
  if (!path.trim()) return { ok: true, matches: [] };
  try {
    // `JSONPathOptions["json"]` n'accepte pas `unknown` (le document parsé provient toujours
    // de JSON.parse, donc c'est déjà une valeur JSON valide — le cast est sûr ici).
    const matches: unknown[] = JSONPath({ path, json: json as object, wrap: true });
    return { ok: true, matches };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

/** Type JS d'une valeur, pour affichage à côté de chaque résultat du testeur de chemin. */
export function valueType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}
