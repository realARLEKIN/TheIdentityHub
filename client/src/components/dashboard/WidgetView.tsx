import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Table2, ChartPie, ArrowDown, ArrowUp, ChevronsUpDown, Maximize2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTableSort } from "@/components/SortableTableHead";
import { cn } from "@/lib/utils";
import { useChangePulse } from "@/hooks/useChangePulse";
import { foldSeries, formatPercent, formatValue, resolveColor } from "@/lib/dataviz";
import { ComplianceBadge } from "./ComplianceBadge";
import type { ComplianceVerdict, WidgetData, SeriesPoint, WidgetType } from "@/lib/types";

/**
 * Rendu des widgets de dashboard.
 *
 * Règles de visualisation appliquées ici (cf. palette validée dans index.css) :
 *  - un ratio se lit sur une PISTE (meter), jamais sur un cadran ni un camembert à 2 parts ;
 *  - une série unique de barres porte UNE seule couleur — pas de dégradé par valeur,
 *    qui ré-encoderait la longueur en teinte ;
 *  - jamais la couleur seule : libellé direct sur chaque part/barre, légende dès 2 séries,
 *    et vue tableau accessible sur tout graphique ;
 *  - les aplats sont séparés par 2 px de surface, jamais par une bordure ;
 *  - les couleurs de statut ne servent qu'à exprimer un état, et toujours avec un libellé.
 */

type Tooltip = { x: number; y: number; label: string; value: string } | null;

function TooltipLayer({ tooltip }: { tooltip: Tooltip }) {
  if (!tooltip) return null;
  return (
    <div
      className="pointer-events-none fixed z-50 rounded-md border bg-popover px-2 py-1 text-xs shadow-md"
      style={{ left: tooltip.x + 12, top: tooltip.y + 12 }}
    >
      <span className="font-medium">{tooltip.label}</span>
      <span className="ml-2 text-muted-foreground">{tooltip.value}</span>
    </div>
  );
}

/** Légende : présente dès 2 séries, elle porte le libellé ET la valeur (jamais la couleur seule). */
function Legend({ points }: { points: SeriesPoint[] }) {
  if (points.length < 2) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {points.map((point, index) => (
        <li key={point.key} className="flex items-center gap-1.5 text-xs">
          <span
            aria-hidden
            className="size-2.5 shrink-0 rounded-[2px]"
            style={{ background: resolveColor(point.couleur, index) }}
          />
          <span className="text-foreground">{point.label}</span>
          <span className="tabular-nums text-muted-foreground">{formatValue(point.value)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Vue tableau jumelle : tout graphique doit pouvoir se lire sans recourir à la couleur. */
function SeriesTable({ points, total }: { points: SeriesPoint[]; total: number }) {
  const { t } = useTranslation();
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="border-b text-muted-foreground">
          <th className="py-1 text-left font-medium">{t("dashboards.widget.category")}</th>
          <th className="py-1 text-right font-medium">{t("dashboards.widget.value")}</th>
          <th className="py-1 text-right font-medium">{t("dashboards.widget.share")}</th>
        </tr>
      </thead>
      <tbody>
        {points.map((point) => (
          <tr key={point.key} className="border-b last:border-0">
            <td className="py-1">{point.label}</td>
            <td className="py-1 text-right tabular-nums">{formatValue(point.value)}</td>
            <td className="py-1 text-right tabular-nums text-muted-foreground">{formatPercent(point.value, total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function polar(cx: number, cy: number, r: number, angle: number) {
  const rad = ((angle - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function arcPath(cx: number, cy: number, rOuter: number, rInner: number, start: number, end: number): string {
  const large = end - start > 180 ? 1 : 0;
  const o1 = polar(cx, cy, rOuter, start);
  const o2 = polar(cx, cy, rOuter, end);
  const i2 = polar(cx, cy, rInner, end);
  const i1 = polar(cx, cy, rInner, start);
  return [
    `M ${o1.x} ${o1.y}`,
    `A ${rOuter} ${rOuter} 0 ${large} 1 ${o2.x} ${o2.y}`,
    `L ${i2.x} ${i2.y}`,
    `A ${rInner} ${rInner} 0 ${large} 0 ${i1.x} ${i1.y}`,
    "Z",
  ].join(" ");
}

function PieView({ points }: { points: SeriesPoint[] }) {
  const [tooltip, setTooltip] = useState<Tooltip>(null);
  const total = points.reduce((sum, p) => sum + p.value, 0);
  if (total <= 0) return null;

  let angle = 0;
  const slices = points.map((point, index) => {
    // Un arc SVG de 360° a un point de départ et d'arrivée identiques : le tracé est
    // dégénéré (aire nulle) et ne s'affiche pas. C'est exactement ce qui arrive avec une
    // seule part (100 % du total) — on la borne donc juste sous 360° pour garder un arc
    // valide, visuellement indistinguable d'un cercle complet.
    const sweep = Math.min((point.value / total) * 360, 359.999);
    const path = arcPath(60, 60, 56, 34, angle, angle + sweep);
    angle += sweep;
    return { point, path, couleur: resolveColor(point.couleur, index) };
  });

  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg viewBox="0 0 120 120" className="size-32 shrink-0" role="img">
        {slices.map(({ point, path, couleur }) => (
          <path
            key={point.key}
            d={path}
            fill={couleur}
            /* 2 px de SURFACE entre les aplats : la séparation n'est pas une bordure. */
            stroke="var(--viz-surface)"
            strokeWidth={2}
            onMouseMove={(e) =>
              setTooltip({
                x: e.clientX,
                y: e.clientY,
                label: point.label,
                value: `${formatValue(point.value)} · ${formatPercent(point.value, total)}`,
              })
            }
            onMouseLeave={() => setTooltip(null)}
          />
        ))}
      </svg>
      <div className="min-w-0 flex-1">
        <Legend points={points} />
      </div>
      <TooltipLayer tooltip={tooltip} />
    </div>
  );
}

function BarView({ points }: { points: SeriesPoint[] }) {
  const [tooltip, setTooltip] = useState<Tooltip>(null);
  const total = points.reduce((sum, p) => sum + p.value, 0);
  const max = Math.max(...points.map((p) => p.value), 1);
  // Une seule série : une seule teinte pour toutes les barres, sauf si l'utilisateur a
  // déclaré des correspondances de statut (la couleur signifie alors un état).
  const uniforme = points.every((p) => !p.couleur);

  return (
    <div className="space-y-1.5">
      {points.map((point, index) => (
        <div
          key={point.key}
          className="flex items-center gap-2"
          onMouseMove={(e) =>
            setTooltip({
              x: e.clientX,
              y: e.clientY,
              label: point.label,
              value: `${formatValue(point.value)} · ${formatPercent(point.value, total)}`,
            })
          }
          onMouseLeave={() => setTooltip(null)}
        >
          <span className="w-28 shrink-0 truncate text-xs" title={point.label}>
            {point.label}
          </span>
          <div className="h-3 min-w-0 flex-1 rounded-[2px]" style={{ background: "var(--viz-track)" }}>
            <div
              className="h-3 rounded-r-[4px]"
              style={{
                width: `${Math.max((point.value / max) * 100, point.value > 0 ? 2 : 0)}%`,
                background: resolveColor(point.couleur, uniforme ? 0 : index),
              }}
            />
          </div>
          {/* Libellé direct : la valeur ne dépend jamais du seul survol. */}
          <span className="w-12 shrink-0 text-right text-xs tabular-nums">{formatValue(point.value)}</span>
        </div>
      ))}
      <TooltipLayer tooltip={tooltip} />
    </div>
  );
}

/** Ratio contre une limite : une piste, pas un cadran (règle du guide). */
function MeterView({
  value,
  total,
  label,
  couleur,
  compliance,
}: {
  value: number;
  total?: number;
  label?: string;
  couleur?: string;
  compliance?: ComplianceVerdict;
}) {
  const { t } = useTranslation();
  const denom = total ?? 0;
  const pct = denom > 0 ? (value / denom) * 100 : 0;
  // Le verdict prime sur la couleur de correspondance : quand un seuil est déclaré, c'est
  // lui qui dit l'état, et la piste doit s'accorder au libellé affiché à côté.
  const teinte = compliance ? COMPLIANCE_COLORS[compliance.level] : resolveColor(couleur, 0);
  const changements = useChangePulse(value);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="flex items-baseline gap-2">
          <span
            key={changements}
            className={cn("rounded-sm text-3xl font-semibold", changements > 0 && "ih-highlight")}
            style={compliance ? { color: teinte } : undefined}
          >
            {formatPercent(value, denom)}
          </span>
          <span className="text-xs text-muted-foreground">
            {formatValue(value)} / {formatValue(denom)}
            {label ? ` · ${label}` : ""}
          </span>
        </span>
        {compliance && <ComplianceBadge verdict={compliance} />}
      </div>
      <div className="h-2.5 w-full rounded-[2px]" style={{ background: "var(--viz-track)" }}>
        <div className="h-2.5 rounded-r-[4px]" style={{ width: `${Math.min(pct, 100)}%`, background: teinte }} />
      </div>
      <p className="sr-only">{t("dashboards.widget.meterHint")}</p>
    </div>
  );
}

function StatView({
  value,
  label,
  compliance,
}: {
  value: number;
  label?: string;
  compliance?: ComplianceVerdict;
}) {
  // Une valeur qui change après une actualisation est brièvement surlignée.
  const changements = useChangePulse(value);
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        {/* Figures proportionnelles : `tabular-nums` est réservé aux colonnes alignées.
            La valeur prend la couleur du verdict, MAIS la pastille à côté porte l'icône et
            le mot : la teinte seule ne dit jamais l'état. */}
        <p
          key={changements}
          className={cn("rounded-sm text-4xl font-semibold leading-none", changements > 0 && "ih-highlight")}
          style={compliance ? { color: COMPLIANCE_COLORS[compliance.level] } : undefined}
        >
          {formatValue(value)}
        </p>
        {compliance && <ComplianceBadge verdict={compliance} />}
      </div>
      {label && <p className="text-xs text-muted-foreground">{label}</p>}
    </div>
  );
}

function RowsView({ columns, rows }: { columns: string[]; rows: Record<string, unknown>[] }) {
  // Tri réutilisé du hook commun, mais pas le composant d'en-tête : cette table est
  // volontairement compacte (en-tête collant, texte réduit) car elle vit dans une tuile.
  const { lignes, sort, trier } = useTableSort(
    rows,
    Object.fromEntries(columns.map((col) => [col, (l: Record<string, unknown>) => l[col]]))
  );

  return (
    <div className="max-h-72 overflow-y-auto">
      <table className="w-full table-fixed text-xs">
        <thead className="sticky top-0 bg-card">
          <tr className="border-b text-muted-foreground">
            {columns.map((col) => {
              const actif = sort?.cle === col;
              const Icone = !actif ? ChevronsUpDown : sort.sens === "asc" ? ArrowUp : ArrowDown;
              return (
                <th
                  key={col}
                  className="py-1 font-medium"
                  aria-sort={actif ? (sort.sens === "asc" ? "ascending" : "descending") : "none"}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      // La tuile entière peut être cliquable (modale de détail) : trier une
                      // colonne ne doit pas aussi l'ouvrir.
                      e.stopPropagation();
                      trier(col);
                    }}
                    className="flex w-full items-center gap-1 text-left hover:text-foreground"
                  >
                    <span className="truncate" title={col}>
                      {col}
                    </span>
                    <Icone className={cn("size-3 shrink-0", actif ? "opacity-70" : "opacity-30")} />
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {lignes.map((row, i) => (
            <tr key={i} className="border-b last:border-0">
              {columns.map((col) => {
                const value = row[col] === null || row[col] === undefined ? "—" : String(row[col]);
                return (
                  <td key={col} className="truncate py-1 tabular-nums" title={value}>
                    {value}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function WidgetView({
  data,
  type,
  compliance,
}: {
  data: WidgetData;
  type: WidgetType;
  /** Verdict calculé par le serveur ; absent si le widget n'est pas évalué. */
  compliance?: ComplianceVerdict;
}) {
  const { t } = useTranslation();
  const [asTable, setAsTable] = useState(false);

  if (data.kind === "scalar") {
    // Une valeur seule = une tuile ; un ratio (valeur + total) se lit sur une piste.
    return data.total !== undefined ? (
      <MeterView
        value={data.value}
        total={data.total}
        label={data.label}
        couleur={data.couleur}
        compliance={compliance}
      />
    ) : (
      <StatView value={data.value} label={data.label} compliance={compliance} />
    );
  }

  if (data.kind === "rows") {
    return <RowsView columns={data.columns} rows={data.rows} />;
  }

  const points = foldSeries(data.points, t("dashboards.widget.others"));
  if (points.length === 0) {
    return <p className="text-xs text-muted-foreground">{t("dashboards.widget.noData")}</p>;
  }
  const total = points.reduce((sum, p) => sum + p.value, 0);

  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={t(asTable ? "dashboards.widget.showChart" : "dashboards.widget.showTable")}
          title={t(asTable ? "dashboards.widget.showChart" : "dashboards.widget.showTable")}
          onClick={(e) => {
            e.stopPropagation();
            setAsTable(!asTable);
          }}
        >
          {asTable ? <ChartPie /> : <Table2 />}
        </Button>
      </div>
      {asTable ? <SeriesTable points={points} total={total} /> : null}
      {!asTable && type === "pie" ? <PieView points={points} /> : null}
      {/* Pas de légende sur les barres : chaque barre porte déjà son libellé ET sa valeur.
          Un libellé direct vaut mieux qu'une légende, et une pastille de couleur ici
          contredirait la règle « une série = une teinte ». */}
      {!asTable && type === "bar" ? <BarView points={points} /> : null}
    </div>
  );
}

/**
 * Largeur d'un widget dans la grille de 4 colonnes.
 *
 * Les classes sont écrites en toutes lettres : Tailwind scanne le source, une
 * classe construite dynamiquement ne serait jamais générée.
 */
const SPAN: Record<number, string> = {
  1: "@4xl:col-span-1",
  2: "@4xl:col-span-2",
  3: "@4xl:col-span-3",
  4: "@4xl:col-span-4",
};

export function widgetSpan(largeur: number | undefined) {
  return SPAN[largeur ?? 1] ?? SPAN[1];
}

/** Couleurs de statut du verdict — les mêmes jetons que les graphiques. */
export const COMPLIANCE_COLORS: Record<ComplianceVerdict["level"], string> = {
  good: "var(--viz-good)",
  warning: "var(--viz-warning)",
  critical: "var(--viz-critical)",
};

export function WidgetCard({
  titre,
  className,
  children,
  onOpenDetail,
  compliance,
  onRefresh,
  refreshing = false,
}: {
  titre: string;
  className?: string;
  children: React.ReactNode;
  /** Fournie : la tuile devient cliquable (voir le détail ligne à ligne dans une modale). */
  onOpenDetail?: () => void;
  /**
   * Verdict affiché À CÔTÉ DU TITRE — réservé aux widgets sans valeur unique (tableaux),
   * où il n'y a aucun nombre auprès duquel poser la pastille. Les tuiles et les jauges la
   * portent près de leur valeur, là où se pose le regard.
   */
  compliance?: ComplianceVerdict;
  /** Fournie : petit bouton qui relance la SOURCE de ce widget (et de ceux qui la partagent). */
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div
      role={onOpenDetail ? "button" : undefined}
      tabIndex={onOpenDetail ? 0 : undefined}
      onClick={onOpenDetail}
      onKeyDown={
        onOpenDetail
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onOpenDetail();
              }
            }
          : undefined
      }
      className={cn(
        "viz-root flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4",
        onOpenDetail && "cursor-pointer transition-colors hover:border-foreground/20 hover:bg-muted/30",
        className
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm font-medium">{titre}</h3>
        <div className="flex shrink-0 items-center gap-2">
          {compliance && <ComplianceBadge verdict={compliance} />}
          {onRefresh && (
            /*
             * La carte entière est elle-même cliquable (ouvrir le détail) : le clic ET la frappe
             * Entrée/Espace sont arrêtés ici, sans quoi rafraîchir ouvrirait aussi la modale —
             * le clic remonte au `onClick` de la carte, la touche à son `onKeyDown`.
             */
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              title={t("dashboards.widget.refresh")}
              aria-label={t("dashboards.widget.refresh")}
              disabled={refreshing}
              onClick={(e) => {
                e.stopPropagation();
                onRefresh();
              }}
              onKeyDown={(e) => e.stopPropagation()}
              className="text-muted-foreground disabled:cursor-wait"
            >
              <RefreshCw aria-hidden className={cn("size-3.5", refreshing && "animate-spin motion-reduce:animate-none")} />
            </Button>
          )}
          {onOpenDetail && (
            <span title={t("dashboards.widget.openDetail")} className="text-muted-foreground">
              <Maximize2 aria-hidden className="size-3.5" />
            </span>
          )}
        </div>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
