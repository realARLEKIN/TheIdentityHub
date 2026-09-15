import { useTranslation } from "react-i18next";
import { CheckCircle2, TriangleAlert, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ComplianceVerdict } from "@/lib/types";

/**
 * Pastille de conformité d'un widget.
 *
 * Icône ET libellé, jamais la couleur seule : c'est la règle déjà suivie par
 * `HealthStatusBadge` et par les graphiques (cf. dataviz). Un vert et un rouge se
 * confondent pour une partie des lecteurs, à l'impression et en mode contrastes forcés —
 * l'état doit rester lisible sans percevoir la teinte.
 *
 * Les couleurs sont les jetons de STATUT du thème (`--viz-good/warning/critical`), les mêmes
 * que ceux dont le contraste a été vérifié en clair comme en sombre.
 */
const CONFIG: Record<ComplianceVerdict["level"], { icon: typeof CheckCircle2; couleur: string }> = {
  good: { icon: CheckCircle2, couleur: "var(--viz-good)" },
  warning: { icon: TriangleAlert, couleur: "var(--viz-warning)" },
  critical: { icon: XCircle, couleur: "var(--viz-critical)" },
};

export function ComplianceBadge({
  verdict,
  className,
}: {
  verdict: ComplianceVerdict;
  className?: string;
}) {
  const { t } = useTranslation();
  const { icon: Icon, couleur } = CONFIG[verdict.level];

  // La valeur jugée figure dans l'infobulle : sur un ratio ou un tableau, elle n'est pas
  // celle qu'affiche la tuile, et sans elle le verdict paraîtrait sorti de nulle part.
  const valeur =
    verdict.unit === "percent" ? `${verdict.value.toFixed(1).replace(/\.0$/, "")} %` : String(verdict.value);

  return (
    <span
      className={cn("inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap", className)}
      style={{ color: couleur }}
      title={t("dashboards.compliance.evaluated", { value: valeur })}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {t(`dashboards.compliance.level.${verdict.level}`)}
    </span>
  );
}
