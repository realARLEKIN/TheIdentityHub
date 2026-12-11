import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { layoutFlow } from "@/lib/bulk/flowLayout";
import { etapeA } from "@/lib/bulk/tree";
import type { BulkStep, BulkStepStats } from "@/lib/types";

/**
 * Schéma d'un scénario, disposé automatiquement de haut en bas.
 *
 * Deux usages : la CONCEPTION (les + insèrent une étape, on y dépose une étape de la palette ou
 * une étape déplacée) et la REVUE d'exécution (lecture seule, compteurs par étape : c'est là
 * qu'on voit OÙ un lot casse).
 */

/** Type MIME des glisser-déposer du concepteur : `new:<kind>` ou `move:<chemin>`. */
export const DRAG_MIME = "application/x-bulk-step";

export type FlowNodeView = {
  /** Libellé de type (« Requête · POST »). */
  kind: string;
  /** Classe de couleur du type — palette catégorielle des types d'étape. */
  tone: string;
  title: string;
  sub?: string;
  /** Cible introuvable, colonne absente… : l'étape ne pourra pas tourner. */
  warning?: boolean;
};

export type InsertKind = { key: string; label: string; dot: string };

export function ScenarioFlow({
  steps,
  describe,
  startLabel,
  endLabel,
  selected,
  onSelect,
  insertKinds,
  armed,
  onInsert,
  onDropData,
  stats,
}: {
  steps: BulkStep[];
  describe: (step: BulkStep, path: string) => FlowNodeView;
  startLabel: string;
  endLabel: string;
  selected?: string | null;
  onSelect?: (path: string) => void;
  /** Mode conception : types proposés au clic sur un +. Absent = lecture seule. */
  insertKinds?: InsertKind[];
  /** Type choisi dans la palette : un clic sur un + l'insère directement. */
  armed?: string | null;
  onInsert?: (liste: string, index: number, kind: string) => void;
  onDropData?: (liste: string, index: number, data: string) => void;
  /** Mode revue : compteurs par chemin d'étape. */
  stats?: Record<string, BulkStepStats>;
}) {
  const { t } = useTranslation();
  const layout = useMemo(() => layoutFlow(steps), [steps]);
  const [menu, setMenu] = useState<string | null>(null);
  const [survol, setSurvol] = useState<string | null>(null);
  const editable = !!insertKinds;

  return (
    <div className="relative mx-auto" style={{ width: layout.width, height: layout.height }}>
      {layout.frames.map((f) => (
        <div
          key={`frame-${f.path}`}
          className="absolute rounded-2xl border-2 border-dashed border-pink-300 bg-pink-50/60 dark:border-pink-800 dark:bg-pink-950/20"
          style={{ left: f.x, top: f.y, width: f.w, height: f.h }}
        >
          <span className="absolute bottom-1.5 left-3 text-[11px] font-semibold text-pink-800 dark:text-pink-300">
            {t("bulk.flow.repeatsPerItem")}
          </span>
        </div>
      ))}
      {layout.lines.map((l, i) => (
        <div
          key={`line-${i}`}
          aria-hidden="true"
          className="absolute bg-muted-foreground/40"
          style={{ left: l.x, top: l.y, width: l.w, height: l.h }}
        />
      ))}
      {layout.heads.map((h, i) => (
        <svg
          key={`head-${i}`}
          aria-hidden="true"
          viewBox="0 0 12 8"
          className="absolute fill-muted-foreground/60"
          style={
            h.dir === "down"
              ? { left: h.x - 6, top: h.y - 8, width: 12, height: 8 }
              : { left: h.x, top: h.y - 6, width: 8, height: 12, transform: "rotate(90deg)" }
          }
        >
          <path d="M0 0 L12 0 L6 8 Z" />
        </svg>
      ))}
      {layout.labels.map((l) => (
        <span
          key={`label-${l.branch}-${l.x}-${l.y}`}
          className="absolute text-right text-xs font-bold text-foreground/80"
          style={{ left: l.x - 60, top: l.y + 8, width: 48 }}
        >
          {l.branch === "then" ? t("bulk.flow.branchThen") : t("bulk.flow.branchElse")}
        </span>
      ))}

      {[layout.start, ...(layout.end ? [layout.end] : [])].map((c) => (
        <div
          key={c.path}
          className="absolute flex items-center justify-center rounded-full bg-foreground px-3 text-sm font-semibold text-background"
          style={{ left: c.x, top: c.y, width: c.w, height: c.h }}
        >
          <span className="truncate">{c.path === "start" ? startLabel : endLabel}</span>
        </div>
      ))}

      {layout.cards.map((c) => {
        const step = etapeA(steps, c.path);
        if (!step) return null;
        const view = describe(step, c.path);
        const s = stats?.[c.path];
        const echec = !!s && s.failed > 0;
        return (
          <button
            key={c.path}
            type="button"
            draggable={editable}
            onDragStart={(e) => {
              e.dataTransfer.setData(DRAG_MIME, `move:${c.path}`);
              e.dataTransfer.effectAllowed = "move";
            }}
            onClick={() => onSelect?.(c.path)}
            aria-label={`${view.kind}: ${view.title}`}
            aria-pressed={selected === c.path}
            className={cn(
              "absolute flex flex-col justify-center gap-px border bg-card px-3 text-left shadow-sm transition-shadow",
              c.pill ? "items-center rounded-full" : "items-start rounded-lg",
              view.warning && "border-warning",
              echec && "border-destructive",
              selected === c.path && "border-primary ring-3 ring-primary/30",
              editable && "cursor-grab active:cursor-grabbing"
            )}
            style={{ left: c.x, top: c.y, width: c.w, height: c.h }}
          >
            {!c.pill && (
              <span className={cn("text-[11px] font-bold tracking-wide uppercase", view.tone)}>{view.kind}</span>
            )}
            <span className={cn("max-w-full truncate text-sm font-semibold", c.pill && view.tone)}>{view.title}</span>
            {!c.pill && view.sub && <span className="max-w-full truncate text-xs text-muted-foreground">{view.sub}</span>}
            {s && <StatsBadges stats={s} />}
          </button>
        );
      })}

      {editable &&
        layout.slots.map((s) => {
          const cle = `${s.liste}:${s.index}`;
          const actif = !!armed || menu === cle || survol === cle;
          // Taille en px, comme tout le schéma : en rem, le zoom d'affichage la changerait sans
          // déplacer le centre, et le + quitterait la ligne.
          const taille = actif ? 28 : 24;
          // Menu dans un portail : il déborde du cadre défilant au lieu d'y être coupé.
          return (
            <Popover
              key={`slot-${cle}`}
              open={menu === cle}
              onOpenChange={(ouvert) => {
                if (ouvert && armed) return onInsert?.(s.liste, s.index, armed);
                setMenu(ouvert ? cle : null);
              }}
            >
              <PopoverTrigger
                aria-label={t("bulk.flow.insertHere")}
                title={t("bulk.flow.insertHere")}
                onDragOver={(e) => {
                  if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
                  e.preventDefault();
                  setSurvol(cle);
                }}
                onDragLeave={() => setSurvol(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setSurvol(null);
                  const data = e.dataTransfer.getData(DRAG_MIME);
                  if (data) onDropData?.(s.liste, s.index, data);
                }}
                className={cn(
                  "absolute flex items-center justify-center rounded-full border transition-all",
                  actif
                    ? "border-primary bg-primary text-primary-foreground ring-4 ring-primary/20"
                    : "border-muted-foreground/50 bg-card text-muted-foreground hover:border-primary hover:text-primary"
                )}
                style={{ left: s.x - taille / 2, top: s.y - taille / 2, width: taille, height: taille }}
              >
                <Plus className="size-3.5" />
              </PopoverTrigger>
              <PopoverContent side="right" align="start" className="w-48 p-1.5">
                <div role="menu" aria-label={t("bulk.flow.chooseStep")} className="flex flex-col gap-0.5">
                  {insertKinds!.map((k) => (
                    <button
                      key={k.key}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenu(null);
                        onInsert?.(s.liste, s.index, k.key);
                      }}
                      className="flex min-h-9 items-center gap-2 rounded-md px-2.5 text-left text-sm hover:bg-accent focus-visible:bg-accent"
                    >
                      <span className={cn("size-2.5 shrink-0 rounded-sm", k.dot)} />
                      {k.label}
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          );
        })}
    </div>
  );
}

/** Compteurs d'une étape en revue : réussites, échecs, branches prises. */
function StatsBadges({ stats }: { stats: BulkStepStats }) {
  const { t } = useTranslation();
  const branches = stats.then !== undefined || stats.else !== undefined;
  return (
    <span className="absolute -top-2.5 right-2 flex gap-1">
      {branches ? (
        <span className="rounded-full border bg-card px-1.5 text-[11px] font-semibold">
          {t("bulk.flow.statsBranches", { then: stats.then ?? 0, else: stats.else ?? 0 })}
        </span>
      ) : (
        <>
          {(stats.ok > 0 || stats.failed === 0) && (
            <span
              className="rounded-full border border-success/40 bg-success/10 px-1.5 text-[11px] font-semibold text-success"
              title={t("bulk.flow.statsOk")}
            >
              ✓ {stats.ok}
            </span>
          )}
          {stats.failed > 0 && (
            <span
              className="rounded-full border border-destructive/40 bg-destructive/10 px-1.5 text-[11px] font-semibold text-destructive"
              title={t("bulk.flow.statsFailed")}
            >
              ✕ {stats.failed}
            </span>
          )}
        </>
      )}
    </span>
  );
}
