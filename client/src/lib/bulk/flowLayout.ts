import type { BulkStep } from "@/lib/types";
import { cheminDans } from "./tree";

/**
 * Mise en page automatique d'un scénario, de haut en bas (à la manière des workflows ISC) :
 * une condition ouvre ses deux branches côte à côte, qui se rejoignent dessous ; une boucle
 * encadre son corps et renvoie une flèche vers son en-tête. Aucun placement manuel.
 *
 * Tout est en pixels, relatif à l'hôte du schéma ; les « emplacements » sont les + où une
 * étape peut être insérée (liste + rang).
 */

export const NODE_W = 240;
export const NODE_H = 64;
const GAP = 64;
const HGAP = 48;
const PAD = 24;
const PILL_H = 44;

export type FlowCard = { path: string; x: number; y: number; w: number; h: number; pill: boolean };
export type FlowLine = { x: number; y: number; w: number; h: number };
export type FlowHead = { x: number; y: number; dir: "down" | "left" };
export type FlowSlot = { liste: string; index: number; x: number; y: number };
export type FlowLabel = { branch: "then" | "else"; x: number; y: number };
export type FlowFrame = { path: string; x: number; y: number; w: number; h: number };

export type FlowLayout = {
  width: number;
  height: number;
  start: FlowCard;
  end: FlowCard | null;
  cards: FlowCard[];
  lines: FlowLine[];
  heads: FlowHead[];
  slots: FlowSlot[];
  labels: FlowLabel[];
  frames: FlowFrame[];
};

function largeur(steps: BulkStep[]): number {
  return Math.max(NODE_W, ...steps.map(largeurEtape));
}

function largeurEtape(step: BulkStep): number {
  const t = step.target;
  if (t.kind === "condition") return largeur(t.then) + HGAP + largeur(t.else);
  if (t.kind === "forEach") return largeur(t.steps) + 2 * PAD;
  return NODE_W;
}

export function layoutFlow(steps: BulkStep[]): FlowLayout {
  const out: Omit<FlowLayout, "width" | "height" | "start" | "end"> = {
    cards: [],
    lines: [],
    heads: [],
    slots: [],
    labels: [],
    frames: [],
  };
  const v = (x: number, a: number, b: number) => {
    if (b > a) out.lines.push({ x: x - 1, y: a, w: 2, h: b - a });
  };
  const h = (a: number, b: number, y: number) => {
    const l = Math.min(a, b);
    const r = Math.max(a, b);
    if (r > l) out.lines.push({ x: l, y: y - 1, w: r - l, h: 2 });
  };

  const placer = (liste: BulkStep[], chemin: string, cx: number, y0: number): { y: number; ended: boolean } => {
    let y = y0;
    for (const [i, step] of liste.entries()) {
      const path = cheminDans(chemin, i);
      v(cx, y, y + GAP);
      out.slots.push({ liste: chemin, index: i, x: cx, y: y + GAP / 2 });
      out.heads.push({ x: cx, y: y + GAP, dir: "down" });
      const top = y + GAP;
      const t = step.target;

      if (t.kind === "stop") {
        out.cards.push({ path, x: cx - 90, y: top, w: 180, h: PILL_H, pill: true });
        return { y: top + PILL_H, ended: true };
      }
      out.cards.push({ path, x: cx - NODE_W / 2, y: top, w: NODE_W, h: NODE_H, pill: false });
      const bas = top + NODE_H;

      if (t.kind === "condition") {
        const wy = largeur(t.then);
        const wn = largeur(t.else);
        const gauche = cx - (wy + HGAP + wn) / 2;
        const cy = gauche + wy / 2;
        const cn = gauche + wy + HGAP + wn / 2;
        const split = bas + 24;
        v(cx, bas, split);
        h(cy, cn, split);
        out.labels.push({ branch: "then", x: cy, y: split }, { branch: "else", x: cn, y: split });
        const r1 = placer(t.then, `${path}.then`, cy, split);
        const r2 = placer(t.else, `${path}.else`, cn, split);
        const jonction = Math.max(r1.y, r2.y) + GAP;
        const xs: number[] = [];
        for (const [r, x, cle, n] of [
          [r1, cy, "then", t.then.length],
          [r2, cn, "else", t.else.length],
        ] as const) {
          if (r.ended) continue;
          v(x, r.y, jonction);
          out.slots.push({ liste: `${path}.${cle}`, index: n, x, y: r.y + GAP / 2 });
          xs.push(x);
        }
        // Deux branches terminées par un arrêt : rien ne continue sous la condition.
        if (xs.length === 0) return { y: jonction, ended: true };
        h(Math.min(cx, ...xs), Math.max(cx, ...xs), jonction);
        y = jonction;
      } else if (t.kind === "forEach") {
        const fw = largeur(t.steps) + 2 * PAD;
        const r = placer(t.steps, `${path}.steps`, cx, bas);
        let fin = r.y;
        if (!r.ended) {
          v(cx, r.y, r.y + GAP);
          out.slots.push({ liste: `${path}.steps`, index: t.steps.length, x: cx, y: r.y + GAP / 2 });
          fin = r.y + GAP;
        }
        // Retour de boucle : le long du bord droit du cadre, vers l'en-tête.
        const lx = cx + fw / 2 - 12;
        h(cx, lx, fin);
        v(lx, top + NODE_H / 2, fin);
        h(cx + NODE_W / 2 + 8, lx, top + NODE_H / 2);
        out.heads.push({ x: cx + NODE_W / 2, y: top + NODE_H / 2, dir: "left" });
        out.frames.push({ path, x: cx - fw / 2, y: top - 14, w: fw, h: fin + 28 - top });
        v(cx, fin, fin + 14);
        y = fin + 14;
      } else {
        y = bas;
      }
    }
    return { y, ended: false };
  };

  const width = Math.max(largeur(steps) + 160, 560);
  const cx = width / 2;
  const start: FlowCard = { path: "start", x: cx - 140, y: 24, w: 280, h: PILL_H, pill: true };
  const r = placer(steps, "", cx, 24 + PILL_H);
  let bas = r.y;
  let end: FlowCard | null = null;
  if (!r.ended) {
    v(cx, r.y, r.y + GAP);
    out.slots.push({ liste: "", index: steps.length, x: cx, y: r.y + GAP / 2 });
    out.heads.push({ x: cx, y: r.y + GAP, dir: "down" });
    end = { path: "end", x: cx - 100, y: r.y + GAP, w: 200, h: PILL_H, pill: true };
    bas = r.y + GAP + PILL_H;
  }
  return { ...out, width, height: bas + 32, start, end };
}
