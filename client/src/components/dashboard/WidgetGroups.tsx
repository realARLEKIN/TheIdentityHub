import { useTranslation } from "react-i18next";
import { useI18nMessage } from "@/lib/i18nMessage";
import { WidgetCard, WidgetView, widgetSpan } from "./WidgetView";
import type { DashboardWidgetResult, WidgetType } from "@/lib/types";

/**
 * Rendu des widgets d'un dashboard, REGROUPÉS PAR FORME.
 *
 * Sans regroupement, une tuile (un nom, un nombre) se retrouvait dans la même rangée qu'un
 * camembert : la grille CSS alignant les hauteurs sur l'élément le plus haut, le nombre
 * flottait au milieu d'une carte vide. Les chiffres se lisent donc ensemble, en haut, puis
 * les graphiques, puis les tableaux.
 *
 * L'ordre choisi par l'utilisateur (glisser-déposer) est PRÉSERVÉ à l'intérieur de chaque
 * groupe : le regroupement range, il ne réordonne pas.
 *
 * `items-start` complète le dispositif : même entre widgets de même famille, une carte garde
 * sa hauteur naturelle au lieu d'être étirée sur la plus haute de sa rangée.
 */

/** Familles, dans l'ordre d'affichage : du plus dense au plus encombrant. */
const GROUPES: { cle: string; types: readonly WidgetType[] }[] = [
  { cle: "figures", types: ["stat", "gauge"] },
  { cle: "charts", types: ["pie", "bar"] },
  { cle: "tables", types: ["table"] },
];

export function WidgetGroups({
  widgets,
  onOpenDetail,
  onRefresh,
  isRefreshing,
  refreshedLabel,
}: {
  widgets: DashboardWidgetResult[];
  /** Fournie : les cartes dont le détail est disponible deviennent cliquables. */
  onOpenDetail?: (widget: DashboardWidgetResult) => void;
  /**
   * Fournie : chaque carte porte un bouton d'actualisation. L'aperçu du configurateur ne la
   * passe pas — on y relance déjà le dashboard entier, un bouton par tuile n'y apporterait rien.
   */
  onRefresh?: (widget: DashboardWidgetResult) => void;
  isRefreshing?: (widget: DashboardWidgetResult) => boolean;
  refreshedLabel?: (widget: DashboardWidgetResult) => string | undefined;
}) {
  const { t } = useTranslation();
  const tMessage = useI18nMessage();

  // Répartition en une passe, ordre d'origine conservé. Un type qui n'appartiendrait à
  // aucune famille (type ajouté plus tard, groupe oublié ici) atterrit dans un dernier
  // paquet sans titre : mieux vaut un widget mal rangé qu'un widget disparu de l'écran.
  const paquets = GROUPES.map((g) => ({ cle: g.cle, widgets: [] as DashboardWidgetResult[] }));
  const orphelins: DashboardWidgetResult[] = [];
  for (const widget of widgets) {
    const index = GROUPES.findIndex((g) => g.types.includes(widget.type));
    if (index === -1) orphelins.push(widget);
    else paquets[index].widgets.push(widget);
  }

  const remplis = paquets.filter((p) => p.widgets.length > 0);
  // Titres seulement s'il y a réellement plusieurs familles à distinguer : sur un dashboard
  // qui n'affiche que des tuiles, « Chiffres clés » ne fait que répéter l'évidence.
  const avecTitres = remplis.length > 1;

  const sections = [
    ...remplis.map((p) => ({ titre: avecTitres ? t(`dashboards.groups.${p.cle}`) : null, widgets: p.widgets })),
    ...(orphelins.length > 0 ? [{ titre: null, widgets: orphelins }] : []),
  ];

  return (
    <div className="space-y-4">
      {sections.map((section, index) => (
        <div key={index} className="space-y-2">
          {section.titre && (
            <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{section.titre}</h3>
          )}
          <div className="grid grid-cols-1 items-start gap-3 @lg:grid-cols-2 @4xl:grid-cols-4">
            {section.widgets.map((widget) => {
              const cliquable = onOpenDetail && widget.covered && widget.detail;
              return (
                <WidgetCard
                  key={widget.id}
                  titre={widget.titre}
                  className={widgetSpan(widget.largeur)}
                  onOpenDetail={cliquable ? () => onOpenDetail!(widget) : undefined}
                  // Un tableau n'a pas de valeur unique : sa pastille se pose près du titre.
                  compliance={widget.type === "table" ? widget.compliance : undefined}
                  // Une source que la solution n'implémente pas n'a rien à relancer.
                  onRefresh={onRefresh && widget.covered ? () => onRefresh(widget) : undefined}
                  refreshing={isRefreshing?.(widget) ?? false}
                  refreshedLabel={refreshedLabel?.(widget)}
                >
                  {!widget.covered ? (
                    <p className="text-xs text-muted-foreground">{t("dashboards.widget.uncovered")}</p>
                  ) : widget.error ? (
                    <p className="text-xs text-destructive">{tMessage(widget.error)}</p>
                  ) : widget.data ? (
                    <WidgetView
                      data={widget.data}
                      type={widget.type}
                      compliance={widget.type === "table" ? undefined : widget.compliance}
                    />
                  ) : null}
                </WidgetCard>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
