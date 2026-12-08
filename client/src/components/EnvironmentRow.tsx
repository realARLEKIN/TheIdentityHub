import { Link } from "react-router-dom";
import { Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";
import { EntityAvatar } from "@/components/EntityAvatar";
import { EnvironmentShortcuts } from "@/components/EnvironmentShortcuts";
import { HealthStatusBadge } from "@/components/HealthStatusBadge";
import type { Environnement, HealthReport } from "@/lib/types";
import type { VisualizerAvailability } from "@/lib/visualizers";
import { cn } from "@/lib/utils";

/** Ligne d'un environnement (cartes clients, accueil) : solution, classification, santé, raccourcis. */
export function EnvironmentRow({
  env,
  health,
  availability,
  onCheck,
  checking = false,
}: {
  env: Environnement;
  health: HealthReport["result"]["status"] | undefined;
  availability: VisualizerAvailability | undefined;
  /** Fourni : bouton « vérifier cet environnement » (accueil). */
  onCheck?: () => void;
  checking?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <li className={cn("flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/60", !env.actif && "opacity-55")}>
      <EntityAvatar logo={env.solution?.logo} name={env.solution?.nom ?? "?"} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <Link to={`/clients/${env.clientId}/environnements/${env.id}`} className="truncate text-sm font-medium underline-offset-4 hover:underline">
            {env.solution?.nom}
          </Link>
          <span className="shrink-0 rounded-full border px-1.5 text-[11px] leading-4 text-muted-foreground">{env.classification}</span>
          {env.actif ? (
            (health || checking) && <HealthStatusBadge status={health} loading={checking} showLabel={false} />
          ) : (
            <span className="shrink-0 rounded-full border px-1.5 text-[11px] leading-4 text-muted-foreground">{t("clients.card.inactive")}</span>
          )}
        </div>
        <div className="truncate font-mono text-xs text-muted-foreground">{env.nomTenant}</div>
      </div>
      {onCheck && env.actif && (
        <Button type="button" variant="ghost" size="icon-xs" title={t("healthCheck.checkOne")} aria-label={t("healthCheck.checkOne")} disabled={checking} onClick={onCheck}>
          <Activity />
        </Button>
      )}
      <EnvironmentShortcuts env={env} availability={availability} variant="icons" />
    </li>
  );
}
