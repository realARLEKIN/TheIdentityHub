import { useTranslation } from "react-i18next";
import { useSettings } from "@/hooks/useSettings";
import { cn } from "@/lib/utils";
import appLogo from "@/assets/app-logo.png";

/**
 * Logo : celui du Branding s'il est défini (l'organisation qui déploie l'outil), sinon le
 * logo de l'application — la même image que l'icône de l'exécutable (`build/icon.png`).
 *
 * `brandable={false}` force le logo de l'application : l'écran de bienvenue présente
 * l'application elle-même, pas l'habillage choisi ensuite.
 */
export function AppLogo({ className, brandable = true }: { className?: string; brandable?: boolean }) {
  const { t } = useTranslation();
  const { data: settings } = useSettings();
  const src = brandable && settings?.logo ? settings.logo : appLogo;

  return <img src={src} alt={t("app.name")} className={cn("shrink-0 rounded-md object-contain", className)} />;
}
