/**
 * Écriture d'un classeur Excel (.xlsx) SANS dépendance : un .xlsx est une archive zip de quelques
 * fichiers XML. Zip « stocké » (sans compression) avec CRC-32 : Excel, LibreOffice et Numbers
 * l'ouvrent normalement. Textes en chaînes en ligne ; tableau par défaut (première ligne en gras et
 * figée, filtre, colonnes dimensionnées sur leur contenu), ou mise en page libre avec styles de
 * cellule (police, fond, bordures, alignement), fusions, hauteurs de ligne et mise en page d'impression.
 */

/** Style d'une cellule (couleurs en « RRGGBB »). */
export type CellStyle = {
  bold?: boolean;
  italic?: boolean;
  size?: number;
  color?: string;
  fill?: string;
  /** Bordure fine de cette couleur tout autour ; `left` : trait épais à gauche (pastille de catégorie). */
  border?: { color: string; left?: string };
  h?: "left" | "center" | "right";
  v?: "top" | "center" | "bottom";
  wrap?: boolean;
};
export type CellValue = string | number | null | undefined;
export type Cell = CellValue | { v: CellValue; s?: CellStyle };

/**
 * Feuille : par défaut, un tableau (première ligne en gras et figée, filtre automatique, colonnes
 * dimensionnées sur leur contenu). `table: false` pour une mise en page libre (agenda…) : largeurs,
 * hauteurs, fusions, volets figés et mise en page d'impression donnés par l'appelant.
 */
export type Sheet = {
  name: string;
  rows: Cell[][];
  table?: boolean;
  cols?: number[];
  heights?: Record<number, number>;
  merges?: { r1: number; c1: number; r2: number; c2: number }[];
  freeze?: { rows?: number; cols?: number };
  gridLines?: boolean;
  print?: { landscape?: boolean; fitWidth?: boolean; title?: string };
};

const enc = new TextEncoder();
const xml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

let CRC_TABLE: Uint32Array | null = null;
function crc32(data: Uint8Array): number {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Archive zip sans compression. */
function zip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // noms en UTF-8
    local.setUint16(8, 0, true); // stocké
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, f.data);

    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, f.data.length, true);
    c.setUint32(24, f.data.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const size = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of all) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const colName = (i: number) => {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

/** Nom de feuille valide : 31 caractères au plus, sans []:*?/\ , unique. */
function sheetNames(sheets: Sheet[]): string[] {
  const used = new Set<string>();
  return sheets.map((s) => {
    const base = (s.name.replace(/[[\]:*?/\\]/g, " ").trim() || "Sheet").slice(0, 31);
    let n = base;
    for (let i = 2; used.has(n.toLowerCase()); i++) n = `${base.slice(0, 28)} (${i})`;
    used.add(n.toLowerCase());
    return n;
  });
}

const valueOf = (c: Cell): CellValue => (c !== null && typeof c === "object" ? c.v : c);
const styleOf = (c: Cell): CellStyle | undefined => (c !== null && typeof c === "object" ? c.s : undefined);
export const cellRef = (r: number, c: number) => `${colName(c)}${r + 1}`;

/** Registre des styles d'un classeur : polices, remplissages, bordures et formats de cellule uniques. */
class Styles {
  fonts = ['<font><sz val="11"/><name val="Calibri"/></font>'];
  fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  borders = ["<border><left/><right/><top/><bottom/><diagonal/></border>"];
  xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  private index(list: string[], x: string) {
    const i = list.indexOf(x);
    return i >= 0 ? i : list.push(x) - 1;
  }
  id(st: CellStyle | undefined): number {
    if (!st) return 0;
    const rgb = (c: string) => `FF${c.replace(/^#/, "").toUpperCase()}`;
    const font = st.bold || st.italic || st.size || st.color ? this.index(this.fonts, `<font>${st.bold ? "<b/>" : ""}${st.italic ? "<i/>" : ""}<sz val="${st.size ?? 11}"/>${st.color ? `<color rgb="${rgb(st.color)}"/>` : ""}<name val="Calibri"/></font>`) : 0;
    const fill = st.fill ? this.index(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="${rgb(st.fill)}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const side = (tag: string, style: string, color: string) => `<${tag} style="${style}"><color rgb="${rgb(color)}"/></${tag}>`;
    const b = st.border;
    const border = b ? this.index(this.borders, `<border>${b.left ? side("left", "thick", b.left) : side("left", "thin", b.color)}${side("right", "thin", b.color)}${side("top", "thin", b.color)}${side("bottom", "thin", b.color)}<diagonal/></border>`) : 0;
    const align = st.h || st.v || st.wrap ? `<alignment${st.h ? ` horizontal="${st.h}"` : ""}${st.v ? ` vertical="${st.v}"` : ""}${st.wrap ? ' wrapText="1"' : ""}/>` : "";
    const xf = `<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0"${font ? ' applyFont="1"' : ""}${fill ? ' applyFill="1"' : ""}${border ? ' applyBorder="1"' : ""}${align ? ` applyAlignment="1">${align}</xf>` : "/>"}`;
    return this.index(this.xfs, xf);
  }
  xml() {
    const list = (tag: string, items: string[]) => `<${tag} count="${items.length}">${items.join("")}</${tag}>`;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${list("fonts", this.fonts)}${list("fills", this.fills)}${list("borders", this.borders)}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${list("cellXfs", this.xfs)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
}

const HEADER: CellStyle = { bold: true };

function sheetXml(sheet: Sheet, styles: Styles): string {
  const table = sheet.table !== false;
  const rows = sheet.rows;
  let widths = sheet.cols ?? [];
  if (!sheet.cols) {
    widths = [];
    for (const r of rows) r.forEach((c, i) => (widths[i] = Math.min(80, Math.max(widths[i] ?? 8, String(valueOf(c) ?? "").split("\n")[0].length + 2))));
  }
  const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("");
  const body = rows
    .map((r, ri) => {
      const cells = r
        .map((c, ci) => {
          const v = valueOf(c);
          const st = styles.id(styleOf(c) ?? (table && ri === 0 ? HEADER : undefined));
          const s = st ? ` s="${st}"` : "";
          const ref = cellRef(ri, ci);
          if (v === null || v === undefined || v === "") return st ? `<c r="${ref}"${s}/>` : "";
          return typeof v === "number" ? `<c r="${ref}"${s}><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${xml(String(v))}</t></is></c>`;
        })
        .join("");
      const ht = sheet.heights?.[ri];
      return `<row r="${ri + 1}"${ht ? ` ht="${ht}" customHeight="1"` : ""}>${cells}</row>`;
    })
    .join("");
  const freeze = sheet.freeze ?? (table ? { rows: 1 } : undefined);
  const fr = freeze?.rows ?? 0;
  const fc = freeze?.cols ?? 0;
  const pane = fr || fc ? `<pane${fc ? ` xSplit="${fc}"` : ""}${fr ? ` ySplit="${fr}"` : ""} topLeftCell="${cellRef(fr, fc)}" activePane="${fr && fc ? "bottomRight" : fr ? "bottomLeft" : "topRight"}" state="frozen"/>` : "";
  const grid = sheet.gridLines === false ? ' showGridLines="0"' : "";
  const filter = table && rows.length > 1 ? `<autoFilter ref="A1:${colName(Math.max(0, (rows[0]?.length ?? 1) - 1))}${rows.length}"/>` : "";
  const merges = sheet.merges?.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${cellRef(m.r1, m.c1)}:${cellRef(m.r2, m.c2)}"/>`).join("")}</mergeCells>` : "";
  const p = sheet.print;
  const fit = p?.fitWidth ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : "";
  const setup = p ? `<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9"${p.landscape ? ' orientation="landscape"' : ""}${p.fitWidth ? ' fitToWidth="1" fitToHeight="0"' : ""}/>${p.title ? `<headerFooter><oddFooter>${xml(`&L${p.title}&RPage &P / &N`)}</oddFooter></headerFooter>` : ""}` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${fit}<sheetViews><sheetView workbookViewId="0"${grid}>${pane}</sheetView></sheetViews>${cols ? `<cols>${cols}</cols>` : ""}<sheetData>${body}</sheetData>${filter}${merges}${setup}</worksheet>`;
}

export function buildXlsx(sheets: Sheet[]): Uint8Array {
  const names = sheetNames(sheets);
  const styles = new Styles();
  const sheetFiles = sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(sheetXml(s, styles)) }));
  const files = [
    {
      name: "[Content_Types].xml",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`
      ),
    },
    {
      name: "_rels/.rels",
      data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    },
    {
      name: "xl/workbook.xml",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`
      ),
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
      ),
    },
    { name: "xl/styles.xml", data: enc.encode(styles.xml()) },
    ...sheetFiles,
  ];
  return zip(files);
}

export function downloadXlsx(fileName: string, sheets: Sheet[]) {
  const blob = new Blob([buildXlsx(sheets) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: fileName });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
