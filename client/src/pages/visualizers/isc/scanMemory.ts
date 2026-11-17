import type { IscProfileScan } from "@/lib/visualizers";

/**
 * Mémoire de l'onglet Identités, par environnement, le temps de la session : le dernier balayage
 * de profil et le mode affiché survivent à un changement d'onglet ou de menu (le composant est
 * démonté), mais pas à un rechargement. En mémoire seulement : un balayage porte des noms
 * d'identités, il ne va ni en localStorage ni en base.
 */
export type ScanMemory = {
  mode?: "one" | "scan";
  profileId?: string;
  selectedId?: string | null;
  sample?: number;
  onlyIssues?: boolean;
  result?: { profileId: string; scan: IscProfileScan; at: number } | null;
  cell?: { attr: string; column: string } | null;
};

const memory = new Map<string, ScanMemory>();

export const readScanMemory = (environnementId: string): ScanMemory => memory.get(environnementId) ?? {};
export const writeScanMemory = (environnementId: string, patch: Partial<ScanMemory>) => {
  memory.set(environnementId, { ...readScanMemory(environnementId), ...patch });
};

/** Filtre « sources cibles » : une préférence d'affichage (aucune donnée), gardée par environnement. */
export type TargetFilter = { hiddenSources: string[]; hideIdentity: boolean };
const FILTER_KEY = (env: string) => `identityhub.isc.scanTargets.${env}`;
export function readTargetFilter(env: string): TargetFilter {
  try {
    const v = JSON.parse(localStorage.getItem(FILTER_KEY(env)) ?? "null");
    if (v && Array.isArray(v.hiddenSources)) return { hiddenSources: v.hiddenSources.filter((x: unknown) => typeof x === "string"), hideIdentity: Boolean(v.hideIdentity) };
  } catch {
    /* préférence illisible : défaut */
  }
  return { hiddenSources: [], hideIdentity: false };
}
export function writeTargetFilter(env: string, f: TargetFilter) {
  try {
    localStorage.setItem(FILTER_KEY(env), JSON.stringify(f));
  } catch {
    /* sans importance */
  }
}
