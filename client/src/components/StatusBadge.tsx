import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";

export function StatusBadge({ actif }: { actif: boolean }) {
  const { t } = useTranslation();
  return (
    <Badge
      variant="secondary"
      className={
        actif
          ? "bg-success/10 text-success"
          : "bg-muted text-muted-foreground"
      }
    >
      {actif ? t("statusBadge.active") : t("statusBadge.inactive")}
    </Badge>
  );
}
