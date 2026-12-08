/** Durée d'une animation pilotée en JS : nulle quand le système demande de réduire les animations. */
export function motionMs(ms: number): number {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : ms;
}
