import { SectionTabs } from "@/components/SectionTabs";
import { SETTINGS_TABS } from "@/lib/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { RotateCcw } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useResetSettings } from "@/hooks/useSettings";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ApiError } from "@/lib/api";
import { BrandingSection } from "./settings/BrandingSection";
import { ExecutionSection } from "./settings/ExecutionSection";

/**
 * Paramètres de l'application : l'APPARENCE (couleur, contraste, logo) et l'EXÉCUTION
 * (confirmations, plafonds, parallélisme), réunies sur un seul écran.
 *
 * Elles vivaient dans deux menus distincts alors qu'elles relèvent de la même chose — la
 * configuration globale, la même ligne de base de données (`AppSettings`) et le même bouton de
 * réinitialisation. Deux entrées de menu pour six cartes ne se justifiaient pas.
 *
 * Une seule page qui défile plutôt que des onglets : six cartes se parcourent d'un trait, et
 * un onglet cacherait la moitié des réglages à quelqu'un qui cherche « où se règle ceci ».
 */
export function AdminSettingsPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.settings") }]);

  const resetSettings = useResetSettings();
  const [resetDialogOpen, setResetDialogOpen] = useState(false);

  /** Remet TOUS les réglages à leur valeur d'origine — d'où sa place en tête de page. */
  async function onReset() {
    try {
      await resetSettings.mutateAsync();
      toast.success(t("admin.branding.resetSuccess"));
      setResetDialogOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("admin.branding.resetFailed"));
    }
  }

  return (
    <div className="max-w-2xl space-y-8">
      <SectionTabs entries={SETTINGS_TABS} label={t("nav.settings")} />
      <PageHeader
        title={t("admin.settings.title")}
        description={t("admin.settings.description")}
        actions={
          <AlertDialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
            <AlertDialogTrigger render={<Button variant="outline" />}>
              <RotateCcw /> {t("admin.branding.reset")}
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("admin.branding.resetDialogTitle")}</AlertDialogTitle>
                <AlertDialogDescription>{t("admin.branding.resetDialogDescription")}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                <AlertDialogAction onClick={onReset}>{t("admin.branding.reset")}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        }
      />

      <section className="space-y-3">
        <h2 className="text-sm font-medium text-muted-foreground">{t("admin.settings.appearance")}</h2>
        <BrandingSection />
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-medium text-muted-foreground">{t("admin.settings.execution")}</h2>
        <ExecutionSection />
      </section>
    </div>
  );
}
