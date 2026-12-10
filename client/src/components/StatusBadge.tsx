import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";

export function StatusBadge({ active }: { active: boolean }) {
  const { t } = useTranslation();
  return (
    <Badge
      variant="secondary"
      className={
        active
          ? "bg-success/10 text-success"
          : "bg-muted text-muted-foreground"
      }
    >
      {active ? t("statusBadge.active") : t("statusBadge.inactive")}
    </Badge>
  );
}
