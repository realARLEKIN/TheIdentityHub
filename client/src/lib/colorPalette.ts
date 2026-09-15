// Palette utilisée pour attribuer automatiquement une couleur aux nouvelles zones (cycle séquentiel).
export const ZONE_COLOR_PALETTE = [
  "#2563eb", // bleu
  "#f97316", // orange
  "#16a34a", // vert
  "#9333ea", // violet
  "#dc2626", // rouge
  "#0891b2", // cyan
  "#ca8a04", // ambre
  "#db2777", // rose
  "#4f46e5", // indigo
  "#65a30d", // citron vert
];

export function nextZoneColor(existingCount: number): string {
  return ZONE_COLOR_PALETTE[existingCount % ZONE_COLOR_PALETTE.length];
}
