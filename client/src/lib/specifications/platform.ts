import type { TFunction, TOptions } from "i18next";
import type { SpecPlatform } from "./types";

/**
 * Les textes d'une spécification sont écrits pour ISC. `specifications.saviynt.*` ne contient que ceux
 * qui ne valent pas pour Saviynt ; les autres sont repris tels quels.
 */
export function platformT(t: TFunction, platform: SpecPlatform): TFunction {
  if (platform === "isc") return t;
  return ((key: unknown, options?: TOptions) => {
    if (typeof key !== "string" || !key.startsWith("specifications.")) return t(key as string, options);
    // Notes de configuration du modèle standard : elles décrivent des réglages d'ISC.
    if (/^specifications\.standard\..+\.platform$/.test(key)) return "";
    return t([key.replace("specifications.", "specifications.saviynt."), key], options);
  }) as TFunction;
}

/** Lu sur un tenant ; `isReplaceableId` : lu, ou posé par le modèle. Ce qui a été ajouté à la main n'est ni l'un ni l'autre. */
export const isReadId = (id: string) => /^(isc|sav):/.test(id);
export const isReplaceableId = (id: string) => /^(isc:|sav:|standard-)/.test(id);

/** Sections que la lecture d'un tenant Saviynt remplit ; les autres partent du modèle standard. */
export const SAVIYNT_FINDINGS = ["sources", "flows", "profiles", "attributes", "rules", "policies", "sync", "workflows", "unplaced", "schedules", "contracts"];
