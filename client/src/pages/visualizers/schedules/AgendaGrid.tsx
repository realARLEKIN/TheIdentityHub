import { useTranslation } from "react-i18next";
import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { MIN_VISUAL_MIN, type DayLayout, type Entry, type Overflow } from "./layout";
import { PALETTE, dayLabel, hhmm } from "./palette";

const HOUR_PX = 56;
/** Largeur d'une bande (planification fréquente) dans la gouttière du jour. */
const BAND_PX = 9;
const HOURS = Array.from({ length: 24 }, (_, h) => h);

/**
 * Semaine en 7 colonnes de 24 h, façon agenda : un bloc par exécution (hauteur = durée connue ou
 * estimée, 30 min au moins pour rester lisible), des bandes hachurées pour les planifications
 * fréquentes, un repère sur les exécutions en chevauchement, et une ligne « maintenant ».
 */
export function AgendaGrid({
  days,
  layout,
  load,
  paletteOf,
  selected,
  onSelect,
  onOverflow,
  now,
}: {
  days: string[];
  layout: DayLayout[];
  load: number[][];
  paletteOf: (category: string) => number;
  selected: Set<string>;
  onSelect: (id: string | null) => void;
  onOverflow: (o: Overflow) => void;
  now: { day: number; minute: number } | null;
}) {
  const { t, i18n } = useTranslation();
  const maxLoad = Math.max(1, ...load.flat());

  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <div className="min-w-[52rem]">
        <div className="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-b">
          <div className="flex items-end p-1 text-[10px] text-muted-foreground">{t("visualizer.schedules.load")}</div>
          {days.map((d, i) => (
            <div key={d} className={cn("border-l px-2 pt-2 pb-1", i === now?.day && "bg-primary/5")}>
              <div className={cn("text-xs font-medium capitalize", i === now?.day && "text-primary")}>{dayLabel(d, i18n.language)}</div>
              <div className="mt-1 flex h-3 gap-px" role="img" aria-label={t("visualizer.schedules.loadAria", { day: dayLabel(d, i18n.language) })}>
                {load[i].map((n, h) => (
                  <div key={h} title={t("visualizer.schedules.loadCell", { hour: hhmm(h * 60), count: n })} className="flex-1 rounded-[1px] bg-primary" style={{ opacity: n === 0 ? 0.06 : 0.15 + (0.85 * n) / maxLoad }} />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="max-h-[40rem] overflow-y-auto">
          <div className="relative grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]" style={{ height: 24 * HOUR_PX }}>
            <div className="relative">
              {HOURS.map((h) => (
                <div key={h} className="absolute right-1 -translate-y-1/2 text-[10px] text-muted-foreground tabular-nums" style={{ top: h * HOUR_PX }}>
                  {h === 0 ? "" : hhmm(h * 60)}
                </div>
              ))}
            </div>
            {layout.map((dl, day) => {
              const gutter = dl.gutter * BAND_PX;
              return (
                <div key={day} className={cn("relative border-l", day === now?.day && "bg-primary/[0.03]")} onClick={() => onSelect(null)}>
                  {HOURS.map((h) => (
                    <div key={h} className="absolute inset-x-0 border-t border-dashed border-border/60" style={{ top: h * HOUR_PX }} />
                  ))}
                  {dl.entries.map((e) => (
                    <Block key={e.key} e={e} gutter={gutter} palette={paletteOf(e.item.category)} dimmed={selected.size > 0 && !selected.has(e.item.id)} active={selected.has(e.item.id)} onSelect={onSelect} />
                  ))}
                  {dl.overflows.map((o) => (
                    <button
                      key={o.key}
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onOverflow(o);
                      }}
                      title={o.hidden.map((e) => `${hhmm(e.start)} ${e.item.name}`).join("\n")}
                      aria-label={t("visualizer.schedules.moreRuns", { count: o.hidden.length })}
                      className="absolute z-[5] flex items-start justify-center rounded-[4px] border border-dashed bg-muted/80 px-1 py-0.5 text-[10px] font-medium hover:bg-muted"
                      style={{ top: (o.start / 60) * HOUR_PX, height: ((o.end - o.start) / 60) * HOUR_PX - 1, left: `calc(${gutter}px + (100% - ${gutter}px) * ${o.lane / o.lanes} + 1px)`, width: `calc((100% - ${gutter}px) / ${o.lanes} - 2px)` }}
                    >
                      +{o.hidden.length}
                    </button>
                  ))}
                  {day === now?.day && (
                    <div className="pointer-events-none absolute inset-x-0 z-20 border-t-2 border-red-500" style={{ top: (now.minute / 60) * HOUR_PX }}>
                      <span className="absolute -top-1.5 -left-1 size-2.5 rounded-full bg-red-500" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function Block({ e, gutter, palette, dimmed, active, onSelect }: { e: Entry; gutter: number; palette: number; dimmed: boolean; active: boolean; onSelect: (id: string) => void }) {
  const { t } = useTranslation();
  const p = PALETTE[palette % PALETTE.length];
  const height = (Math.max(e.end - e.start, MIN_VISUAL_MIN) / 60) * HOUR_PX - 1;
  const inactive = e.item.status !== "active";
  const time = `${hhmm(e.start)}–${hhmm(e.end)}`;
  const warn = e.item.conflict === "high" || e.item.conflict === "medium" ? e.item.conflict : null;
  const tip = [
    e.item.name,
    time + (e.band ? ` · ${t("visualizer.schedules.every", { count: e.band.every })} · ${t("visualizer.schedules.runs", { count: e.band.runs })}` : ""),
    warn ? t(`visualizer.schedules.conflictTip.${warn}`) : "",
  ]
    .filter(Boolean)
    .join("\n");
  const select = (ev: React.MouseEvent) => {
    ev.stopPropagation();
    onSelect(e.item.id);
  };
  const common = cn("absolute rounded-[4px] border-l-[3px] transition-opacity", p.block, inactive && "border-dashed opacity-60", dimmed && "opacity-25", active && "z-10 ring-2 ring-ring");
  if (e.band)
    return (
      <button
        type="button"
        aria-label={tip}
        title={tip}
        onClick={select}
        className={common}
        style={{
          top: (e.start / 60) * HOUR_PX,
          height: (Math.max(e.end - e.start, MIN_VISUAL_MIN) / 60) * HOUR_PX - 1,
          left: 1 + e.band.slot * BAND_PX,
          width: BAND_PX - 2,
          backgroundImage: "repeating-linear-gradient(180deg, transparent 0 3px, color-mix(in oklab, currentColor 25%, transparent) 3px 4px)",
        }}
      />
    );
  return (
    <button
      type="button"
      onClick={select}
      title={tip}
      className={cn(common, "overflow-hidden px-1 py-0.5 text-left text-[10px] leading-tight shadow-sm")}
      style={{
        top: (e.start / 60) * HOUR_PX,
        height,
        left: `calc(${gutter}px + (100% - ${gutter}px) * ${e.lane / e.lanes} + 1px)`,
        width: `calc((100% - ${gutter}px) / ${e.lanes} - 2px)`,
      }}
    >
      <div className="flex items-center gap-0.5">
        {warn && <AlertTriangle className={cn("size-2.5 shrink-0", warn === "high" ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400")} aria-label={t(`visualizer.schedules.severity.${warn}`)} />}
        <span className="truncate font-medium">{e.item.name}</span>
      </div>
      {height > 24 && <div className="truncate opacity-75 tabular-nums">{e.cont ? `↳ ${time}` : time}</div>}
    </button>
  );
}
