import { useEffect } from "react";
import { useSettings } from "@/hooks/useSettings";
import { applyContrast, applyPrimaryColor } from "@/lib/branding";

export function BrandingProvider({ children }: { children: React.ReactNode }) {
  const { data: settings } = useSettings();

  useEffect(() => {
    if (settings?.primaryColor) applyPrimaryColor(settings.primaryColor);
  }, [settings?.primaryColor]);

  useEffect(() => {
    if (settings?.uiContrast) applyContrast(settings.uiContrast);
  }, [settings?.uiContrast]);

  return children;
}
