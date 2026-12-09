import { XMLBuilder, XMLParser, XMLValidator } from "fast-xml-parser";
import type { FormatResult } from "./jsonFormat";

/**
 * Options communes : `preserveOrder` + `commentPropName` garantissent qu'un aller-retour
 * parse→reconstruction ne perd ni l'ordre des éléments, ni les commentaires — cf. docs/archive/PLAN-toolbox.md
 * Lot B (« aller-retour minifier→formater ne doit rien perdre »).
 */
const PARSER_OPTIONS = {
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  commentPropName: "#comment",
} as const;

export function formatXml(source: string, options: { indent: string }): FormatResult {
  const validation = XMLValidator.validate(source, { allowBooleanAttributes: true });
  if (validation !== true) {
    const err = validation.err;
    return { ok: false, message: `Ligne ${err.line}, colonne ${err.col ?? "?"} : ${err.msg}` };
  }

  try {
    const parser = new XMLParser(PARSER_OPTIONS);
    const parsed = parser.parse(source);
    const builder = new XMLBuilder({ ...PARSER_OPTIONS, format: true, indentBy: options.indent });
    return { ok: true, value: builder.build(parsed) };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export function minifyXml(source: string): FormatResult {
  const validation = XMLValidator.validate(source, { allowBooleanAttributes: true });
  if (validation !== true) {
    const err = validation.err;
    return { ok: false, message: `Ligne ${err.line}, colonne ${err.col ?? "?"} : ${err.msg}` };
  }
  try {
    const parser = new XMLParser(PARSER_OPTIONS);
    const parsed = parser.parse(source);
    const builder = new XMLBuilder({ ...PARSER_OPTIONS, format: false });
    return { ok: true, value: builder.build(parsed) };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

/** Parse XML en objet JS brut (utilisé aussi par le convertisseur CSV du Lot C). */
export function parseXmlToObject(source: string): unknown {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_" });
  return parser.parse(source);
}

/**
 * Détecte les tags répétés au même niveau (candidats « nœud ligne » pour la conversion CSV,
 * docs/archive/PLAN-toolbox.md Lot C) : sans `isArray` explicite, `fast-xml-parser` transforme automatiquement
 * tout tag apparaissant plusieurs fois sous un même parent en tableau JS — un tableau trouvé dans
 * l'arbre EST donc, par construction, un candidat de nœud répété.
 */
export function findRepeatedArrayPaths(value: unknown, prefix = ""): string[] {
  const paths: string[] = [];
  if (value === null || typeof value !== "object") return paths;

  if (Array.isArray(value)) {
    if (prefix) paths.push(prefix);
    for (const item of value) paths.push(...findRepeatedArrayPaths(item, prefix));
    return paths;
  }

  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (key.startsWith("@_")) continue;
    paths.push(...findRepeatedArrayPaths(val, prefix ? `${prefix}.${key}` : key));
  }
  return paths;
}

/** Résout un chemin pointillé (`a.b.c`) dans un objet JS. */
export function getByDottedPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => {
    if (acc === null || acc === undefined || typeof acc !== "object") return undefined;
    return (acc as Record<string, unknown>)[key];
  }, obj);
}
