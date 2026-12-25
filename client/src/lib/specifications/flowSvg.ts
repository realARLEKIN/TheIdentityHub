import type { TFunction } from "i18next";
import { BOX, boxAt, FLOW_WIDTH, flowHeight, flowPaths, LANE, stepDetail, stepTitle } from "./flow";
import { LANES, type FlowStep, type SpecFlow } from "./types";

export const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Coupe un texte en lignes : un SVG ne le fait pas. Le surplus finit par « … ». */
export function wrap(text: string, max: number, lines: number): string[] {
  const out: string[] = [];
  let rest = text.trim().replace(/\s+/g, " ");
  while (rest) {
    if (rest.length <= max) return [...out, rest];
    if (out.length === lines - 1) return [...out, `${rest.slice(0, max - 1).trimEnd()}…`];
    const at = rest.lastIndexOf(" ", max);
    const cut = at > 0 ? at : max;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  return out;
}

const boxLines = (s: FlowStep, t: TFunction) => {
  const title = wrap(stepTitle(s, t), 21, 2);
  return { title, detail: wrap(stepDetail(s, t), 25, 4 - title.length) };
};
/** Le texte d'une étape ne tient pas dans sa case : le document le donne alors en entier à côté. */
export const isCut = (s: FlowStep, t: TFunction) => Object.values(boxLines(s, t)).some((lines) => lines.at(-1)?.endsWith("…"));

/** Un flux en SVG autonome, pour le document. Couleurs fixes : une page se lit sur fond blanc. */
export function flowSvg(flow: SpecFlow, t: TFunction): { svg: string; width: number; height: number } {
  const [width, height] = [FLOW_WIDTH, flowHeight(flow)];
  const lanes = LANES.map(
    (lane, i) =>
      `<rect x="${i * LANE.pitch + 0.5}" y="0.5" width="${LANE.w - 1}" height="${height - 1}" rx="10" fill="${lane === "application" ? "#eaf1ff" : "#f3f6fc"}" stroke="#dbe2ee"/>` +
      `<text x="${i * LANE.pitch + 13}" y="25" font-size="13" font-weight="600" fill="#475569">${xml(t(`specifications.lifecycle.lanes.${lane}`))}</text>`
  );
  const boxes = flow.steps.map((s) => {
    const { x, y } = boxAt(s.lane, s.row);
    const open = s.status === "toConfirm";
    const { title, detail } = boxLines(s, t);
    const top = y + BOX.h / 2 - (title.length + detail.length) * 7.5 + 11.5;
    const line = (text: string, i: number, bold: boolean) => `<text x="${x + BOX.w / 2}" y="${top + i * 15}" text-anchor="middle" font-size="${bold ? 13 : 12}"${bold ? ' font-weight="600"' : ' fill="#475569"'}>${xml(text)}</text>`;
    return (
      `<rect x="${x}" y="${y}" width="${BOX.w}" height="${BOX.h}" rx="8" fill="${open ? "#fffaeb" : "#ffffff"}" stroke="${open ? "#d99a3d" : "#8e9bb3"}"/>` +
      [...title.map((l, i) => line(l, i, true)), ...detail.map((l, i) => line(l, title.length + i, false))].join("")
    );
  });
  const arrows = flowPaths(flow).map((d) => `<path d="${d}" fill="none" stroke="#334155" stroke-width="1.75" stroke-linejoin="round" marker-end="url(#step)"/>`);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Segoe UI, Arial, sans-serif" fill="#0f172a">` +
    `<defs><marker id="step" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" fill="#334155"/></marker></defs>` +
    `${lanes.join("")}${arrows.join("")}${boxes.join("")}</svg>`;
  return { svg, width, height };
}
