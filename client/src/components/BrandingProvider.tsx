import { useEffect } from "react";
import { useSettings } from "@/hooks/useSettings";
import { applyContrast, applyPrimaryColor } from "@/lib/branding";
import { THEME_PRESETS, useAppTheme } from "@/lib/appTheme";

export function BrandingProvider({ children }: { children: React.ReactNode }) {
  const { data: settings } = useSettings();

  const appTheme = useAppTheme();
  useEffect(() => {
    // Un style d'ambiance impose sa couleur ; sinon, celle du Branding.
    const color = THEME_PRESETS[appTheme].primary ?? settings?.primaryColor;
    if (color) applyPrimaryColor(color);
  }, [appTheme, settings?.primaryColor]);

  useEffect(() => {
    if (settings?.uiContrast) applyContrast(settings.uiContrast);
  }, [settings?.uiContrast]);

  return children;
}
