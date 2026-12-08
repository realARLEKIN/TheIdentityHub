import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";

export function NotFoundPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("notFound.title") }]);
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
      <p className="text-sm font-medium text-muted-foreground">{t("notFound.code")}</p>
      <h1 className="text-2xl font-semibold tracking-tight">{t("notFound.title")}</h1>
      <Button render={<Link to="/" />}>{t("notFound.backHome")}</Button>
    </div>
  );
}
