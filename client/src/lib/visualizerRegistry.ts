import { Network, type LucideIcon } from "lucide-react";

/**
 * Visualiseurs de l'application. Une Solution est rattachée à au plus un visualiseur (champ
 * `visualizer`, réglé dans Administration › Solutions) : ce rattachement — et non le nom de la
 * Solution — décide où proposer le raccourci. Miroir de server/src/services/visualizers/keys.ts.
 */
export type VisualizerKey = "isc-identity";

export const VISUALIZERS: Record<VisualizerKey, { labelKey: string; openKey: string; route: string; icon: LucideIcon }> = {
  "isc-identity": { labelKey: "nav.iscIdentity", openKey: "shortcuts.openIscIdentity", route: "/visualizers/isc-identity", icon: Network },
};

export const VISUALIZER_KEYS = Object.keys(VISUALIZERS) as VisualizerKey[];

/** Lien vers le visualiseur pour un environnement : chargement direct si prêt, sinon onglet des appels. */
export function visualizerLink(key: VisualizerKey, environnementId: string, ready: boolean): string {
  const base = `${VISUALIZERS[key].route}?env=${encodeURIComponent(environnementId)}`;
  return ready ? `${base}&autoload=1` : `${base}&tab=calls`;
}
