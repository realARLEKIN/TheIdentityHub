import { prisma } from "../../lib/prisma";
import type { VisualizerKey } from "./keys";
import { ISC_STARTER_PACK } from "./isc/starterPack";

/** Capabilities sans lesquelles un visualiseur ne peut pas charger son modèle. */
export const VISUALIZER_REQUIRED: Record<VisualizerKey, string[]> = {
  "isc-identity": ISC_STARTER_PACK.filter((e) => e.required).map((e) => e.capability.key),
};

export type VisualizerAvailability = { solutionId: string; visualizer: VisualizerKey; ready: boolean; missing: number };

/**
 * Pour chaque Solution rattachée à un visualiseur : ses appels obligatoires sont-ils dans le
 * catalogue (requête ou séquence implémentant chaque capability) ? Une seule passe en base,
 * pour toutes les Solutions — l'écran des clients l'interroge une fois.
 */
export async function visualizerAvailability(): Promise<VisualizerAvailability[]> {
  const solutions = await prisma.solution.findMany({ where: { visualizer: { not: null } }, select: { id: true, visualizer: true } });
  if (!solutions.length) return [];
  const cles = [...new Set(Object.values(VISUALIZER_REQUIRED).flat())];
  const caps = await prisma.apiCapability.findMany({ where: { key: { in: cles } }, select: { id: true, key: true } });
  const cleById = new Map(caps.map((c) => [c.id, c.key]));
  const ids = caps.map((c) => c.id);
  const solutionIds = solutions.map((s) => s.id);
  const [reqs, seqs] = await Promise.all([
    prisma.apiRequest.findMany({ where: { solutionId: { in: solutionIds }, capabilityId: { in: ids } }, select: { solutionId: true, capabilityId: true } }),
    prisma.apiSequence.findMany({ where: { solutionId: { in: solutionIds }, capabilityId: { in: ids } }, select: { solutionId: true, capabilityId: true } }),
  ]);
  const implemented = new Map<string, Set<string>>();
  for (const r of [...reqs, ...seqs]) {
    const key = r.capabilityId ? cleById.get(r.capabilityId) : undefined;
    if (key) (implemented.get(r.solutionId) ?? implemented.set(r.solutionId, new Set()).get(r.solutionId)!).add(key);
  }
  return solutions.map((s) => {
    const key = s.visualizer as VisualizerKey;
    const required = VISUALIZER_REQUIRED[key] ?? [];
    const have = implemented.get(s.id) ?? new Set();
    const missing = required.filter((c) => !have.has(c)).length;
    return { solutionId: s.id, visualizer: key, ready: missing === 0, missing };
  });
}
