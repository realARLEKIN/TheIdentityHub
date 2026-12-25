import type { FileChild } from "docx";
import type { TFunction } from "i18next";
import { svgUrl } from "./diagram";
import type { Cell, SpecDocument } from "./document";

type Diagram = { svg: string; width: number; height: number };
/** Place disponible sur une page A4, en pixels (marges de 2 cm). */
const PAGE = { width: 640, height: 800 };

async function toPng({ svg, width, height }: Diagram): Promise<Uint8Array> {
  const img = new Image();
  img.src = svgUrl(svg);
  await img.decode();
  // Double résolution pour l'impression, bornée : un canevas trop grand sort vide.
  const scale = Math.min(2, 8000 / Math.max(width, height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(width * scale), height: Math.round(height * scale) });
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((ok, ko) => canvas.toBlob((b) => (b ? ok(b) : ko(new Error("Diagram could not be drawn"))), "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

/** Fichier Word du document. La bibliothèque n'est chargée qu'à l'export. */
export async function specificationDocx(doc: SpecDocument, diagram: Diagram | null, t: TFunction): Promise<Blob> {
  const { AlignmentType, BorderStyle, Document, Footer, HeadingLevel, ImageRun, Packer, PageNumber, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } = await import("docx");
  const png = diagram && (await toPng(diagram));
  const border = { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" };
  const borders = { top: border, bottom: border, left: border, right: border };
  const cell = (c: Cell, width: number, header = false) => {
    const { text, warning } = typeof c === "string" ? { text: c, warning: false } : c;
    return new TableCell({
      width: { size: width, type: WidthType.PERCENTAGE },
      margins: { top: 60, bottom: 60, left: 90, right: 90 },
      borders,
      shading: header ? { fill: "F1F5F9" } : undefined,
      children: text.split("\n").map((line) => new Paragraph({ children: [new TextRun({ text: line, size: 18, bold: header || warning, color: warning ? "9A3F07" : undefined })] })),
    });
  };
  const body = doc.blocks.flatMap((b): FileChild[] => {
    if (b.kind === "heading") return [new Paragraph({ text: b.text, heading: b.level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2, keepNext: true, spacing: { before: b.level === 1 ? 360 : 240, after: 120 } })];
    if (b.kind === "text") return [new Paragraph({ text: b.text, spacing: { after: 160 } })];
    if (b.kind === "table") {
      const row = (cells: Cell[], header = false) => new TableRow({ tableHeader: header, cantSplit: true, children: cells.map((c, i) => cell(c, b.columns[i].width, header)) });
      return [new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [row(b.columns.map((c) => c.label), true), ...b.rows.map((r) => row(r))] })];
    }
    if (!diagram || !png) return [];
    const k = Math.min(1, PAGE.width / diagram.width, PAGE.height / diagram.height);
    const alt = t("specifications.architecture.diagram");
    return [new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ type: "png", data: png, transformation: { width: Math.round(diagram.width * k), height: Math.round(diagram.height * k) }, altText: { name: alt, title: alt, description: alt } })] })];
  });
  const heading = (size: number) => ({ run: { size, bold: true, color: "0F172A", font: "Calibri" } });
  return Packer.toBlob(
    new Document({
      title: doc.title,
      styles: { default: { document: { run: { font: "Calibri", size: 21 } }, title: heading(44), heading1: heading(32), heading2: heading(25) } },
      sections: [
        {
          properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
          footers: { default: new Footer({ children: [new Paragraph({ children: [new TextRun({ size: 16, color: "64748B", children: [`${doc.footer} – `, PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES] })] })] }) },
          children: [new Paragraph({ text: doc.title, heading: HeadingLevel.TITLE }), new Paragraph({ children: [new TextRun({ text: doc.subtitle, color: "475569" })], spacing: { after: 240 } }), ...body],
        },
      ],
    })
  );
}
