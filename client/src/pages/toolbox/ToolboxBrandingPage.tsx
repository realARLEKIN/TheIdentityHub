import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Copy, Crop, Download, ImageUp, Pipette, RotateCcw, Scan, Undo2, X } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import {
  contentBounds,
  cornerColor,
  dragCrop,
  extractPalette,
  fitRatio,
  hex,
  paletteAse,
  paletteCss,
  paletteGpl,
  paletteJson,
  removeBackground,
  type CropHandle,
  type NamedColor,
  type PaletteColor,
  type Rect,
  type Rgb,
} from "@/lib/toolbox/branding";
import { cn } from "@/lib/utils";

/**
 * Générateur de charte : couleurs principales d'un logo, pipette avec loupe, suppression du fond,
 * recadrage façon PowerPoint (Maj, Ctrl), export du logo et de fichiers de palette.
 *
 * 100 % local, comme le reste de la Toolbox : l'image ne quitte jamais le navigateur. Seules les
 * couleurs prélevées sont gardées (localStorage), pour les retrouver à la visite suivante.
 */

const PICKED_KEY = "identityhub.toolbox.branding.picked";
const PICKED_MAX = 24;
/** Au-delà, l'image est réduite à l'ouverture : la suppression du fond reste instantanée. */
const MAX_SIDE = 3000;
const MAIN_NAMES = ["primary", "secondary", "accent"] as const;
const RATIOS = [
  { key: "free", value: null },
  { key: "1:1", value: 1 },
  { key: "16:9", value: 16 / 9 },
  { key: "4:3", value: 4 / 3 },
  { key: "original", value: -1 },
] as const;
const HANDLES: Exclude<CropHandle, "move">[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const HANDLE_POS: Record<Exclude<CropHandle, "move">, string> = {
  nw: "-left-1.5 -top-1.5 cursor-nwse-resize",
  n: "left-[calc(50%-6px)] -top-1.5 cursor-ns-resize",
  ne: "-right-1.5 -top-1.5 cursor-nesw-resize",
  e: "-right-1.5 top-[calc(50%-6px)] cursor-ew-resize",
  se: "-right-1.5 -bottom-1.5 cursor-nwse-resize",
  s: "left-[calc(50%-6px)] -bottom-1.5 cursor-ns-resize",
  sw: "-left-1.5 -bottom-1.5 cursor-nesw-resize",
  w: "-left-1.5 top-[calc(50%-6px)] cursor-ew-resize",
};
const CHECKER =
  "bg-[length:18px_18px] bg-[position:0_0,0_9px,9px_-9px,-9px_0] [background-image:linear-gradient(45deg,var(--color-muted)_25%,transparent_25%),linear-gradient(-45deg,var(--color-muted)_25%,transparent_25%),linear-gradient(45deg,transparent_75%,var(--color-muted)_75%),linear-gradient(-45deg,transparent_75%,var(--color-muted)_75%)]";

type ColorFormat = "hex" | "rgb" | "css";
type Tool = null | "pick" | "pickBg" | "crop";

const newCanvas = (w: number, h: number) => Object.assign(document.createElement("canvas"), { width: w, height: h });
const ctx2d = (c: HTMLCanvasElement) => c.getContext("2d", { willReadFrequently: true })!;
const cloneCanvas = (c: HTMLCanvasElement) => {
  const n = newCanvas(c.width, c.height);
  ctx2d(n).drawImage(c, 0, 0);
  return n;
};

function readPicked(): Rgb[] {
  try {
    const v = JSON.parse(localStorage.getItem(PICKED_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((c) => Array.isArray(c) && c.length === 3).slice(0, PICKED_MAX) : [];
  } catch {
    return [];
  }
}
function savePicked(colors: Rgb[]) {
  try {
    localStorage.setItem(PICKED_KEY, JSON.stringify(colors));
  } catch {
    /* stockage indisponible : la liste vit le temps de la page */
  }
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Logo d'exemple dessiné à l'ouverture : l'outil montre tout de suite ce qu'il fait. */
function sampleLogo(): HTMLCanvasElement {
  const c = newCanvas(640, 300);
  const x = ctx2d(c);
  x.fillStyle = "#ffffff";
  x.fillRect(0, 0, 640, 300);
  x.fillStyle = "#1F3A93";
  x.beginPath();
  x.roundRect(60, 70, 160, 160, 34);
  x.fill();
  x.fillStyle = "#F28C28";
  x.beginPath();
  x.arc(168, 120, 42, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = "#ffffff";
  x.beginPath();
  x.arc(168, 120, 16, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = "#2E2E38";
  x.font = "700 92px system-ui, sans-serif";
  x.textBaseline = "middle";
  x.fillText("acme", 250, 145);
  x.fillStyle = "#F28C28";
  x.fillRect(254, 205, 120, 10);
  return c;
}

export function ToolboxBrandingPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.toolbox"), href: "/toolbox" }, { label: t("toolbox.branding.title") }]);

  const viewRef = useRef<HTMLCanvasElement>(null);
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const workRef = useRef<HTMLCanvasElement>(newCanvas(1, 1));
  const originalRef = useRef<HTMLCanvasElement | null>(null);
  const historyRef = useRef<HTMLCanvasElement[]>([]);
  const [version, setVersion] = useState(0);
  const [fileName, setFileName] = useState("logo");
  const [isSample, setIsSample] = useState(true);
  const [dragOver, setDragOver] = useState(false);

  const [tool, setTool] = useState<Tool>(null);
  const [bgRemove, setBgRemove] = useState(false);
  const [bgColor, setBgColor] = useState<Rgb>([255, 255, 255]);
  const [tolerance, setTolerance] = useState(38);
  const [feather, setFeather] = useState(18);
  const [scope, setScope] = useState<"edges" | "all">("edges");
  const [palette, setPalette] = useState<PaletteColor[]>([]);
  const [picked, setPicked] = useState<Rgb[]>(readPicked);
  const [format, setFormat] = useState<ColorFormat>("hex");
  const [outFormat, setOutFormat] = useState<"png" | "webp" | "jpeg">("png");
  const [outScale, setOutScale] = useState(1);

  const setBase = useCallback((c: HTMLCanvasElement, pushHistory: boolean) => {
    if (pushHistory && baseRef.current) {
      historyRef.current.push(cloneCanvas(baseRef.current));
      if (historyRef.current.length > 20) historyRef.current.shift();
    }
    baseRef.current = c;
    setBgColor(cornerColor(ctx2d(c).getImageData(0, 0, c.width, c.height).data, c.width, c.height));
    setVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    const s = sampleLogo();
    originalRef.current = cloneCanvas(s);
    setBase(s, false);
  }, [setBase]);

  // Image affichée = image de base (après recadrages) + suppression du fond éventuelle.
  useEffect(() => {
    const base = baseRef.current;
    const view = viewRef.current;
    if (!base || !view) return;
    const work = newCanvas(base.width, base.height);
    const w = ctx2d(work);
    w.drawImage(base, 0, 0);
    const img = w.getImageData(0, 0, work.width, work.height);
    if (bgRemove) {
      removeBackground(img.data, work.width, work.height, { color: bgColor, tolerance, feather, scope });
      w.putImageData(img, 0, 0);
    }
    workRef.current = work;
    view.width = work.width;
    view.height = work.height;
    const v = ctx2d(view);
    v.clearRect(0, 0, view.width, view.height);
    v.drawImage(work, 0, 0);
    setPalette(extractPalette(img.data, work.width, work.height, bgRemove ? null : bgColor));
  }, [version, bgRemove, bgColor, tolerance, feather, scope]);

  useEffect(() => savePicked(picked), [picked]);

  /* ── Ouverture d'une image ── */
  const loadFile = useCallback(
    (file: File | undefined) => {
      if (!file) return;
      if (!file.type.startsWith("image/")) {
        toast.error(t("toolbox.branding.notAnImage"));
        return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const nw = img.naturalWidth || 800;
        const nh = img.naturalHeight || 800;
        const k = Math.min(1, MAX_SIDE / Math.max(nw, nh));
        const c = newCanvas(Math.round(nw * k), Math.round(nh * k));
        ctx2d(c).drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        originalRef.current = cloneCanvas(c);
        historyRef.current = [];
        setFileName(file.name.replace(/\.[^.]+$/, "") || "logo");
        setIsSample(false);
        setBgRemove(false);
        setTool(null);
        setBase(c, false);
        if (k < 1) toast.info(t("toolbox.branding.resized", { size: MAX_SIDE }));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        toast.error(t("toolbox.branding.unreadable"));
      };
      img.src = url;
    },
    [setBase, t]
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (f) loadFile(f);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [loadFile]);

  /* ── Copie ── */
  const formatColor = useCallback((c: Rgb, name: string) => (format === "rgb" ? `rgb(${c.join(", ")})` : format === "css" ? `--brand-${name}: ${hex(c)};` : hex(c)), [format]);
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("toolbox.branding.copied", { value: text.length > 48 ? "" : text }));
    } catch {
      toast.error(t("toolbox.output.copyFailed"));
    }
  }

  /* ── Pipette et loupe ── */
  const loupeRef = useRef<HTMLCanvasElement>(null);
  const [loupe, setLoupe] = useState<{ x: number; y: number; color: Rgb | null } | null>(null);
  const imgPoint = (e: React.PointerEvent | React.MouseEvent) => {
    const view = viewRef.current!;
    const r = view.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(view.width - 1, Math.floor(((e.clientX - r.left) / r.width) * view.width))),
      y: Math.max(0, Math.min(view.height - 1, Math.floor(((e.clientY - r.top) / r.height) * view.height))),
    };
  };
  const sourceFor = () => (tool === "pickBg" ? baseRef.current! : workRef.current);
  function pixelAt(x: number, y: number): Rgb | null {
    const d = ctx2d(sourceFor()).getImageData(x, y, 1, 1).data;
    return d[3] < 10 ? null : [d[0], d[1], d[2]];
  }
  function onMove(e: React.PointerEvent) {
    if (tool !== "pick" && tool !== "pickBg") return;
    const { x, y } = imgPoint(e);
    const l = loupeRef.current;
    if (l) {
      const g = l.getContext("2d")!;
      const N = 11;
      const S = l.width / N;
      g.imageSmoothingEnabled = false;
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        g.fillStyle = (i + j) % 2 ? "#e5e7eb" : "#ffffff";
        g.fillRect(i * S, j * S, S, S);
      }
      g.drawImage(sourceFor(), x - 5, y - 5, N, N, 0, 0, N * S, N * S);
      g.strokeStyle = "rgba(0,0,0,.08)";
      for (let k = 1; k < N; k++) {
        g.beginPath();
        g.moveTo(k * S, 0);
        g.lineTo(k * S, l.height);
        g.moveTo(0, k * S);
        g.lineTo(l.width, k * S);
        g.stroke();
      }
      g.lineWidth = 2;
      g.strokeStyle = "#111";
      g.strokeRect(5 * S, 5 * S, S, S);
      g.strokeStyle = "#fff";
      g.strokeRect(5 * S - 2, 5 * S - 2, S + 4, S + 4);
      g.lineWidth = 1;
    }
    let lx = e.clientX + 22;
    let ly = e.clientY + 22;
    if (lx + 150 > window.innerWidth) lx = e.clientX - 160;
    if (ly + 175 > window.innerHeight) ly = e.clientY - 185;
    setLoupe({ x: lx, y: ly, color: pixelAt(x, y) });
  }
  function onClick(e: React.MouseEvent) {
    if (tool !== "pick" && tool !== "pickBg") return;
    const { x, y } = imgPoint(e);
    const c = pixelAt(x, y);
    if (!c) {
      toast.info(t("toolbox.branding.transparentPixel"));
      return;
    }
    if (tool === "pickBg") {
      setBgColor(c);
      setBgRemove(true);
      setTool(null);
      setLoupe(null);
      toast.success(t("toolbox.branding.bgSet", { value: hex(c) }));
      return;
    }
    setPicked((p) => (p.some((x) => hex(x) === hex(c)) ? p : [...p, c].slice(-PICKED_MAX)));
    void copy(hex(c));
  }

  /* ── Recadrage ── */
  const [crop, setCrop] = useState<Rect | null>(null);
  const [ratioKey, setRatioKey] = useState<(typeof RATIOS)[number]["key"]>("free");
  const [mods, setMods] = useState({ shift: false, ctrl: false });
  const dragRef = useRef<{ handle: CropHandle; sx: number; sy: number; start: Rect } | null>(null);
  const [, forceLayout] = useState(0);
  const fixedRatio = () => {
    const r = RATIOS.find((x) => x.key === ratioKey)!.value;
    const base = baseRef.current;
    return r === -1 && base ? base.width / base.height : r;
  };
  useEffect(() => {
    if (tool !== "crop") {
      setCrop(null);
      return;
    }
    const b = baseRef.current!;
    setCrop({ x: b.width * 0.08, y: b.height * 0.08, w: b.width * 0.84, h: b.height * 0.84 });
  }, [tool]);
  useEffect(() => {
    const r = fixedRatio();
    if (r && crop && baseRef.current) setCrop(fitRatio(crop, r, { w: baseRef.current.width, h: baseRef.current.height }));
  }, [ratioKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onResize = () => forceLayout((n) => n + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const displayScale = () => {
    const v = viewRef.current;
    return v ? v.getBoundingClientRect().width / v.width || 1 : 1;
  };
  function onCropDown(e: React.PointerEvent, handle: CropHandle) {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { handle, sx: e.clientX, sy: e.clientY, start: crop! };
  }
  function onCropMove(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d || !baseRef.current) return;
    const s = displayScale();
    const m = { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
    setMods(m);
    setCrop(dragCrop(d.start, d.handle, (e.clientX - d.sx) / s, (e.clientY - d.sy) / s, m, fixedRatio(), { w: baseRef.current.width, h: baseRef.current.height }));
  }
  function cropTo(r: Rect) {
    const base = baseRef.current!;
    const c = newCanvas(Math.max(1, Math.round(r.w)), Math.max(1, Math.round(r.h)));
    ctx2d(c).drawImage(base, Math.round(r.x), Math.round(r.y), c.width, c.height, 0, 0, c.width, c.height);
    setBase(c, true);
  }
  function applyCrop() {
    if (!crop) return;
    const r = crop;
    setTool(null);
    cropTo(r);
    toast.success(t("toolbox.branding.cropped"));
  }
  function trim() {
    const w = workRef.current;
    const b = contentBounds(ctx2d(w).getImageData(0, 0, w.width, w.height).data, w.width, w.height, bgRemove ? null : bgColor, tolerance);
    if (!b) {
      toast.info(t("toolbox.branding.nothingToTrim"));
      return;
    }
    cropTo(b);
    toast.success(t("toolbox.branding.trimmed"));
  }
  function undo() {
    const prev = historyRef.current.pop();
    if (!prev) {
      toast.info(t("toolbox.branding.nothingToUndo"));
      return;
    }
    setBase(prev, false);
  }
  function reset() {
    if (!originalRef.current) return;
    historyRef.current = [];
    setBgRemove(false);
    setTool(null);
    setBase(cloneCanvas(originalRef.current), false);
  }

  // Raccourcis : I pipette, C recadrer, Entrée appliquer, Échap annuler, Ctrl+Z annuler.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable=true]")) return;
      if (e.type === "keyup") {
        if (e.key === "Shift" || e.key === "Control" || e.key === "Meta") setMods({ shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey });
        return;
      }
      if (e.key === "Shift" || e.key === "Control" || e.key === "Meta") setMods({ shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey });
      else if (e.key === "Enter" && tool === "crop") applyCrop();
      else if (e.key === "Escape" && tool) {
        setTool(null);
        setLoupe(null);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "i") setTool((x) => (x === "pick" ? null : "pick"));
      else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "c") setTool((x) => (x === "crop" ? null : "crop"));
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    };
  });

  /* ── Exports ── */
  const named: NamedColor[] = useMemo(
    () => [
      ...palette.map((p, i) => ({ name: t(`toolbox.branding.names.${MAIN_NAMES[i]}`), rgb: p.rgb })),
      ...picked.map((c, i) => ({ name: t("toolbox.branding.names.picked", { n: i + 1 }), rgb: c })),
    ],
    [palette, picked, t]
  );
  function downloadLogo() {
    const w = workRef.current;
    const c = newCanvas(Math.max(1, Math.round(w.width * outScale)), Math.max(1, Math.round(w.height * outScale)));
    const g = ctx2d(c);
    if (outFormat === "jpeg") {
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, c.width, c.height);
    }
    g.imageSmoothingQuality = "high";
    g.drawImage(w, 0, 0, c.width, c.height);
    c.toBlob((blob) => blob && download(blob, `${fileName}-branding.${outFormat === "jpeg" ? "jpg" : outFormat}`), `image/${outFormat}`, 0.92);
  }
  function downloadPalette(kind: "css" | "json" | "gpl" | "ase") {
    const title = `${fileName} — ${t("toolbox.branding.title")}`;
    const blob =
      kind === "ase"
        ? new Blob([paletteAse(named) as BlobPart], { type: "application/octet-stream" })
        : new Blob([kind === "css" ? paletteCss(named) : kind === "json" ? paletteJson(named, title) : paletteGpl(named, title)], { type: "text/plain;charset=utf-8" });
    download(blob, `${fileName}-palette.${kind === "json" ? "tokens.json" : kind}`);
  }

  const base = baseRef.current;
  const s = displayScale();
  const picking = tool === "pick" || tool === "pickBg";

  return (
    <div className="space-y-4">
      <PageHeader title={t("toolbox.branding.title")} description={t("toolbox.branding.description")} />

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section className="min-w-0 overflow-hidden rounded-lg border bg-card">
          <div className="flex flex-wrap items-center gap-1.5 border-b p-2" role="toolbar" aria-label={t("toolbox.branding.tools")}>
            <Button size="sm" variant={tool === "pick" ? "secondary" : "outline"} aria-pressed={tool === "pick"} onClick={() => setTool(tool === "pick" ? null : "pick")} title={`${t("toolbox.branding.pick")} (I)`}>
              <Pipette /> {t("toolbox.branding.pick")}
            </Button>
            <Button size="sm" variant={tool === "crop" ? "secondary" : "outline"} aria-pressed={tool === "crop"} onClick={() => setTool(tool === "crop" ? null : "crop")} title={`${t("toolbox.branding.crop")} (C)`}>
              <Crop /> {t("toolbox.branding.crop")}
            </Button>
            <Button size="sm" variant="outline" onClick={trim}>
              <Scan /> {t("toolbox.branding.trim")}
            </Button>
            <span className="mx-1 h-6 w-px bg-border" />
            <Button size="sm" variant="outline" onClick={undo} title={`${t("toolbox.branding.undo")} (Ctrl+Z)`}>
              <Undo2 /> {t("toolbox.branding.undo")}
            </Button>
            <Button size="sm" variant="outline" onClick={reset}>
              <RotateCcw /> {t("toolbox.branding.reset")}
            </Button>
            <span className="flex-1" />
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-sm hover:bg-muted">
              <ImageUp className="size-4" /> {t("toolbox.branding.open")}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => loadFile(e.target.files?.[0])} />
            </label>
          </div>

          <div
            className={cn("relative grid min-h-[420px] place-items-center overflow-hidden p-6 select-none", CHECKER, dragOver && "outline-2 -outline-offset-8 outline-primary outline-dashed")}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              loadFile(e.dataTransfer.files[0]);
            }}
          >
            <div className="relative leading-none">
              <canvas
                ref={viewRef}
                className={cn("block max-h-[480px] max-w-full", picking && "cursor-crosshair")}
                onPointerMove={onMove}
                onPointerLeave={() => setLoupe(null)}
                onClick={onClick}
                aria-label={t("toolbox.branding.preview")}
              />
              {crop && base && (
                <div
                  className="absolute cursor-move touch-none border-[1.5px] border-white shadow-[0_0_0_9999px_rgb(0_0_0/45%),0_0_0_1px_rgb(0_0_0/50%)]"
                  style={{ left: crop.x * s, top: crop.y * s, width: crop.w * s, height: crop.h * s }}
                  onPointerDown={(e) => onCropDown(e, "move")}
                  onPointerMove={onCropMove}
                  onPointerUp={() => (dragRef.current = null)}
                >
                  <div className="pointer-events-none absolute inset-y-0 left-1/3 right-1/3 border-x border-white/50" />
                  <div className="pointer-events-none absolute inset-x-0 top-1/3 bottom-1/3 border-y border-white/50" />
                  {HANDLES.map((h) => (
                    <span
                      key={h}
                      className={cn("absolute size-3 rounded-[2px] border border-black/50 bg-white", HANDLE_POS[h])}
                      onPointerDown={(e) => onCropDown(e, h)}
                      onPointerMove={onCropMove}
                      onPointerUp={() => (dragRef.current = null)}
                    />
                  ))}
                </div>
              )}
            </div>
            <p className="absolute inset-x-3 bottom-2 text-center text-xs text-muted-foreground">
              {isSample ? t("toolbox.branding.sampleHint") : t("toolbox.branding.dropHint")} · {base ? `${base.width} × ${base.height} px` : ""}
            </p>
          </div>

          {tool === "crop" && crop && (
            <div className="flex flex-wrap items-center gap-2 border-t bg-muted/40 px-3 py-2">
              <span className="font-mono text-xs">
                {Math.round(crop.w)} × {Math.round(crop.h)} px
              </span>
              <div className="inline-flex overflow-hidden rounded-md border" role="group" aria-label={t("toolbox.branding.ratio")}>
                {RATIOS.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    aria-pressed={ratioKey === r.key}
                    onClick={() => setRatioKey(r.key)}
                    className={cn("px-2.5 py-1 text-xs", ratioKey === r.key ? "bg-primary/10 font-medium text-primary" : "bg-card text-muted-foreground hover:bg-muted")}
                  >
                    {r.key === "free" || r.key === "original" ? t(`toolbox.branding.ratios.${r.key}`) : r.key}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-muted-foreground" aria-live="polite">
                <span className={cn(mods.shift && "font-medium text-primary")}>
                  <kbd className="rounded border px-1 font-mono">Shift</kbd> {t("toolbox.branding.modShift")}
                </span>
                <span className={cn(mods.ctrl && "font-medium text-primary")}>
                  <kbd className="rounded border px-1 font-mono">Ctrl</kbd> {t("toolbox.branding.modCtrl")}
                </span>
                <span>
                  <kbd className="rounded border px-1 font-mono">Ctrl</kbd>+<kbd className="rounded border px-1 font-mono">Shift</kbd> {t("toolbox.branding.modBoth")}
                </span>
              </div>
              <span className="flex-1" />
              <Button size="sm" variant="outline" onClick={() => setTool(null)}>
                {t("common.cancel")}
              </Button>
              <Button size="sm" onClick={applyCrop}>
                {t("toolbox.branding.applyCrop")}
              </Button>
            </div>
          )}
        </section>

        <aside className="grid gap-4">
          <Panel
            title={t("toolbox.branding.mainColors")}
            action={
              palette.length > 0 && (
                <Button size="sm" variant="outline" onClick={() => copy(palette.map((p, i) => formatColor(p.rgb, MAIN_NAMES[i])).join(format === "css" ? "\n" : ", "))}>
                  <Copy /> {t("toolbox.branding.copyAll")}
                </Button>
              )
            }
          >
            <div className="flex h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              {palette.map((p) => (
                <span key={hex(p.rgb)} style={{ width: `${p.share * 100}%`, background: hex(p.rgb) }} />
              ))}
            </div>
            {palette.length ? (
              <ul className="grid gap-2.5">
                {palette.map((p, i) => (
                  <li key={hex(p.rgb)} className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-2.5">
                    <span className="size-11 rounded-lg border border-black/10" style={{ background: hex(p.rgb) }} />
                    <div className="min-w-0">
                      <div className="font-mono text-sm font-medium">{hex(p.rgb)}</div>
                      <div className="truncate font-mono text-[11px] text-muted-foreground">
                        rgb({p.rgb.join(", ")}) · {Math.round(p.share * 100)}% · {t(`toolbox.branding.names.${MAIN_NAMES[i]}`)}
                      </div>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => copy(formatColor(p.rgb, MAIN_NAMES[i]))} aria-label={t("toolbox.branding.copyColor", { value: hex(p.rgb) })}>
                      <Copy />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{t("toolbox.branding.noColor")}</p>
            )}
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              {t("toolbox.branding.copyAs")}
              <select id="branding-format" className="h-7 rounded-md border bg-background px-1.5 text-xs text-foreground" value={format} onChange={(e) => setFormat(e.target.value as ColorFormat)}>
                <option value="hex">HEX · #1F3A93</option>
                <option value="rgb">RGB · rgb(31, 58, 147)</option>
                <option value="css">{t("toolbox.branding.cssVariables")}</option>
              </select>
            </label>
            <p className="text-xs text-muted-foreground">{t("toolbox.branding.mainHint")}</p>
          </Panel>

          <Panel
            title={t("toolbox.branding.picked")}
            action={
              picked.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => setPicked([])}>
                  {t("toolbox.branding.clear")}
                </Button>
              )
            }
          >
            {picked.length ? (
              <div className="flex flex-wrap gap-1.5">
                {picked.map((c, i) => (
                  <span key={hex(c)} className="inline-flex items-center gap-1.5 rounded-md border py-0.5 pr-1 pl-0.5 font-mono text-xs">
                    <span className="size-5 rounded border border-black/10" style={{ background: hex(c) }} />
                    {hex(c)}
                    <button type="button" className="rounded p-0.5 text-muted-foreground hover:text-foreground" onClick={() => copy(formatColor(c, `picked-${i + 1}`))} aria-label={t("toolbox.branding.copyColor", { value: hex(c) })}>
                      <Copy className="size-3" />
                    </button>
                    <button type="button" className="rounded p-0.5 text-muted-foreground hover:text-foreground" onClick={() => setPicked((p) => p.filter((_, k) => k !== i))} aria-label={t("toolbox.branding.removeColor", { value: hex(c) })}>
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">{t("toolbox.branding.pickedHint")}</p>
            )}
          </Panel>

          <Panel
            title={t("toolbox.branding.background")}
            action={
              <div className="inline-flex overflow-hidden rounded-md border" role="group">
                {([false, true] as const).map((v) => (
                  <button
                    key={String(v)}
                    type="button"
                    aria-pressed={bgRemove === v}
                    onClick={() => setBgRemove(v)}
                    className={cn("px-2.5 py-1 text-xs", bgRemove === v ? "bg-primary/10 font-medium text-primary" : "bg-card text-muted-foreground hover:bg-muted")}
                  >
                    {t(v ? "toolbox.branding.bgRemove" : "toolbox.branding.bgKeep")}
                  </button>
                ))}
              </div>
            }
          >
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted-foreground">{t("toolbox.branding.bgColor")}</span>
              <span className="size-5 rounded border border-black/15" style={{ background: hex(bgColor) }} />
              <span className="font-mono">{hex(bgColor)}</span>
              <Button size="sm" variant="outline" className="h-7" aria-pressed={tool === "pickBg"} onClick={() => setTool(tool === "pickBg" ? null : "pickBg")}>
                <Pipette /> {t("toolbox.branding.bgPick")}
              </Button>
            </div>
            <Range id="branding-tolerance" label={t("toolbox.branding.tolerance")} value={tolerance} max={120} onChange={setTolerance} />
            <Range id="branding-feather" label={t("toolbox.branding.feather")} value={feather} max={60} onChange={setFeather} />
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted-foreground">{t("toolbox.branding.scope")}</span>
              <div className="inline-flex overflow-hidden rounded-md border" role="group">
                {(["edges", "all"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={scope === v}
                    onClick={() => setScope(v)}
                    className={cn("px-2.5 py-1", scope === v ? "bg-primary/10 font-medium text-primary" : "bg-card text-muted-foreground hover:bg-muted")}
                  >
                    {t(`toolbox.branding.scopes.${v}`)}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">{t("toolbox.branding.scopeHint")}</p>
          </Panel>

          <Panel title={t("toolbox.branding.export")} action={<span className="text-xs text-muted-foreground">{base ? `${Math.round(base.width * outScale)} × ${Math.round(base.height * outScale)} px` : ""}</span>}>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select id="branding-out-format" aria-label={t("toolbox.branding.imageFormat")} className="h-8 rounded-md border bg-background px-1.5" value={outFormat} onChange={(e) => setOutFormat(e.target.value as typeof outFormat)}>
                <option value="png">{t("toolbox.branding.formats.png")}</option>
                <option value="webp">WebP</option>
                <option value="jpeg">{t("toolbox.branding.formats.jpeg")}</option>
              </select>
              <select id="branding-out-scale" aria-label={t("toolbox.branding.imageSize")} className="h-8 rounded-md border bg-background px-1.5" value={outScale} onChange={(e) => setOutScale(Number(e.target.value))}>
                <option value={0.5}>½×</option>
                <option value={1}>1×</option>
                <option value={2}>2×</option>
              </select>
              <Button size="sm" onClick={downloadLogo}>
                <Download /> {t("toolbox.branding.downloadLogo")}
              </Button>
            </div>
            <div className="space-y-1.5 border-t pt-2.5">
              <p className="text-xs font-medium">{t("toolbox.branding.paletteFiles", { count: named.length })}</p>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["css", "CSS"],
                    ["json", "JSON"],
                    ["gpl", "GIMP .gpl"],
                    ["ase", "Adobe .ase"],
                  ] as const
                ).map(([k, label]) => (
                  <Button key={k} size="sm" variant="outline" disabled={!named.length} onClick={() => downloadPalette(k)} title={t(`toolbox.branding.paletteHelp.${k}`)}>
                    <Download /> {label}
                  </Button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{t("toolbox.branding.paletteHint")}</p>
            </div>
          </Panel>
        </aside>
      </div>

      {picking && (
        <div className="pointer-events-none fixed z-50 grid justify-items-center gap-1" hidden={!loupe} style={{ left: loupe?.x ?? 0, top: loupe?.y ?? 0 }}>
          <canvas ref={loupeRef} width={132} height={132} className="size-[132px] rounded-full border-[3px] border-background shadow-lg ring-1 ring-border [image-rendering:pixelated]" />
          <span className="flex items-center gap-1.5 rounded-md border bg-background px-1.5 font-mono text-xs">
            <span className="size-2.5 rounded-sm border border-black/15" style={{ background: loupe?.color ? hex(loupe.color) : "transparent" }} />
            {loupe?.color ? hex(loupe.color) : t("toolbox.branding.transparent")}
          </span>
        </div>
      )}
    </div>
  );
}

function Panel({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </header>
      <div className="grid gap-2.5 p-3">{children}</div>
    </section>
  );
}

function Range({ id, label, value, max, onChange }: { id: string; label: string; value: number; max: number; onChange: (v: number) => void }) {
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-xs">
      <span className="w-20 shrink-0 text-muted-foreground">{label}</span>
      <input id={id} type="range" min={0} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 flex-1 accent-primary" />
      <span className="w-7 text-right font-mono tabular-nums">{value}</span>
    </label>
  );
}
