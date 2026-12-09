/** Durée d'une animation pilotée en JS : nulle quand le système demande de réduire les animations. */
export function motionMs(ms: number): number {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : ms;
}

/** Jetons de mouvement côté JS : même valeurs que `--motion-*` et `ease-standard` (index.css). */
export const MOTION = { fast: 120, base: 180, slow: 260 } as const;
export const EASE_STANDARD = "cubic-bezier(0.2, 0, 0, 1)";
