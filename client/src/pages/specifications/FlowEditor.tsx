import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { BOX, boxAt, FLOW_WIDTH, flowHeight, flowPaths, LANE, ROW, stepAt, stepDetail, stepTitle, TOP } from "@/lib/specifications/flow";
import { LANES, type Lane, type SpecFlow } from "@/lib/specifications/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/** Glisser-déposer, comme le concepteur d'opérations de masse : `new:<couloir>` ou `move:<étape>`. */
const DRAG_MIME = "application/x-spec-step";
/** Ordre de la palette : ce qu'on ajoute le plus souvent d'abord. */
const PALETTE: Lane[] = ["platform", "application", "people", "source"];

export type Drop = { lane: Lane; row: number; insert: boolean };

/**
 * Le flux à l'écran : mêmes cases et mêmes flèches que dans le document. Un clic choisit une étape ;
 * une étape (ou un type de la palette) se dépose dans une case libre ou entre deux rangs.
 */
export function FlowEditor({ flow, selected, sharedIds, onSelect, onAdd, onDrop }: {
  flow: SpecFlow;
  selected: string | undefined;
  /** Étapes du flux commun, quand on regarde celui d'un type : les autres lui sont propres. */
  sharedIds?: Set<string>;
  onSelect: (id: string) => void;
  onAdd: (lane: Lane) => void;
  onDrop: (what: { add: Lane } | { move: string }, at: Drop) => void;
}) {
  const { t } = useTranslation();
  const [dragging, setDragging] = useState(false);
  const [over, setOver] = useState("");
  const height = flowHeight(flow) + (dragging ? 24 : 0);
  const rows = Math.max(-1, ...flow.steps.map((s) => s.row)) + 1;

  const start = (data: string) => (e: React.DragEvent) => {
    e.dataTransfer.setData(DRAG_MIME, data);
    e.dataTransfer.effectAllowed = "move";
    // Au tour suivant : modifier la page pendant `dragstart` annule le glisser dans Chrome.
    setTimeout(() => setDragging(true));
  };
  const end = () => {
    setDragging(false);
    setOver("");
  };
  const target = (key: string, at: Drop) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
      e.preventDefault();
      setOver(key);
    },
    onDragLeave: () => setOver(""),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const [kind, value] = e.dataTransfer.getData(DRAG_MIME).split(/:(.*)/s);
      end();
      if (kind === "new") onDrop({ add: value as Lane }, at);
      else if (kind === "move") onDrop({ move: value }, at);
    },
  });

  return (
    <div className="space-y-3">
      <div role="toolbar" aria-label={t("specifications.lifecycle.palette")} className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">{t(flow.steps.length ? "specifications.lifecycle.addAfter" : "specifications.lifecycle.addFirst")}</span>
        {PALETTE.map((lane) => (
          <Button key={lane} type="button" variant="outline" size="sm" draggable onDragStart={start(`new:${lane}`)} onDragEnd={end} onClick={() => onAdd(lane)} className="cursor-grab active:cursor-grabbing">
            <Plus /> {t(`specifications.lifecycle.add.${lane}`)}
          </Button>
        ))}
      </div>
      {flow.steps.length > 0 && (
        <div className="overflow-x-auto p-1">
          <div className="relative mx-auto" style={{ width: FLOW_WIDTH, height }}>
            {LANES.map((lane, i) => (
              <div key={lane} className={cn("absolute top-0 h-full rounded-lg border p-3 text-xs font-medium text-muted-foreground", lane === "application" ? "bg-primary/10" : "bg-muted/50")} style={{ left: i * LANE.pitch, width: LANE.w }}>
                {t(`specifications.lifecycle.lanes.${lane}`)}
              </div>
            ))}
            <svg aria-hidden="true" width={FLOW_WIDTH} height={height} className="pointer-events-none absolute inset-0 fill-none stroke-foreground/70">
              <defs>
                <marker id="spec-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                  <path d="M0 0L10 5L0 10z" className="fill-foreground/70 stroke-none" />
                </marker>
              </defs>
              {flowPaths(flow).map((d, i) => (
                <path key={i} d={d} strokeWidth={1.75} strokeLinejoin="round" markerEnd="url(#spec-arrow)" />
              ))}
            </svg>
            {[...flow.steps]
              // Ordre de lecture au clavier : rang par rang, de gauche à droite.
              .sort((a, b) => a.row - b.row || LANES.indexOf(a.lane) - LANES.indexOf(b.lane))
              .map((s) => {
                const { x, y } = boxAt(s.lane, s.row);
                const detail = stepDetail(s, t);
                return (
                  <button
                    key={s.id}
                    type="button"
                    draggable
                    onDragStart={start(`move:${s.id}`)}
                    onDragEnd={end}
                    onClick={() => onSelect(s.id)}
                    aria-pressed={s.id === selected}
                    title={[stepTitle(s, t), detail].filter(Boolean).join("\n")}
                    className={cn(
                      "absolute flex cursor-grab flex-col items-center justify-center overflow-hidden rounded-lg border bg-card px-1.5 text-center outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing",
                      s.status === "toConfirm" && "border-warning",
                      s.id === selected && "border-primary ring-3 ring-primary/30"
                    )}
                    style={{ left: x, top: y, width: BOX.w, height: BOX.h }}
                  >
                    {s.status === "toConfirm" && <span className="absolute inset-0 bg-warning/10" aria-hidden="true" />}
                    <span className="line-clamp-2 max-w-full text-[13px] leading-4 font-semibold [overflow-wrap:anywhere]">{stepTitle(s, t)}</span>
                    {detail && <span className="line-clamp-2 max-w-full text-xs leading-[15px] text-muted-foreground [overflow-wrap:anywhere]">{detail}</span>}
                    {s.status === "toConfirm" && <span className="sr-only">{t("specifications.status.toConfirm")}</span>}
                    {sharedIds && !sharedIds.has(s.id) && <span className="absolute top-1 right-1 size-2 rounded-full bg-primary" title={t("specifications.lifecycle.onlyHere")} />}
                  </button>
                );
              })}
            {dragging &&
              LANES.flatMap((lane) =>
                Array.from({ length: rows + 1 }, (_, row) => {
                  const { x, y } = boxAt(lane, row);
                  const cell = `${lane}:${row}`;
                  const gap = `${lane}:${row}:gap`;
                  return (
                    <div key={cell}>
                      {row < rows && !stepAt(flow, lane, row) && <div {...target(cell, { lane, row, insert: false })} className={cn("absolute rounded-lg border-2 border-dashed border-primary/40", over === cell && "border-primary bg-primary/20")} style={{ left: x, top: y, width: BOX.w, height: BOX.h }} />}
                      <div {...target(gap, { lane, row, insert: true })} className="absolute flex items-center" style={{ left: x, top: row ? y - (ROW - BOX.h) : TOP - 24, width: BOX.w, height: row ? ROW - BOX.h : 24 }}>
                        <div className={cn("pointer-events-none h-1 w-full rounded-full bg-primary/20", over === gap && "h-2 bg-primary")} />
                      </div>
                    </div>
                  );
                })
              )}
          </div>
        </div>
      )}
    </div>
  );
}
