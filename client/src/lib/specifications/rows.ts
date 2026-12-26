import type { SpecAccessRow } from "./types";

/** Les lignes d'un tableau (accès, certifications, rapports) : `isc:` lue sur le tenant, `standard-` posée par le modèle ou pas lue. */
export const keyOf = (r: { id: string }) => r.id.replace(/^(isc:|standard-)/, "");
/** Lue sur un tenant ou posée par le modèle : une relecture la remplace. Une ligne ajoutée à la main reste. */
export const isReplaceableRow = (r: { id: string }) => /^(isc:|standard-)/.test(r.id);
export const isUnread = (r: { id: string }) => r.id.startsWith("standard-");

/**
 * Relecture : ce qui n'a pas changé garde son état. `kept` : colonnes que seul le client remplit quand
 * la plateforme les laisse vides ; `loose` : colonne qui change sans rien remettre en cause ; `answers` :
 * la réponse à une question reste tant que le réglage lu, porté par `platform`, est le même.
 */
export function mergeRows(current: SpecAccessRow[], read: SpecAccessRow[], { kept = [], loose, answers = false, partial = read.some(isUnread) }: { kept?: number[]; loose?: number; answers?: boolean; partial?: boolean } = {}): SpecAccessRow[] {
  const fresh = read.flatMap((r) => {
    const mine = current.find((c) => keyOf(c) === keyOf(r));
    if (isUnread(r)) return mine ? [mine] : current.length ? [] : [r];
    if (!mine) return [r];
    if (answers && mine.status === "confirmed" && r.status === "toConfirm" && mine.platform === r.platform) return [mine];
    const cells = r.cells.map((c, i) => (kept.includes(i) && !c ? (mine.cells[i] ?? "") : c));
    const same = mine.name === r.name && cells.every((c, i) => c === (mine.cells[i] ?? "") || i === loose);
    return [same && mine.id === r.id ? { ...mine, cells, platform: r.platform } : { ...r, cells }];
  });
  // Une lecture incomplète ne prouve aucune absence.
  return [...fresh, ...current.filter((c) => !read.some((r) => keyOf(r) === keyOf(c)) && (!isReplaceableRow(c) || (partial && c.id.startsWith("isc:"))))];
}
