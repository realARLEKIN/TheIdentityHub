import { stableStringify, type DiffRow } from "@/lib/capabilityDiff";
import { diffSideBySide, type SideBySideRow } from "@/lib/toolbox/textDiff";

/** Une expression régulière par ligne ; les lignes vides sont sautées, les invalides signalées. */
export function compileIgnorePatterns(source: string): { regexes: RegExp[]; invalid: string[] } {
  const regexes: RegExp[] = [];
  const invalid: string[] = [];
  for (const ligne of source.split("\n").map((l) => l.trim()).filter(Boolean)) {
    try {
      regexes.push(new RegExp(ligne, "g"));
    } catch {
      invalid.push(ligne);
    }
  }
  return { regexes, invalid };
}

const lignes = (texte: string) => texte.replace(/\r\n?/g, "\n").split("\n");

/** Masque les correspondances ligne par ligne : le nombre de lignes ne change pas. */
export function maskIgnored(texte: string, regexes: RegExp[]): string {
  return lignes(texte)
    .map((l) => regexes.reduce((s, r) => s.replace(r, "…"), l))
    .join("\n");
}

/** Diff des textes masqués, mais chaque ligne affichée reprend son texte d'origine. */
export function diffSideBySideIgnoring(gauche: string, droite: string, regexes: RegExp[]): SideBySideRow[] {
  if (regexes.length === 0) return diffSideBySide(gauche, droite);
  const a = lignes(gauche);
  const b = lignes(droite);
  return diffSideBySide(maskIgnored(gauche, regexes), maskIgnored(droite, regexes)).map((row) => ({
    ...row,
    ...("left" in row && { left: { num: row.left.num, text: a[row.left.num - 1] } }),
    ...("right" in row && { right: { num: row.right.num, text: b[row.right.num - 1] } }),
  })) as SideBySideRow[];
}

/** Une ligne « différente » dont les valeurs ne diffèrent que par des parties ignorées redevient identique. */
export function ignoreInRows(rows: DiffRow[], regexes: RegExp[]): DiffRow[] {
  if (regexes.length === 0) return rows;
  return rows.map((r) =>
    r.status === "different" && maskIgnored(stableStringify(r.left), regexes) === maskIgnored(stableStringify(r.right), regexes)
      ? { ...r, status: "both" }
      : r
  );
}
