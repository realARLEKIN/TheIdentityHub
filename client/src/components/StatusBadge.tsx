import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";

export function StatusBadge({ actif }: { actif: boolean }) {
  const { t } = useTranslation();
  return (
    <Badge
      variant="secondary"
      className={
        actif
          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
          : "bg-muted text-muted-foreground"
      }
    >
      {actif ? t("statusBadge.active") : t("statusBadge.inactive")}
    </Badge>
  );
}
