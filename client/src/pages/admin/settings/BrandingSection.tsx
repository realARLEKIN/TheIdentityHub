import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Upload } from "lucide-react";
import { useSettings, useUpdateSettings } from "@/hooks/useSettings";
import { ColorCustomSwatch, ColorPresets, estCouleurPersonnalisee } from "@/components/ColorPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, uploadLogo } from "@/lib/api";
import { applyContrast } from "@/lib/branding";
import { THEME_PRESETS, useAppTheme } from "@/lib/appTheme";
import { UI_CONTRAST_LEVELS, type UiContrast } from "@/lib/types";
import { useApiErrorMessage } from "@/lib/i18nMessage";

/**
 * Apparence : couleur, contraste, logo — la moitié « identité visuelle » des Paramètres.
 *
 * Extraite de l'ancienne page Branding telle quelle : c'est la même configuration, elle a
 * seulement cessé de mériter un menu à elle. Le bouton de réinitialisation remonte à la page
 * qui l'accueille, car il remet à zéro TOUS les réglages, pas seulement l'apparence.
 */
export function BrandingSection() {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const { data: settings, isLoading } = useSettings();
  const updateSettings = useUpdateSettings();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const appTheme = useAppTheme();

  const [primaryColor, setPrimaryColor] = useState("#2563eb");
  const [uploading, setUploading] = useState(false);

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
      toast.error(apiError(err, "admin.branding.uploadFailed"));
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

  if (isLoading || !settings) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("admin.branding.primaryColorTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {THEME_PRESETS[appTheme].primary && (
            <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
              {t("admin.branding.themeOverrides", { name: t(`appTheme.${appTheme}`) })}
            </p>
          )}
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
          <ToggleGroup
            value={settings.uiContrast}
            onValueChange={selectContrast}
            disabled={updateSettings.isPending}
            aria-label={t("admin.branding.contrastTitle")}
          >
            {UI_CONTRAST_LEVELS.map((level) => (
              <ToggleGroupItem key={level} value={level} className="px-4">
                {t(`admin.branding.contrastLevel.${level}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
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
