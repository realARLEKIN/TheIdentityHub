import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { MIN_VISUAL_MIN, type Entry } from "./layout";
import { PALETTE, hhmm } from "./palette";

const HOUR_PX = 40;
/** Largeur d'une bande (planification fréquente) dans la gouttière du jour. */
const BAND_PX = 9;
const HOURS = Array.from({ length: 24 }, (_, h) => h);

/**
 * Semaine en 7 colonnes de 24 h, façon agenda : un bloc par exécution (hauteur = durée de la
 * dernière exécution, au moins 20 min pour rester lisible), des bandes hachurées pour les
 * planifications très fréquentes, et une ligne « maintenant » sur le jour courant.
 */
export function AgendaGrid({
  days,
  entries,
  load,
  paletteOf,
  selected,
  onSelect,
  now,
}: {
  days: Date[];
  entries: Entry[];
  load: number[][];
  paletteOf: (category: string) => number;
  selected: string | null;
  onSelect: (id: string | null) => void;
  now: Date;
}) {
  const { t, i18n } = useTranslation();
  const dayFmt = new Intl.DateTimeFormat(i18n.language, { weekday: "short", day: "numeric", month: "short" });
  const todayIdx = days.findIndex((d) => d.toDateString() === now.toDateString());
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const maxLoad = Math.max(1, ...load.flat());

  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <div className="min-w-[52rem]">
        {/* En-têtes de jours + densité par heure */}
        <div className="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-b">
          <div className="flex items-end p-1 text-[10px] text-muted-foreground">{t("visualizer.schedules.load")}</div>
          {days.map((d, i) => (
            <div key={i} className={cn("border-l px-2 pt-2 pb-1", i === todayIdx && "bg-primary/5")}>
              <div className={cn("text-xs font-medium capitalize", i === todayIdx && "text-primary")}>{dayFmt.format(d)}</div>
              <div className="mt-1 flex h-3 gap-px" aria-label={t("visualizer.schedules.loadAria", { day: dayFmt.format(d) })}>
                {load[i].map((n, h) => (
                  <div
                    key={h}
                    title={t("visualizer.schedules.loadCell", { hour: hhmm(h * 60), count: n })}
                    className="flex-1 rounded-[1px] bg-primary"
                    style={{ opacity: n === 0 ? 0.06 : 0.15 + (0.85 * n) / maxLoad }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="max-h-[34rem] overflow-y-auto">
          <div className="relative grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]" style={{ height: 24 * HOUR_PX }}>
            <div className="relative">
              {HOURS.map((h) => (
                <div key={h} className="absolute right-1 -translate-y-1/2 text-[10px] text-muted-foreground tabular-nums" style={{ top: h * HOUR_PX }}>
                  {h === 0 ? "" : hhmm(h * 60)}
                </div>
              ))}
            </div>
            {days.map((_, day) => (
              <div key={day} className={cn("relative border-l", day === todayIdx && "bg-primary/[0.03]")} onClick={() => onSelect(null)}>
                {HOURS.map((h) => (
                  <div key={h} className="absolute inset-x-0 border-t border-dashed border-border/60" style={{ top: h * HOUR_PX }} />
                ))}
                {entries
                  .filter((e) => e.day === day)
                  .map((e, _, all) => (
                    <Block
                      key={e.key}
                      e={e}
                      gutter={Math.max(0, ...all.map((x) => x.band?.slots ?? 0)) * BAND_PX}
                      palette={paletteOf(e.item.category)}
                      dimmed={selected !== null && selected !== e.item.id}
                      active={selected === e.item.id}
                      onSelect={onSelect}
                    />
                  ))}
                {day === todayIdx && (
                  <div className="pointer-events-none absolute inset-x-0 z-20 border-t-2 border-red-500" style={{ top: (nowMin / 60) * HOUR_PX }}>
                    <span className="absolute -top-1.5 -left-1 size-2.5 rounded-full bg-red-500" />
                  </div>
                )}
              </div>
            ))}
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
  const tip = `${e.item.name}\n${time}${e.band ? ` · ${t("visualizer.schedules.every", { count: e.band.every })} · ${t("visualizer.schedules.runs", { count: e.band.runs })}` : ""}`;
  if (e.band)
    return (
      <button
        type="button"
        aria-label={tip}
        title={tip}
        onClick={(ev) => {
          ev.stopPropagation();
          onSelect(e.item.id);
        }}
        className={cn("absolute rounded-sm border-l-[3px] transition-opacity", p.block, inactive && "border-dashed opacity-60", dimmed && "opacity-25", active && "z-10 ring-2 ring-ring")}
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
      onClick={(ev) => {
        ev.stopPropagation();
        onSelect(e.item.id);
      }}
      title={tip}
      className={cn(
        "absolute overflow-hidden rounded-[4px] border-l-[3px] px-1 py-0.5 text-left text-[10px] leading-tight shadow-sm transition-opacity",
        p.block,
        inactive && "border-dashed opacity-60",
        dimmed && "opacity-25",
        active && "z-10 ring-2 ring-ring"
      )}
      style={{
        top: (e.start / 60) * HOUR_PX,
        height,
        left: `calc(${gutter}px + (100% - ${gutter}px) * ${e.lane / e.lanes} + 1px)`,
        width: `calc((100% - ${gutter}px) / ${e.lanes} - 2px)`,
      }}
    >
      <div className="truncate font-medium">{e.item.name}</div>
      {height > 26 && <div className="truncate opacity-75 tabular-nums">{time}</div>}
      {e.item.chain && height > 50 && (
        <ol className="mt-0.5 space-y-px opacity-80">
          {e.item.chain.map((c, i) => (
            <li key={c.name} className="truncate">
              {i + 1}. {c.name} · {c.durationMin} min
            </li>
          ))}
        </ol>
      )}
    </button>
  );
}
