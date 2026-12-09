import type { AppSettings } from "@/lib/types";

/** Réglages modifiables dans le formulaire (le logo s'enregistre à part, au téléversement). */
export type SettingsDraft = Pick<
  AppSettings,
  | "primaryColor"
  | "uiContrast"
  | "confirmMethods"
  | "maxIterationItems"
  | "defaultPageSize"
  | "supervisionConcurrency"
  | "bulkConcurrency"
>;

export const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** Borne un entier à [min, max] ; une saisie illisible retombe sur `repli`. */
export function bornerEntier(brut: string | number, min: number, max: number, repli: number): number {
  const n = Number(brut);
  if (brut === "" || !Number.isFinite(n)) return repli;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function egal(a: unknown, b: unknown): boolean {
  // Les méthodes à confirmer forment un ensemble : l'ordre de clic ne compte pas.
  if (Array.isArray(a) && Array.isArray(b)) return [...a].sort().join() === [...b].sort().join();
  return typeof a === "string" && typeof b === "string" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** Les champs dont la valeur saisie diffère de celle enregistrée, dans l'ordre du brouillon. */
export function champsModifies(enregistre: SettingsDraft, saisie: Partial<SettingsDraft>): (keyof SettingsDraft)[] {
  return (Object.keys(saisie) as (keyof SettingsDraft)[]).filter((k) => !egal(saisie[k], enregistre[k]));
}
