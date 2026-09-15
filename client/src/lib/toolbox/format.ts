/**
 * Détection légère de format par contenu, extraite de `DataInputPanel.tsx` pour rester un module
 * `lib/` pur (sans dépendance React) — le comparateur générique (`compareSource.ts`, Lot G du plan
 * Toolbox) en a besoin sans vouloir importer un composant de page. `DataInputPanel.tsx` réexporte
 * ces deux symboles pour ne rien casser des imports existants (`ToolboxFormatPage.tsx`,
 * `ToolboxCsvConvertPage.tsx`).
 */
export type ToolboxFormat = "json" | "xml" | "csv";

/** Suggestion de format par le premier caractère significatif — override manuel toujours possible. */
export function detectFormat(content: string): ToolboxFormat | null {
  const trimmed = content.trimStart();
  if (!trimmed) return null;
  const first = trimmed[0];
  if (first === "<") return "xml";
  if (first === "{" || first === "[") return "json";
  const firstLine = trimmed.split("\n", 1)[0];
  if (firstLine.includes(",") || firstLine.includes(";")) return "csv";
  return null;
}
