import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { RotateCcw, Upload } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useResetSettings, useSettings, useUpdateSettings } from "@/hooks/useSettings";
import { PageHeader } from "@/components/PageHeader";
import { ColorCustomSwatch, ColorPresets, estCouleurPersonnalisee } from "@/components/ColorPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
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
import { ApiError, uploadLogo } from "@/lib/api";
import { applyContrast } from "@/lib/branding";
import { UI_CONTRAST_LEVELS, type UiContrast } from "@/lib/types";
import { cn } from "@/lib/utils";

export function AdminBrandingPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.administration") }, { label: t("nav.branding") }]);

  const { data: settings, isLoading } = useSettings();
  const updateSettings = useUpdateSettings();
  const resetSettings = useResetSettings();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [primaryColor, setPrimaryColor] = useState("#2563eb");
  const [uploading, setUploading] = useState(false);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);

  useEffect(() => {
    if (settings) setPrimaryColor(settings.primaryColor);
  }, [settings]);

  async function selectContrast(level: UiContrast) {
    // Aperçu immédiat, puis persistance : la valeur enregistrée est réappliquée à chaque
    // démarrage par le BrandingProvider (source de vérité unique = AppSettings).
    applyContrast(level);
    try {
      await updateSettings.mutateAsync({ uiContrast: level });
      toast.success(t("admin.branding.contrastUpdateSuccess"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("admin.branding.updateFailed"));
    }
  }

  async function saveColor() {
    try {
      await updateSettings.mutateAsync({ primaryColor });
      toast.success(t("admin.branding.colorUpdateSuccess"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("admin.branding.updateFailed"));
    }
  }

  async function onLogoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const { path } = await uploadLogo(file);
      await updateSettings.mutateAsync({ logo: path });
      toast.success(t("admin.branding.logoUpdateSuccess"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("admin.branding.uploadFailed"));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function removeLogo() {
    try {
      await updateSettings.mutateAsync({ logo: null });
      toast.success(t("admin.branding.logoRemoveSuccess"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("admin.branding.removeFailed"));
    }
  }

  async function onReset() {
    try {
      const reset = await resetSettings.mutateAsync();
      setPrimaryColor(reset.primaryColor);
      toast.success(t("admin.branding.resetSuccess"));
      setResetDialogOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("admin.branding.resetFailed"));
    }
  }

  if (isLoading || !settings) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader
        title={t("admin.branding.title")}
        description={t("admin.branding.description")}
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

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("admin.branding.primaryColorTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Les propositions d'abord : c'est le chemin court, et elles montrent d'emblée le
              registre de couleurs qui fonctionne dans les deux thèmes. La saisie libre reste
              juste en dessous, sans être reléguée. */}
          <ColorPresets
            value={primaryColor}
            onChange={setPrimaryColor}
            label={t("admin.branding.presetsLabel")}
            trailing={
              <ColorCustomSwatch
                value={primaryColor}
                actif={estCouleurPersonnalisee(primaryColor)}
                onChange={setPrimaryColor}
                ariaLabel={t("admin.branding.customLabel")}
              />
            }
          />

          {/* Le code hexadécimal reste saisissable : la case « + » ouvre le sélecteur du
              système, mais une charte graphique se transmet en toutes lettres. Pas de seconde
              pastille ici — celle de la rangée ci-dessus EST la couleur sur mesure. */}
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-2">
              <Label htmlFor="color-hex">{t("admin.branding.hexLabel")}</Label>
              <Input
                id="color-hex"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="w-32 font-mono uppercase"
                spellCheck={false}
              />
            </div>
            <Button onClick={saveColor} disabled={updateSettings.isPending}>
              {t("common.save")}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("admin.branding.contrastTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">{t("admin.branding.contrastHint")}</p>
          <div className="inline-flex rounded-lg border p-1">
            {UI_CONTRAST_LEVELS.map((level) => {
              const active = settings.uiContrast === level;
              return (
                <button
                  key={level}
                  type="button"
                  onClick={() => selectContrast(level)}
                  disabled={updateSettings.isPending}
                  className={cn(
                    "rounded-md px-4 py-1.5 text-sm font-medium transition-colors",
                    active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
                  )}
                >
                  {t(`admin.branding.contrastLevel.${level}`)}
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("admin.branding.logoTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-4">
            <div className="flex size-16 items-center justify-center rounded-md border bg-muted">
              {settings.logo ? (
                <img src={settings.logo} alt={t("admin.branding.logoAlt")} className="max-h-full max-w-full object-contain" />
              ) : (
                <span className="text-xs text-muted-foreground">{t("common.none")}</span>
              )}
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload /> {settings.logo ? t("admin.branding.logoReplace") : t("common.logoImport")}
              </Button>
              {settings.logo && (
                <Button variant="ghost" onClick={removeLogo}>
                  {t("admin.branding.logoRemove")}
                </Button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept=".png,.jpg,.jpeg,.svg,.webp"
                className="hidden"
                onChange={onLogoSelected}
              />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
