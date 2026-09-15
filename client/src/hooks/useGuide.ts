import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import guideFr from "@/content/guide/fr.md?raw";
import guideEn from "@/content/guide/en.md?raw";
import { parseGuide, type Guide } from "@/lib/guide";

/** Le guide dans la langue de l'interface (embarqué au build, aucun appel réseau). */
export function useGuide(): Guide {
  const { i18n } = useTranslation();
  const francais = (i18n.resolvedLanguage ?? i18n.language ?? "fr").startsWith("fr");
  return useMemo(() => parseGuide(francais ? guideFr : guideEn), [francais]);
}
