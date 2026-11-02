/**
 * Générateur de charte (Toolbox) — fonctions PURES sur des pixels RGBA (`Uint8ClampedArray`, le
 * format de `ImageData.data`). Aucun DOM ici : le composant ne fait que lire / écrire le canvas.
 * Tout reste dans le navigateur, comme les autres outils de la Toolbox.
 */

export type Rgb = [number, number, number];
export type PaletteColor = { rgb: Rgb; share: number };
export type Rect = { x: number; y: number; w: number; h: number };

export const hex = ([r, g, b]: Rgb) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase()}`;

/** Distance perçue approximative (luminance pondérée), sur une échelle proche de 0–255. */
export function colorDistance(a: Rgb, b: Rgb): number {
  return Math.sqrt((a[0] - b[0]) ** 2 * 0.3 + (a[1] - b[1]) ** 2 * 0.59 + (a[2] - b[2]) ** 2 * 0.11) * 1.6;
}

/** Couleur de fond présumée : moyenne des coins opaques (blanc si l'image est déjà détourée). */
export function cornerColor(data: Uint8ClampedArray, w: number, h: number): Rgb {
  const at = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return [data[i], data[i + 1], data[i + 2], data[i + 3]];
  };
  const opaque = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)].filter((p) => p[3] > 200);
  if (!opaque.length) return [255, 255, 255];
  return [0, 1, 2].map((k) => Math.round(opaque.reduce((s, p) => s + p[k], 0) / opaque.length)) as Rgb;
}

/** Un groupe trop petit (pixels d'anticrénelage entre deux couleurs) n'est pas une couleur de la charte. */
const MIN_SHARE = 0.015;
const MERGE_DISTANCE = 46;

/**
 * Jusqu'à `max` couleurs dominantes, fond et pixels quasi transparents exclus. Quantification à
 * 5 bits par canal, puis fusion des teintes proches ; chaque groupe garde sa couleur moyenne.
 * Moins de `max` couleurs distinctes → moins de résultats (un logo bicolore en rend deux).
 */
export function extractPalette(data: Uint8ClampedArray, w: number, h: number, background: Rgb | null, max = 3): PaletteColor[] {
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 60_000)));
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  let total = 0;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      if (data[i + 3] < 160) continue;
      const c: Rgb = [data[i], data[i + 1], data[i + 2]];
      if (background && colorDistance(c, background) < 24) continue;
      const k = ((c[0] >> 3) << 10) | ((c[1] >> 3) << 5) | (c[2] >> 3);
      const b = buckets.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
      b.n++;
      b.r += c[0];
      b.g += c[1];
      b.b += c[2];
      buckets.set(k, b);
      total++;
    }
  }
  const groups: { c: number[]; n: number }[] = [];
  for (const b of [...buckets.values()].sort((a, z) => z.n - a.n)) {
    const c = [b.r / b.n, b.g / b.n, b.b / b.n];
    const g = groups.find((x) => colorDistance(x.c as Rgb, c as Rgb) < MERGE_DISTANCE);
    if (g) {
      const n = g.n + b.n;
      g.c = g.c.map((v, k) => (v * g.n + c[k] * b.n) / n);
      g.n = n;
    } else groups.push({ c, n: b.n });
  }
  return groups
    .sort((a, z) => z.n - a.n)
    .map((g) => ({ rgb: g.c.map(Math.round) as Rgb, share: g.n / Math.max(total, 1) }))
    .filter((g) => g.share >= MIN_SHARE)
    .slice(0, max);
}

export type BackgroundOptions = { color: Rgb; tolerance: number; feather: number; scope: "edges" | "all" };

/**
 * Retire le fond en place : transparent sous `tolerance`, fondu jusqu'à `tolerance + feather`.
 * `edges` : remplissage depuis les bords, à travers les pixels proches du fond — une même couleur
 * à l'intérieur du logo (le blanc d'une lettre) est gardée. `all` : partout.
 */
export function removeBackground(data: Uint8ClampedArray, w: number, h: number, o: BackgroundOptions): void {
  const alphaFor = (i: number) => {
    const d = colorDistance([data[i], data[i + 1], data[i + 2]], o.color);
    if (d <= o.tolerance) return 0;
    if (d >= o.tolerance + o.feather) return 1;
    return (d - o.tolerance) / Math.max(o.feather, 1);
  };
  if (o.scope === "all") {
    for (let i = 0; i < data.length; i += 4) data[i + 3] = Math.round(data[i + 3] * alphaFor(i));
    return;
  }
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const p = stack.pop()!;
    if (seen[p]) continue;
    seen[p] = 1;
    const i = p * 4;
    const a = alphaFor(i);
    if (a >= 1) continue;
    data[i + 3] = Math.round(data[i + 3] * a);
    if (a > 0) continue; // bord adouci : on ne propage qu'à travers le fond franc
    const x = p % w;
    const y = (p / w) | 0;
    if (x > 0) stack.push(p - 1);
    if (x < w - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - w);
    if (y < h - 1) stack.push(p + w);
  }
}

/** Cadre du contenu visible (pixels opaques et, fond conservé, distincts du fond), avec une marge. */
export function contentBounds(data: Uint8ClampedArray, w: number, h: number, background: Rgb | null, tolerance: number, pad = 8): Rect | null {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] <= 20) continue;
      if (background && colorDistance([data[i], data[i + 1], data[i + 2]], background) <= tolerance) continue;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  const x = Math.max(0, x0 - pad);
  const y = Math.max(0, y0 - pad);
  return { x, y, w: Math.min(w, x1 + pad + 1) - x, h: Math.min(h, y1 + pad + 1) - y };
}

export type CropHandle = "move" | "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";

/**
 * Nouveau cadre de recadrage pendant un glisser, avec les raccourcis de PowerPoint :
 * Maj garde les proportions, Ctrl recadre aussi le côté opposé (le cadre reste centré),
 * Ctrl+Maj les deux. `ratio` imposé (1:1, 16:9…) l'emporte sur Maj. Le cadre reste dans l'image.
 */
export function dragCrop(start: Rect, handle: CropHandle, dx: number, dy: number, mods: { shift: boolean; ctrl: boolean }, fixedRatio: number | null, bounds: { w: number; h: number }, min = 16): Rect {
  const { w: W, h: H } = bounds;
  if (handle === "move") {
    return { ...start, x: Math.max(0, Math.min(W - start.w, start.x + dx)), y: Math.max(0, Math.min(H - start.h, start.y + dy)) };
  }
  const hz = handle.includes("w") ? -1 : handle.includes("e") ? 1 : 0;
  const vt = handle.includes("n") ? -1 : handle.includes("s") ? 1 : 0;
  const k = mods.ctrl ? 2 : 1;
  let nw = start.w + hz * dx * k;
  let nh = start.h + vt * dy * k;
  const ratio = fixedRatio ?? (mods.shift ? start.w / start.h : null);
  if (ratio) {
    if (hz && vt) {
      if (Math.abs(nw / start.w) > Math.abs(nh / start.h)) nh = nw / ratio;
      else nw = nh * ratio;
    } else if (hz) nh = nw / ratio;
    else nw = nh * ratio;
  }
  nw = Math.max(min, nw);
  nh = Math.max(min, nh);
  let x: number;
  let y: number;
  if (mods.ctrl) {
    x = start.x + (start.w - nw) / 2;
    y = start.y + (start.h - nh) / 2;
  } else {
    x = hz === -1 ? start.x + start.w - nw : hz === 0 && ratio ? start.x + (start.w - nw) / 2 : start.x;
    y = vt === -1 ? start.y + start.h - nh : vt === 0 && ratio ? start.y + (start.h - nh) / 2 : start.y;
  }
  if (x < 0) {
    nw += x;
    x = 0;
  }
  if (y < 0) {
    nh += y;
    y = 0;
  }
  if (x + nw > W) nw = W - x;
  if (y + nh > H) nh = H - y;
  return { x, y, w: nw, h: nh };
}

/** Cadre recentré au ratio voulu, contenu dans l'image. */
export function fitRatio(r: Rect, ratio: number, bounds: { w: number; h: number }): Rect {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  let w = r.w;
  let h = w / ratio;
  if (h > bounds.h) {
    h = bounds.h * 0.9;
    w = h * ratio;
  }
  if (w > bounds.w) {
    w = bounds.w * 0.9;
    h = w / ratio;
  }
  return { x: Math.max(0, Math.min(bounds.w - w, cx - w / 2)), y: Math.max(0, Math.min(bounds.h - h, cy - h / 2)), w, h };
}

/* ─── Fichiers de palette ─── */

export type NamedColor = { name: string; rgb: Rgb };

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "color";

/** Variables CSS : `--brand-primary: #1F3A93;` */
export function paletteCss(colors: NamedColor[]): string {
  return `:root {\n${colors.map((c) => `  --brand-${slug(c.name)}: ${hex(c.rgb)};`).join("\n")}\n}\n`;
}

/** Jetons de design (format W3C Design Tokens, lisible tel quel). */
export function paletteJson(colors: NamedColor[], title: string): string {
  const tokens: Record<string, { $type: "color"; $value: string }> = {};
  for (const c of colors) tokens[slug(c.name)] = { $type: "color", $value: hex(c.rgb) };
  return `${JSON.stringify({ $description: title, brand: tokens }, null, 2)}\n`;
}

/** Palette GIMP / Inkscape / Krita (.gpl). */
export function paletteGpl(colors: NamedColor[], title: string): string {
  const lines = colors.map((c) => `${c.rgb.map((v) => String(v).padStart(3)).join(" ")}\t${c.name} ${hex(c.rgb)}`);
  return `GIMP Palette\nName: ${title.replace(/\s+/g, " ").trim()}\nColumns: ${Math.min(colors.length, 8) || 1}\n#\n${lines.join("\n")}\n`;
}

/** Adobe Swatch Exchange (.ase) : Illustrator, Photoshop, InDesign, Affinity. Couleurs RGB globales. */
export function paletteAse(colors: NamedColor[]): Uint8Array {
  const blocks = colors.map((c) => {
    const name = `${c.name} ${hex(c.rgb)}`;
    const nameLen = name.length + 1; // UTF-16 + terminateur
    const len = 2 + nameLen * 2 + 4 + 12 + 2;
    const buf = new DataView(new ArrayBuffer(6 + len));
    let o = 0;
    buf.setUint16(o, 0x0001);
    o += 2; // entrée de couleur
    buf.setUint32(o, len);
    o += 4;
    buf.setUint16(o, nameLen);
    o += 2;
    for (let i = 0; i < name.length; i++, o += 2) buf.setUint16(o, name.charCodeAt(i));
    buf.setUint16(o, 0);
    o += 2;
    for (const ch of "RGB ") buf.setUint8(o++, ch.charCodeAt(0));
    for (const v of c.rgb) {
      buf.setFloat32(o, v / 255);
      o += 4;
    }
    buf.setUint16(o, 0); // couleur globale
    return new Uint8Array(buf.buffer);
  });
  const head = new DataView(new ArrayBuffer(12));
  "ASEF".split("").forEach((ch, i) => head.setUint8(i, ch.charCodeAt(0)));
  head.setUint16(4, 1);
  head.setUint16(6, 0);
  head.setUint32(8, blocks.length);
  const out = new Uint8Array(12 + blocks.reduce((n, b) => n + b.length, 0));
  out.set(new Uint8Array(head.buffer), 0);
  let off = 12;
  for (const b of blocks) {
    out.set(b, off);
    off += b.length;
  }
  return out;
}
