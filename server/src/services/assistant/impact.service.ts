import { prisma } from "../../lib/prisma";
import { KITS, type KitFeature } from "../kits/definitions";
import { etapesSequence, scenariosVisant } from "./deletion.service";

/**
 * Ce qui dépend d'une requête, d'une séquence ou d'une capability, avant de la modifier.
 *
 * Le modèle d'identité, le comparateur et l'agenda des planifications lisent des capabilities
 * précises (`isc.sources.list`…) que des requêtes du catalogue implémentent. Changer le chemin,
 * l'extraction ou le contrat d'une de ces requêtes casse la fonctionnalité sans erreur visible au
 * moment de l'enregistrement : la carte d'action le dit, et le mode automatique ne l'applique pas.
 */

/** Fonctionnalités clés (kits) qui lisent cette capability. */
export function fonctionnalitesDe(key: string): { feature: KitFeature["key"]; kit: string }[] {
  const out: { feature: KitFeature["key"]; kit: string }[] = [];
  for (const kit of Object.values(KITS)) for (const f of kit.features) if (f.catalog.some((c) => c.capability.key === key)) out.push({ feature: f.key, kit: kit.label });
  return out;
}

/** Champs qui changent ce qu'un appel renvoie ; les autres (nom, description, dossier) sont sans effet. */
const SENSIBLES: Record<string, string[]> = {
  request: ["method", "pathTemplate", "headers", "queryParams", "bodyType", "bodyTemplate", "params", "pagination", "extraction", "capabilityId"],
  sequence: ["steps", "capabilityId"],
  capability: ["key", "kind", "contract"],
};

/** Ce qui s'appuie sur l'objet : une fonctionnalité clé (avec ses kits) ou des objets nommés. */
export type ImpactItem = { kind: KitFeature["key"] | "comparatorType" | "sequence" | "widget" | "bulkScenario"; names: string[] };
export type Impact = { impacts: ImpactItem[]; critical: boolean };

export async function impactModification(type: string, id: string, data: Record<string, unknown>): Promise<Impact> {
  const aucun: Impact = { impacts: [], critical: false };
  if (!SENSIBLES[type]?.some((k) => k in data)) return aucun;

  // Capabilities touchées et objets visés par un scénario.
  const cles = new Set<string>();
  const cibles = new Set<string>([id]);
  const sequencesUtilisatrices: string[] = [];
  if (type === "capability") {
    const c = await prisma.apiCapability.findUnique({ where: { id }, select: { key: true } });
    if (c) cles.add(c.key);
  } else if (type === "request") {
    const r = await prisma.apiRequest.findUnique({ where: { id }, select: { solutionId: true, capability: { select: { key: true } } } });
    if (!r) return aucun;
    if (r.capability) cles.add(r.capability.key);
    // Une requête de détail sert aussi la capability de chaque séquence qui l'enchaîne.
    const sequences = (await prisma.apiSequence.findMany({ where: { solutionId: r.solutionId }, include: { capability: { select: { key: true } } } })).filter((s) =>
      etapesSequence(s.steps).some((e) => e.requestId === id)
    );
    for (const s of sequences) {
      sequencesUtilisatrices.push(s.name);
      cibles.add(s.id);
      if (s.capability) cles.add(s.capability.key);
    }
  } else {
    const s = await prisma.apiSequence.findUnique({ where: { id }, select: { capability: { select: { key: true } } } });
    if (s?.capability) cles.add(s.capability.key);
  }

  const fonctionnalites = new Map<KitFeature["key"], Set<string>>();
  for (const { feature, kit } of [...cles].flatMap(fonctionnalitesDe)) fonctionnalites.set(feature, (fonctionnalites.get(feature) ?? new Set()).add(kit));
  const [typesComparateur, widgets, scenarios] = await Promise.all([
    cles.size ? prisma.comparatorType.findMany({ where: { OR: [{ listCapability: { in: [...cles] } }, { detailCapability: { in: [...cles] } }] }, select: { label: true } }) : [],
    cles.size ? prisma.dashboardWidget.findMany({ where: { capabilityKey: { in: [...cles] } }, select: { title: true } }) : [],
    scenariosVisant((c) => Boolean((c.id && cibles.has(c.id)) || (c.kind === "capability" && c.key && cles.has(c.key)))),
  ]);

  const impacts: ImpactItem[] = [
    ...[...fonctionnalites].map(([kind, kits]) => ({ kind, names: [...kits] })),
    { kind: "comparatorType" as const, names: typesComparateur.map((t) => t.label) },
    { kind: "sequence" as const, names: sequencesUtilisatrices },
    { kind: "widget" as const, names: widgets.map((w) => w.title) },
    { kind: "bulkScenario" as const, names: scenarios },
  ].filter((i) => i.names.length);
  return { impacts, critical: fonctionnalites.size > 0 || typesComparateur.length > 0 };
}
