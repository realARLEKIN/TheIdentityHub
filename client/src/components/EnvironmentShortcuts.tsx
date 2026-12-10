import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { VISUALIZERS, visualizerLink, type VisualizerKey } from "@/lib/visualizerRegistry";
import type { VisualizerAvailability } from "@/lib/visualizers";

/**
 * Raccourcis d'un environnement : lancer la supervision, et ouvrir le visualiseur rattaché à sa
 * Solution (s'il y en a un).
 *
 * - Supervision : le lien porte le client, l'environnement et `autorun=1` — on arrive sur des
 *   résultats, pas sur deux sélecteurs à re-remplir.
 * - Visualiseur : proposé seulement si la Solution lui est RATTACHÉE (Administration › Solutions).
 *   Appels prêts dans le catalogue → ouverture et chargement directs ; sinon point orange et
 *   ouverture sur l'onglet des appels, pour les ajouter.
 *
 * Absents sur un environnement inactif (ni la supervision ni le visualiseur ne le proposent).
 * `icons` : boutons-icônes, libellé au survol (cartes clients) ; `buttons` : boutons nommés (tableaux).
 */
export function EnvironmentShortcuts({
  env,
  availability,
  variant,
}: {
  env: { id: string; clientId: string; solutionId: string; active: boolean };
  availability: VisualizerAvailability | undefined;
  variant: "icons" | "buttons";
}) {
  const { t } = useTranslation();
  if (!env.active) return null;

  const supervision = `/supervision?clientId=${encodeURIComponent(env.clientId)}&environnementId=${encodeURIComponent(env.id)}&autorun=1`;
  const key = availability?.visualizer as VisualizerKey | undefined;
  const viz = key && VISUALIZERS[key];
  const vizLabel = viz && (availability!.ready ? t(viz.openKey) : t("shortcuts.callsMissing", { name: t(viz.labelKey) }));
  const VizIcon = viz?.icon;

  if (variant === "buttons") {
    return (
      <div className="flex justify-end gap-1.5">
        <Button render={<Link to={supervision} />} variant="outline" size="sm" className="whitespace-nowrap">
          <Play /> {t("clientDetail.environments.runSupervision")}
        </Button>
        {viz && VizIcon && (
          <Button render={<Link to={visualizerLink(key!, env.id, availability!.ready)} />} variant="outline" size="sm" className="whitespace-nowrap" title={vizLabel}>
            <VizIcon /> {t(viz.labelKey)}
            {!availability!.ready && <span aria-hidden="true" className="size-2 rounded-full bg-warning" />}
          </Button>
        )}
      </div>
    );
  }

  return (
    <span className="flex shrink-0 items-center gap-0.5">
      <IconLink to={supervision} label={t("clientDetail.environments.runSupervision")}>
        <Play />
      </IconLink>
      {viz && VizIcon && (
        <IconLink to={visualizerLink(key!, env.id, availability!.ready)} label={vizLabel!} dot={!availability!.ready}>
          <VizIcon />
        </IconLink>
      )}
    </span>
  );
}

/** Bouton-icône des lignes d'environnement : lien (`to`) ou action (`onClick`), libellé en infobulle. */
export function IconLink({
  to,
  onClick,
  disabled,
  label,
  dot,
  children,
}: {
  to?: string;
  onClick?: () => void;
  disabled?: boolean;
  label: string;
  dot?: boolean;
  children: React.ReactNode;
}) {
  const className = cn(
    "relative grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4"
  );
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          to ? (
            <Link to={to} aria-label={label} className={className} />
          ) : (
            <button type="button" onClick={onClick} disabled={disabled} aria-label={label} className={className} />
          )
        }
      >
        {children}
        {dot && <span aria-hidden="true" className="absolute top-1 right-1 size-2 rounded-full border border-card bg-warning" />}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
