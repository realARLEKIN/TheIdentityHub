import { prisma } from "../lib/prisma";
import {
  DEFAULT_CONFIRM_METHODS,
  DEFAULT_CSV_FLOW_CONCURRENCY,
  DEFAULT_MAX_ITERATION_ITEMS,
  DEFAULT_SUPERVISION_CONCURRENCY,
} from "../schemas/appSettings.schema";

export const SETTINGS_ID = "default";

/**
 * Méthodes HTTP demandant confirmation avant exécution (config globale).
 *
 * En cas de contenu illisible en base, on retombe sur le défaut plutôt que de lever :
 * une config corrompue ne doit pas *désarmer* les confirmations — le mode dégradé le plus
 * sûr est celui qui en demande le plus.
 */
export function parseConfirmMethods(raw: string | null | undefined): string[] {
  if (!raw) return [...DEFAULT_CONFIRM_METHODS];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.some((m) => typeof m !== "string")) {
      return [...DEFAULT_CONFIRM_METHODS];
    }
    return parsed as string[];
  } catch {
    return [...DEFAULT_CONFIRM_METHODS];
  }
}

export async function getConfirmMethods(): Promise<string[]> {
  const settings = await prisma.appSettings.findUnique({ where: { id: SETTINGS_ID } });
  return parseConfirmMethods(settings?.confirmMethods);
}

/**
 * Plafond du nombre d'items récupérés (pagination d'une requête, lignes itérées d'une
 * séquence) — 0 = pas de limite. Résolue à chaque exécution (jamais figée en base) pour
 * qu'un changement de config globale s'applique immédiatement aux requêtes déjà enregistrées,
 * comme `getConfirmMethods`.
 */
export function parseMaxIterationItems(raw: number | null | undefined): number {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 0 ? raw : DEFAULT_MAX_ITERATION_ITEMS;
}

export async function getMaxIterationItems(): Promise<number> {
  const settings = await prisma.appSettings.findUnique({ where: { id: SETTINGS_ID } });
  return parseMaxIterationItems(settings?.maxIterationItems);
}

/**
 * Nombre de capabilities appelées en parallèle par une exécution de tableaux de bord.
 *
 * Résolu à chaque exécution, comme les autres réglages d'exécution. Une valeur illisible
 * retombe sur le défaut : une config corrompue ne doit pas lever le plafond de parallélisme,
 * le mode dégradé sûr étant celui qui sollicite le moins le tenant appelé.
 */
export function parseSupervisionConcurrency(raw: number | null | undefined): number {
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1) return DEFAULT_SUPERVISION_CONCURRENCY;
  return Math.min(raw, 16);
}

export async function getSupervisionConcurrency(): Promise<number> {
  const settings = await prisma.appSettings.findUnique({ where: { id: SETTINGS_ID } });
  return parseSupervisionConcurrency(settings?.supervisionConcurrency);
}

/** Lignes d'un fichier CSV traitées en parallèle par un flux (même logique de repli). */
export function parseCsvFlowConcurrency(raw: number | null | undefined): number {
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1) return DEFAULT_CSV_FLOW_CONCURRENCY;
  return Math.min(raw, 16);
}

export async function getCsvFlowConcurrency(): Promise<number> {
  const settings = await prisma.appSettings.findUnique({ where: { id: SETTINGS_ID } });
  return parseCsvFlowConcurrency(settings?.csvFlowConcurrency);
}
