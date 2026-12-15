import Papa from "papaparse";

export type CsvOptions = { delimiter: "," | ";"; bom: boolean; quoteAll: boolean };

const CONTROL_CHAR_PATTERN = /\r\n|[\r\n\t]/g;
const CONTROL_CHAR_ESCAPES: Record<string, string> = { "\r\n": "\\n", "\r": "\\r", "\n": "\\n", "\t": "\\t" };

/**
 * Un saut de ligne ou une tabulation réel(le) dans une valeur (ex. `\n` JSON décodé par
 * `JSON.parse` en vrai caractère de contrôle) reste techniquement un CSV valide une fois entouré
 * de guillemets (RFC 4180), mais casse de nombreux lecteurs naïfs qui découpent ligne par ligne
 * sans tenir compte des guillemets. On le rend visible et sans ambiguïté en le remplaçant par sa
 * séquence d'échappement littérale (`\n`, `\r`, `\t`) — irréversible par design, réservé à l'export CSV.
 */
export function escapeControlChars(value: string): string {
  return value.replace(CONTROL_CHAR_PATTERN, (match) => CONTROL_CHAR_ESCAPES[match] ?? match);
}

export function sanitizeRowsControlChars(rows: Record<string, string>[]): Record<string, string>[] {
  return rows.map((row) => {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(row)) out[key] = escapeControlChars(value);
    return out;
  });
}

/** Génère un CSV à partir de colonnes ordonnées + lignes (objets clé→chaîne). */
export function buildCsv(columns: string[], rows: Record<string, string>[], options: CsvOptions): string {
  const csv = Papa.unparse(
    { fields: columns, data: rows.map((row) => columns.map((c) => row[c] ?? "")) },
    { delimiter: options.delimiter, quotes: options.quoteAll }
  );
  return options.bom ? `﻿${csv}` : csv;
}

export type ParsedCsv = { columns: string[]; rows: Record<string, string>[]; delimiter: string };

/** Parse un CSV avec détection automatique du délimiteur (papaparse). */
export function parseCsv(source: string, hasHeader: boolean): ParsedCsv {
  const result = Papa.parse<Record<string, string> | string[]>(source, {
    header: hasHeader,
    skipEmptyLines: true,
  });
  const delimiter = result.meta.delimiter || ",";

  if (hasHeader) {
    // Une ligne plus longue que l'en-tête (souvent un « ; » final d'un export Excel) reçoit de
    // papaparse un tableau `__parsed_extra`. Ces cellules sans en-tête ne sont adressables par
    // aucun nom : on les retire, sinon une ligne n'est plus un simple objet texte→texte.
    const rows = (result.data as Record<string, unknown>[]).map(({ __parsed_extra: _extra, ...cells }) => cells as Record<string, string>);
    const columns = result.meta.fields ?? [];
    return { columns, rows, delimiter };
  }

  const rawRows = result.data as string[][];
  const columnCount = rawRows.reduce((max, row) => Math.max(max, row.length), 0);
  const columns = Array.from({ length: columnCount }, (_, i) => `Colonne ${i + 1}`);
  const rows = rawRows.map((row) => Object.fromEntries(columns.map((c, i) => [c, row[i] ?? ""])));
  return { columns, rows, delimiter };
}
