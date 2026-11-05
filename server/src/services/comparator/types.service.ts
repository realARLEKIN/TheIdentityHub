import type { ComparatorType } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { badRequest, notFound } from "../../lib/httpError";
import { normalizeRequestBody } from "../apiCatalog/formUrlEncoded";
import { assertCapabilityCoverage, assertTemplatesAreSafe } from "../apiCatalog/validation";
import { COMPARATOR_PACKS, type CatalogEntry, type TypeSeed } from "./packs";
import type { CompareConfig } from "./engine";

/**
 * Types d'objets du comparateur : installation d'un starter pack (appels du catalogue + types),
 * lecture et modification. Les appels restent dans le catalogue, visibles et modifiables comme
 * les autres : changer une version d'API ne demande aucune modification de code.
 */

const arr = (raw: string | null | undefined): string[] => {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};
const parse = <T>(raw: string | null | undefined, fallback: T): T => {
  try {
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

export type ComparatorTypeDto = Omit<ComparatorType, "ignore" | "resolve" | "secrets" | "protectedPaths" | "writableFields" | "writeExtras" | "alwaysInclude"> & {
  ignore: string[];
  resolve: { id: string; name: string }[];
  secrets: string[];
  protectedPaths: string[];
  writableFields: string[] | null;
  writeExtras: Record<string, unknown>;
  alwaysInclude: string[];
  /** Capabilities du type que la Solution n'implémente pas encore. */
  missingCalls: string[];
};

export function toDto(t: ComparatorType, implemented: Set<string>): ComparatorTypeDto {
  const calls = [t.listCapability, t.detailCapability, t.updateCapability, t.createCapability].filter((x): x is string => Boolean(x));
  return {
    ...t,
    ignore: arr(t.ignore),
    resolve: parse(t.resolve, [] as { id: string; name: string }[]),
    secrets: arr(t.secrets),
    protectedPaths: arr(t.protectedPaths),
    writableFields: t.writableFields ? arr(t.writableFields) : null,
    writeExtras: parse(t.writeExtras, {} as Record<string, unknown>),
    alwaysInclude: arr(t.alwaysInclude),
    missingCalls: calls.filter((c) => !implemented.has(c)),
  };
}

export const compareConfig = (t: ComparatorTypeDto): CompareConfig => ({
  matchPath: t.matchPath,
  idPath: t.idPath,
  ignore: t.ignore,
  resolve: t.resolve,
  secrets: t.secrets,
  listKey: t.listKey,
});

/** Capabilities implémentées par la Solution (requête ou séquence). */
async function implementedCapabilities(solutionId: string): Promise<Set<string>> {
  const [requests, sequences] = await Promise.all([
    prisma.apiRequest.findMany({ where: { solutionId, capabilityId: { not: null } }, select: { capability: { select: { cle: true } } } }),
    prisma.apiSequence.findMany({ where: { solutionId, capabilityId: { not: null } }, select: { capability: { select: { cle: true } } } }),
  ]);
  return new Set([...requests, ...sequences].map((r) => r.capability?.cle).filter((x): x is string => Boolean(x)));
}

export async function listTypes(solutionId: string): Promise<ComparatorTypeDto[]> {
  const [types, implemented] = await Promise.all([
    prisma.comparatorType.findMany({ where: { solutionId }, orderBy: [{ ordre: "asc" }, { label: "asc" }] }),
    implementedCapabilities(solutionId),
  ]);
  return types.map((t) => toDto(t, implemented));
}

export async function getType(id: string): Promise<ComparatorTypeDto> {
  const t = await prisma.comparatorType.findUnique({ where: { id } });
  if (!t) throw notFound("Type d'objet");
  return toDto(t, await implementedCapabilities(t.solutionId));
}

/** Ajoute à la Solution un appel du catalogue s'il n'y est pas encore (capability réutilisée si elle existe). */
async function installCall(solutionId: string, folderId: string, entry: CatalogEntry, ordre: number, implemented: Set<string>): Promise<"created" | "already"> {
  const cle = entry.capability.cle;
  if (implemented.has(cle)) return "already";
  let capability = await prisma.apiCapability.findUnique({ where: { cle } });
  if (!capability) {
    capability = await prisma.apiCapability.create({
      data: { cle, label: entry.capability.label, description: entry.capability.description, kind: entry.capability.kind, contract: JSON.stringify(entry.capability.contract) },
    });
  }
  const r = entry.request;
  assertTemplatesAreSafe(r);
  assertCapabilityCoverage(capability.contract, r.extraction, cle);
  const exists = async (n: string) => Boolean(await prisma.apiRequest.findFirst({ where: { solutionId, nom: n } }));
  let nom = r.nom;
  for (let n = 2; await exists(nom); n++) nom = `${r.nom} (${n})`;
  await prisma.apiRequest.create({
    data: {
      solutionId,
      folderId,
      capabilityId: capability.id,
      nom,
      description: r.description,
      ordre,
      method: r.method,
      pathTemplate: r.pathTemplate,
      headers: JSON.stringify(r.headers),
      queryParams: JSON.stringify(r.queryParams),
      bodyType: r.bodyType,
      bodyTemplate: normalizeRequestBody(r.bodyType, r.bodyTemplate),
      params: JSON.stringify(r.params),
      pagination: JSON.stringify(r.pagination),
      extraction: JSON.stringify(r.extraction),
      requiresConfirmation: r.requiresConfirmation,
      expectedStatus: r.expectedStatus ?? null,
    },
  });
  implemented.add(cle);
  return "created";
}

const seedData = (s: TypeSeed) => ({
  cle: s.cle,
  label: s.label,
  listCapability: s.listCapability,
  detailCapability: s.detailCapability ?? null,
  matchPath: s.matchPath,
  idPath: s.idPath,
  listKey: s.listKey ?? "name",
  ignore: JSON.stringify(s.ignore),
  resolve: JSON.stringify(s.resolve ?? []),
  secrets: JSON.stringify(s.secrets ?? []),
  protectedPaths: JSON.stringify(s.protectedPaths ?? []),
  updateCapability: s.updateCapability ?? null,
  updateMode: s.updateMode,
  writableFields: s.writableFields ? JSON.stringify(s.writableFields) : null,
  createCapability: s.createCapability ?? null,
  writeExtras: JSON.stringify(s.writeExtras ?? {}),
  alwaysInclude: JSON.stringify(s.alwaysInclude ?? []),
  writeStatus: s.writeStatus,
  note: s.note,
});

/**
 * Installe un starter pack : appels manquants (dans un dossier dédié du catalogue) et types
 * d'objets absents. Un type déjà présent (même clé) est respecté : l'utilisateur a pu l'adapter.
 * L'alignement reste désactivé : il s'active type par type, une fois l'API vérifiée.
 */
export async function installPack(solutionId: string, packKey: keyof typeof COMPARATOR_PACKS) {
  const pack = COMPARATOR_PACKS[packKey];
  if (!pack) throw badRequest("Pack inconnu");
  const solution = await prisma.solution.findUnique({ where: { id: solutionId } });
  if (!solution) throw badRequest("Solution inconnue");

  const implemented = await implementedCapabilities(solutionId);
  let folder = await prisma.apiRequestFolder.findFirst({ where: { solutionId, parentId: null, nom: pack.folder } });
  const calls: { cle: string; outcome: "created" | "already" | "error"; message?: string }[] = [];
  for (const [i, entry] of pack.catalog.entries()) {
    try {
      if (!implemented.has(entry.capability.cle) && !folder) {
        const last = await prisma.apiRequestFolder.findFirst({ where: { solutionId, parentId: null }, orderBy: { ordre: "desc" } });
        folder = await prisma.apiRequestFolder.create({ data: { solutionId, parentId: null, nom: pack.folder, ordre: (last?.ordre ?? -1) + 1 } });
      }
      calls.push({ cle: entry.capability.cle, outcome: await installCall(solutionId, folder?.id ?? "", entry, i, implemented) });
    } catch (err) {
      calls.push({ cle: entry.capability.cle, outcome: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  const existing = new Set((await prisma.comparatorType.findMany({ where: { solutionId }, select: { cle: true } })).map((t) => t.cle));
  const types: { cle: string; outcome: "created" | "already" }[] = [];
  for (const [i, seed] of pack.types.entries()) {
    if (existing.has(seed.cle)) {
      types.push({ cle: seed.cle, outcome: "already" });
      continue;
    }
    await prisma.comparatorType.create({ data: { solutionId, ordre: i, ...seedData(seed) } });
    types.push({ cle: seed.cle, outcome: "created" });
  }
  return { calls, types };
}
