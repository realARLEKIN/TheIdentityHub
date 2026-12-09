/**
 * Aplatit un tableau d'objets JSON en lignes de tableur : objets imbriqués → notation pointée
 * (`adresse.ville`), tableaux imbriqués → colonnes indexées (`items.0.nom`, `items.1.nom`, …) —
 * décision actée en docs/archive/PLAN-toolbox.md Lot C. Les en-têtes sont l'union de toutes les clés
 * rencontrées ; une ligne sans une clé donnée produit une cellule vide, pas une erreur.
 */

type FlatRow = Record<string, string>;

function flattenValue(value: unknown, prefix: string, out: FlatRow): void {
  if (value === null || value === undefined) {
    out[prefix] = "";
    return;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      out[prefix] = "";
      return;
    }
    value.forEach((item, index) => flattenValue(item, `${prefix}.${index}`, out));
    return;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) {
      out[prefix] = "";
      return;
    }
    for (const [key, val] of entries) {
      flattenValue(val, prefix ? `${prefix}.${key}` : key, out);
    }
    return;
  }
  out[prefix] = String(value);
}

export function flattenRow(row: unknown): FlatRow {
  const out: FlatRow = {};
  if (row === null || row === undefined) return out;
  if (typeof row !== "object" || Array.isArray(row)) {
    flattenValue(row, "value", out);
    return out;
  }
  for (const [key, val] of Object.entries(row as Record<string, unknown>)) {
    flattenValue(val, key, out);
  }
  return out;
}

/** Aplatit un tableau entier et calcule l'union ordonnée des colonnes (première apparition). */
export function flattenRows(rows: unknown[]): { columns: string[]; rows: FlatRow[] } {
  const flatRows = rows.map(flattenRow);
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const row of flatRows) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key);
        columns.push(key);
      }
    }
  }
  return { columns, rows: flatRows };
}
