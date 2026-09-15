import { useTranslation } from "react-i18next";
import { CheckCircle2, CircleHelp, Loader2, TriangleAlert, WifiOff, XCircle } from "lucide-react";
import type { HealthStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const CONFIG: Record<HealthStatus, { icon: typeof CheckCircle2; className: string }> = {
  ok: { icon: CheckCircle2, className: "text-emerald-600 dark:text-emerald-400" },
  auth_failed: { icon: XCircle, className: "text-destructive" },
  unreachable: { icon: WifiOff, className: "text-destructive" },
  unverified: { icon: CircleHelp, className: "text-amber-600 dark:text-amber-500" },
  error: { icon: TriangleAlert, className: "text-destructive" },
};

/** Badge de statut de health check. `loading` prime sur le statut. */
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
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium", className)}>
      <Icon className="size-3.5" />
      {showLabel && t(`healthCheck.status.${status}`)}
    </span>
  );
}
