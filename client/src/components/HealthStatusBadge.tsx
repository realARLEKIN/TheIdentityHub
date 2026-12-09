import { useTranslation } from "react-i18next";
import { CheckCircle2, CircleHelp, Loader2, TriangleAlert, WifiOff, XCircle } from "lucide-react";
import type { HealthStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useChangePulse } from "@/hooks/useChangePulse";

const CONFIG: Record<HealthStatus, { icon: typeof CheckCircle2; className: string }> = {
  ok: { icon: CheckCircle2, className: "text-success" },
  auth_failed: { icon: XCircle, className: "text-destructive" },
  unreachable: { icon: WifiOff, className: "text-destructive" },
  unverified: { icon: CircleHelp, className: "text-warning" },
  error: { icon: TriangleAlert, className: "text-destructive" },
};

/**
 * Badge de statut de health check. `loading` prime sur le statut.
 * Quand un résultat arrive (fin d'un contrôle) ou change, l'icône apparaît d'un léger « pop » :
 * la confirmation qu'un contrôle a bien eu lieu, même si le statut est le même qu'avant.
 */
export function HealthStatusBadge({
  status,
  loading,
  showLabel = true,
}: {
  status?: HealthStatus;
  loading?: boolean;
  showLabel?: boolean;
}) {
  const { t } = useTranslation();
  const changements = useChangePulse(loading ? "…" : status);

  if (loading) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" />
        {showLabel && t("healthCheck.checking")}
      </span>
    );
  }

  if (!status) return null;

  const { icon: Icon, className } = CONFIG[status];
  return (
    <span
      key={changements}
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium",
        changements > 0 && "duration-(--motion-base) ease-standard animate-in fade-in-0 zoom-in-50",
        className
      )}
    >
      <Icon className="size-3.5" />
      {showLabel && t(`healthCheck.status.${status}`)}
    </span>
  );
}
