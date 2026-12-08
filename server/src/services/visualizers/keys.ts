/**
 * Visualiseurs connus. Une Solution est rattachée à au plus UN visualiseur (champ `visualizer`) :
 * c'est ce rattachement explicite — et non le nom de la Solution — qui décide où proposer le
 * raccourci vers le visualiseur. Un futur visualiseur (Saviynt…) ajoute sa clé ici.
 */
export const VISUALIZER_KEYS = ["isc-identity"] as const;
export type VisualizerKey = (typeof VISUALIZER_KEYS)[number];
