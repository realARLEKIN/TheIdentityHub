import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, ChevronsLeft, ChevronsRight, CircleQuestionMark, ListChevronsDownUp, ListChevronsUpDown, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { IscIdentityModel } from "@/lib/visualizers";
import { cn } from "@/lib/utils";
import { MECH_COLOR } from "./lineage";
import { activeFilterCount, NO_FILTERS, type ModelFilters } from "./modelFilters";

/**
 * Briques de mise en page du visualiseur « sur un écran » : panneau latéral repliable (seul son
 * contenu défile), sections repliables, boutons Filtres et Légende de la ligne d'onglets.
 */

function readOpen(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === "1";
  } catch {
    return fallback;
  }
}

/** Panneau latéral : se replie en un bandeau étroit pour rendre la largeur au canevas ou au tableau. */
export function SidePanel({
  id,
  title,
  railLabel,
  width = 360,
  children,
  expandable = true,
}: {
  /** Mémorise l'état ouvert / replié sur ce poste. */
  id: string;
  title: React.ReactNode;
  railLabel: string;
  width?: number;
  children: React.ReactNode;
  /** Boutons « tout déplier / tout replier » pour les sections du panneau. */
  expandable?: boolean;
}) {
  const { t } = useTranslation();
  const key = `identityhub.visualizer.panel.${id}`;
  const [open, setOpenState] = useState(() => readOpen(key, true));
  const bodyRef = useRef<HTMLDivElement>(null);
  const setOpen = (v: boolean) => {
    setOpenState(v);
    try {
      localStorage.setItem(key, v ? "1" : "0");
    } catch {
      /* sans importance */
    }
  };
  const all = (v: boolean) => bodyRef.current?.querySelectorAll("details").forEach((d) => (d.open = v));

  if (!open) {
    return (
      <aside className="flex w-10 shrink-0 flex-col items-center gap-2 rounded-lg border bg-card py-2" aria-label={railLabel}>
        <Button variant="ghost" size="icon-sm" onClick={() => setOpen(true)} title={t("visualizer.isc.layout.openPanel")} aria-label={t("visualizer.isc.layout.openPanel")}>
          <ChevronsLeft />
        </Button>
        <span className="rotate-180 text-xs text-muted-foreground [writing-mode:vertical-rl]">{railLabel}</span>
      </aside>
    );
  }
  return (
    <aside className="flex min-h-0 shrink-0 flex-col overflow-hidden rounded-lg border bg-card max-lg:w-full!" style={{ width }} aria-label={railLabel}>
      <header className="flex shrink-0 items-center gap-1 border-b px-2 py-1.5">
        <Button variant="ghost" size="icon-sm" onClick={() => setOpen(false)} title={t("visualizer.isc.layout.closePanel")} aria-label={t("visualizer.isc.layout.closePanel")}>
          <ChevronsRight />
        </Button>
        <div className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</div>
        {expandable && (
          <>
            <Button variant="ghost" size="icon-sm" onClick={() => all(true)} title={t("visualizer.isc.layout.expandAll")} aria-label={t("visualizer.isc.layout.expandAll")}>
              <ListChevronsUpDown />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => all(false)} title={t("visualizer.isc.layout.collapseAll")} aria-label={t("visualizer.isc.layout.collapseAll")}>
              <ListChevronsDownUp />
            </Button>
          </>
        )}
      </header>
      <div ref={bodyRef} className="min-h-0 flex-1 overflow-auto">
        {children}
      </div>
    </aside>
  );
}

/** Section repliable d'un panneau : titre collant pendant le défilement, compteur à droite. */
export function Fold({
  title,
  count,
  warn,
  defaultOpen = true,
  answer,
  children,
}: {
  title: React.ReactNode;
  count?: React.ReactNode;
  warn?: boolean;
  defaultOpen?: boolean;
  /** Section qui répond à une question de la recherche (« où » → aval, « comment » → amont). */
  answer?: "up" | "down";
  children: React.ReactNode;
}) {
  return (
    <details open={defaultOpen} data-answer={answer} className="group/fold scroll-mt-2 border-b last:border-b-0">
      <summary className="sticky top-0 z-10 flex cursor-pointer list-none items-center gap-1.5 bg-card px-3 py-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="size-3.5 shrink-0 transition-transform group-open/fold:rotate-90" />
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {count !== undefined && (
          <span className={cn("rounded-full bg-muted px-1.5 font-mono text-[11px] font-medium tracking-normal normal-case", warn && "text-amber-600 dark:text-amber-400")}>{count}</span>
        )}
      </summary>
      <div className="space-y-2 px-3 pb-3">{children}</div>
    </details>
  );
}

/** Sous-bloc repliable (un profil, une cible, un groupe de contrôles). */
export function SubFold({ title, meta, defaultOpen = false, children }: { title: React.ReactNode; meta?: React.ReactNode; defaultOpen?: boolean; children: React.ReactNode }) {
  return (
    <details open={defaultOpen} className="group/sub rounded-md border">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2 py-1.5 text-xs font-semibold [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open/sub:rotate-90" />
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {meta !== undefined && <span className="shrink-0 font-normal text-muted-foreground">{meta}</span>}
      </summary>
      <div className="space-y-1.5 px-2 pb-2">{children}</div>
    </details>
  );
}

/** Bouton « Filtres » : sources, cibles, filtres d'attributs — partagés par le Flux et la Matrice. */
export function FiltersButton({ model, value, onChange, flow }: { model: IscIdentityModel; value: ModelFilters; onChange: (f: ModelFilters) => void; flow: boolean }) {
  const { t } = useTranslation();
  const n = activeFilterCount(value);
  const sources = model.nodes.filter((x) => x.kind === "source");
  const targets = model.nodes.filter((x) => x.kind === "target");
  const hidden = new Set(value.hiddenNodes);
  const toggleNode = (id: string) => onChange({ ...value, hiddenNodes: hidden.has(id) ? value.hiddenNodes.filter((x) => x !== id) : [...value.hiddenNodes, id] });
  const showAll = (ids: string[]) => onChange({ ...value, hiddenNodes: value.hiddenNodes.filter((x) => !ids.includes(x)) });
  // « Aucune » (issue #4) : tout décocher d'un clic, pour n'en recocher ensuite qu'une ou deux.
  const hideAll = (ids: string[]) => onChange({ ...value, hiddenNodes: [...new Set([...value.hiddenNodes, ...ids])] });
  const flag = (k: "onlyChecks" | "hideUnmapped" | "hideNeverProvisioned" | "collapseLogic") => (
    <label className="flex items-center gap-2 py-0.5 text-sm">
      <input type="checkbox" className="accent-primary" checked={value[k]} onChange={(e) => onChange({ ...value, [k]: e.target.checked })} />
      {t(`visualizer.isc.filters.${k}`)}
    </label>
  );
  const linkBtn = "rounded-sm text-xs text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40";
  const list = (title: string, nodes: typeof sources) => {
    const ids = nodes.map((x) => x.id);
    const shown = ids.filter((id) => !hidden.has(id)).length;
    return (
    <div>
      <div className="mb-1 flex items-center gap-2">
        <span className="flex-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          {title} <span className="font-normal tracking-normal normal-case">· {t("visualizer.isc.filters.shown", { shown, total: ids.length })}</span>
        </span>
        <button type="button" className={linkBtn} disabled={shown === ids.length} onClick={() => showAll(ids)} aria-label={t("visualizer.isc.filters.allOf", { list: title })}>
          {t("visualizer.isc.filters.all")}
        </button>
        <span aria-hidden className="text-xs text-muted-foreground">·</span>
        <button type="button" className={linkBtn} disabled={shown === 0} onClick={() => hideAll(ids)} aria-label={t("visualizer.isc.filters.noneOf", { list: title })}>
          {t("visualizer.isc.filters.none")}
        </button>
      </div>
      <div className="max-h-40 overflow-auto">
        {nodes.map((x) => (
          <label key={x.id} className="flex items-center gap-2 py-0.5 text-sm">
            <input type="checkbox" className="accent-primary" checked={!hidden.has(x.id)} onChange={() => toggleNode(x.id)} />
            <span className="truncate">{x.title}</span>
          </label>
        ))}
      </div>
    </div>
    );
  };
  return (
    <Popover>
      <PopoverTrigger render={<Button variant={n ? "secondary" : "outline"} size="sm" />}>
        <SlidersHorizontal /> {t("visualizer.isc.filters.button")}
        {n > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">{n}</span>}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-3">
        {list(t("visualizer.isc.filters.sources"), sources)}
        {list(t("visualizer.isc.filters.targets"), targets)}
        <div>
          <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{t("visualizer.isc.filters.attributes")}</span>
          {flag("onlyChecks")}
          {flag("hideUnmapped")}
          {flag("hideNeverProvisioned")}
          {flow && flag("collapseLogic")}
        </div>
        <div className="flex items-center justify-between border-t pt-2 text-xs">
          <button type="button" className="text-primary hover:underline disabled:opacity-50" disabled={!n} onClick={() => onChange(NO_FILTERS)}>
            {t("visualizer.isc.filters.reset")}
          </button>
          <span className="text-muted-foreground">{t("visualizer.isc.filters.remembered")}</span>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Line({ dash, color, label }: { dash?: string; color: string; label: string }) {
  return (
    <span className="flex items-center gap-2">
      <svg width="28" height="6" aria-hidden="true">
        <line x1="0" y1="3" x2="28" y2="3" stroke={color} strokeWidth="2" strokeDasharray={dash} />
      </svg>
      {label}
    </span>
  );
}

/** Légende du flux, rangée dans un bouton pour libérer la ligne d'onglets. */
export function LegendButton() {
  const { t } = useTranslation();
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" size="sm" />}>
        <CircleQuestionMark /> {t("visualizer.isc.layout.legend")}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-1.5 text-xs">
        <Line color="var(--muted-foreground)" label={t("visualizer.isc.flow.legendMapping")} />
        <Line dash="6 4" color={MECH_COLOR.S} label={t("visualizer.isc.mech.S")} />
        <Line dash="2 4" color="var(--muted-foreground)" label={t("visualizer.isc.flow.legendInferred")} />
        <span className="block">↻ {t("visualizer.isc.flow.legendRoundTrip")}</span>
        <p className="border-t pt-1.5 text-muted-foreground">{t("visualizer.isc.layout.keys")}</p>
      </PopoverContent>
    </Popover>
  );
}
