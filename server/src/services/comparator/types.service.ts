import type { ComparatorType } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { badRequest, notFound } from "../../lib/httpError";
import { msg } from "../../lib/i18nMessage";
import { normalizeRequestBody } from "../apiCatalog/formUrlEncoded";
import { assertCapabilityCoverage, assertTemplatesAreSafe } from "../apiCatalog/validation";
import { COMPARATOR_PACKS, RETIRED_PACK_ITEMS, type CatalogEntry, type TypeSeed } from "./packs";
import type { CompareConfig, ListDelta } from "./engine";
import type { ReferenceSpec } from "./references";
import { otherFeatureFolders, SHARED_FOLDER, usedElsewhere } from "../kits/definitions";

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

/**
 * Objets rangés sous un parent (ex. états de cycle de vie sous un profil d'identité) : les parents
 * sont listés, puis les objets de chacun (paramètre `param` = id du parent). Un objet porte alors
 * `__parent` { id, name } et `__match` « parent › nom », sur lequel il est apparié.
 */
export type ParentSpec = { listCapability: string; param: string; matchPath: string; idPath: string; label: string };
export const PARENT_KEY = "__parent";
export const MATCH_KEY = "__match";

export type ComparatorTypeDto = Omit<ComparatorType, "ignore" | "resolve" | "secrets" | "protectedPaths" | "writableFields" | "writeExtras" | "alwaysInclude" | "parent" | "referenceLookup" | "listDeltas"> & {
  parent: ParentSpec | null;
  /** Listes écrites par ajouts / retraits plutôt qu'entières. */
  listDeltas: ListDelta[];
  /** Références rebranchées par leur nom sur la cible avant une écriture. */
  referenceLookup: ReferenceSpec | null;
  ignore: string[];
  resolve: { id: string; name: string }[];
  secrets: string[];
  protectedPaths: string[];
  writableFields: string[] | null;
  writeExtras: Record<string, unknown>;
  alwaysInclude: string[];
  /** Capabilities du type que la Solution n'implémente pas encore. */
  missingCalls: string[];
  /** Pack d'origine (d'après ses appels), null pour un type créé à la main. */
  pack: "isc" | "saviynt" | null;
};

export function toDto(t: ComparatorType, implemented: Set<string>): ComparatorTypeDto {
  const parent = parse<ParentSpec | null>(t.parent, null);
  const referenceLookup = parse<ReferenceSpec | null>(t.referenceLookup, null);
  const lookups = Object.values(referenceLookup?.kinds ?? {}).flatMap((k) => [k.list, k.find, k.get]);
  const calls = [...new Set([parent?.listCapability, t.listCapability, t.detailCapability, t.updateCapability, t.createCapability, t.deleteCapability, ...lookups].filter((x): x is string => Boolean(x)))];
  return {
    ...t,
    parent,
    referenceLookup,
    listDeltas: parse<ListDelta[]>(t.listDeltas, []),
    ignore: arr(t.ignore),
    resolve: parse(t.resolve, [] as { id: string; name: string }[]),
    secrets: arr(t.secrets),
    protectedPaths: arr(t.protectedPaths),
    writableFields: t.writableFields ? arr(t.writableFields) : null,
    writeExtras: parse(t.writeExtras, {} as Record<string, unknown>),
    alwaysInclude: arr(t.alwaysInclude),
    missingCalls: calls.filter((c) => !implemented.has(c)),
    pack: packOfType(t),
  };
}

export const compareConfig = (t: ComparatorTypeDto): CompareConfig => ({
  // Sous un parent, deux objets de même nom vivent sous des parents différents : apparier sur « parent › nom ».
  matchPath: t.parent ? MATCH_KEY : t.matchPath,
  idPath: t.idPath,
  ignore: t.parent ? [...t.ignore, PARENT_KEY, MATCH_KEY] : t.ignore,
  resolve: t.resolve,
  secrets: t.secrets,
  listKey: t.listKey,
});

/** Capabilities implémentées par la Solution (requête ou séquence). */
export async function implementedCapabilities(solutionId: string): Promise<Set<string>> {
  const [requests, sequences] = await Promise.all([
    prisma.apiRequest.findMany({ where: { solutionId, capabilityId: { not: null } }, select: { capability: { select: { key: true } } } }),
    prisma.apiSequence.findMany({ where: { solutionId, capabilityId: { not: null } }, select: { capability: { select: { key: true } } } }),
  ]);
  return new Set([...requests, ...sequences].map((r) => r.capability?.key).filter((x): x is string => Boolean(x)));
}

export async function listTypes(solutionId: string): Promise<ComparatorTypeDto[]> {
  const [types, implemented] = await Promise.all([
    prisma.comparatorType.findMany({ where: { solutionId }, orderBy: [{ position: "asc" }, { label: "asc" }] }),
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
export async function installCall(solutionId: string, folderId: string, entry: CatalogEntry, position: number, implemented: Set<string>, refresh = false): Promise<"created" | "already" | "updated"> {
  const key = entry.capability.key;
  if (implemented.has(key)) {
    if (!refresh || !folderId) return "already";
    // Mise à jour : seule la requête que le pack a posée dans SON dossier est réécrite ; une
    // requête de l'utilisateur qui implémente la même capability ailleurs reste intacte.
    const own = await prisma.apiRequest.findFirst({ where: { solutionId, folderId, capability: { key } } });
    if (!own) return "already";
    const r = entry.request;
    assertTemplatesAreSafe(r);
    assertCapabilityCoverage(JSON.stringify(entry.capability.contract), r.extraction, key);
    await prisma.apiRequest.update({
      where: { id: own.id },
      data: {
        description: r.description,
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
    return "updated";
  }
  let capability = await prisma.apiCapability.findUnique({ where: { key } });
  if (!capability) {
    capability = await prisma.apiCapability.create({
      data: { key, label: entry.capability.label, description: entry.capability.description, kind: entry.capability.kind, contract: JSON.stringify(entry.capability.contract) },
    });
  }
  const r = entry.request;
  assertTemplatesAreSafe(r);
  assertCapabilityCoverage(capability.contract, r.extraction, key);
  const exists = async (n: string) => Boolean(await prisma.apiRequest.findFirst({ where: { solutionId, name: n } }));
  let name = r.name;
  for (let n = 2; await exists(name); n++) name = `${r.name} (${n})`;
  await prisma.apiRequest.create({
    data: {
      solutionId,
      folderId,
      capabilityId: capability.id,
      name,
      description: r.description,
      position,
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
  implemented.add(key);
  return "created";
}

/** Alignement présélectionné à l'installation : le type a un appel de mise à jour et une API d'écriture. */
export const alignByDefault = (s: Pick<TypeSeed, "writeStatus" | "updateCapability">) => s.writeStatus !== "unsupported" && Boolean(s.updateCapability);
export const writeEnabledOnRefresh = (row: { writeStatus: string; writeEnabled: boolean }, seed: Pick<TypeSeed, "writeStatus" | "updateCapability">) =>
  seed.writeStatus === "unsupported" ? false : row.writeStatus === "toVerify" && seed.writeStatus === "supported" ? alignByDefault(seed) || row.writeEnabled : row.writeEnabled;

const seedData = (s: TypeSeed) => ({
  key: s.key,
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
  deleteCapability: s.deleteCapability ?? null,
  parent: s.parent ? JSON.stringify(s.parent) : null,
  referenceLookup: s.referenceLookup ? JSON.stringify(s.referenceLookup) : null,
  listDeltas: s.listDeltas?.length ? JSON.stringify(s.listDeltas) : null,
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
export async function installPack(solutionId: string, packKey: keyof typeof COMPARATOR_PACKS, refresh = false) {
  const pack = COMPARATOR_PACKS[packKey];
  if (!pack) throw badRequest("Pack inconnu");
  const solution = await prisma.solution.findUnique({ where: { id: solutionId } });
  if (!solution) throw badRequest("Solution inconnue");
  // Le pack d'une autre plateforme n'a rien à faire ici (sources SailPoint sur une Solution Saviynt…).
  const platform = await detectPlatform(solutionId);
  if (platform && platform !== packKey) {
    throw badRequest(`Ce pack ne correspond pas à la plateforme de la Solution (${platform})`, msg("comparator.errors.wrongPack", { pack: COMPARATOR_PACKS[packKey].label, platform: COMPARATOR_PACKS[platform].label }));
  }

  const implemented = await implementedCapabilities(solutionId);
  let folder = await prisma.apiRequestFolder.findFirst({ where: { solutionId, parentId: null, name: pack.folder } });
  const calls: { key: string; outcome: "created" | "already" | "updated" | "removed" | "error"; message?: string }[] = [];
  for (const [i, entry] of pack.catalog.entries()) {
    try {
      if (!implemented.has(entry.capability.key) && !folder) {
        const last = await prisma.apiRequestFolder.findFirst({ where: { solutionId, parentId: null }, orderBy: { position: "desc" } });
        folder = await prisma.apiRequestFolder.create({ data: { solutionId, parentId: null, name: pack.folder, position: (last?.position ?? -1) + 1 } });
      }
      calls.push({ key: entry.capability.key, outcome: await installCall(solutionId, folder?.id ?? "", entry, i, implemented, refresh) });
    } catch (err) {
      calls.push({ key: entry.capability.key, outcome: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  const existingRows = await prisma.comparatorType.findMany({ where: { solutionId } });
  const existing = new Set(existingRows.map((t) => t.key));
  const types: { key: string; outcome: "created" | "already" | "updated" | "removed" }[] = [];
  for (const [i, seed] of pack.types.entries()) {
    if (existing.has(seed.key)) {
      if (!refresh) {
        types.push({ key: seed.key, outcome: "already" });
        continue;
      }
      // Réglages du pack réappliqués ; l'interrupteur d'alignement de l'utilisateur est conservé,
      // sauf si le type n'a plus d'API d'écriture, ou s'il passe de « à vérifier » à « pris en
      // charge » : il s'aligne alors par défaut, comme sur une installation neuve.
      const row = existingRows.find((t) => t.key === seed.key)!;
      await prisma.comparatorType.update({
        where: { id: row.id },
        data: { ...seedData(seed), writeEnabled: writeEnabledOnRefresh(row, seed) },
      });
      types.push({ key: seed.key, outcome: "updated" });
      continue;
    }
    await prisma.comparatorType.create({ data: { solutionId, position: i, ...seedData(seed), writeEnabled: alignByDefault(seed) } });
    types.push({ key: seed.key, outcome: "created" });
  }

  // Éléments qu'une ancienne version du pack installait sans API officielle derrière : retirés à la
  // mise à jour, mais seulement s'ils sont restés tels que le pack les a posés (même appel de liste,
  // requête dans le dossier du pack). Un type que l'utilisateur a rebranché ailleurs est gardé.
  if (refresh) {
    const retired = RETIRED_PACK_ITEMS[packKey] ?? { types: [], calls: [] };
    for (const row of existingRows) {
      if (retired.types.includes(row.key) && retired.calls.includes(row.listCapability)) {
        await prisma.comparatorType.delete({ where: { id: row.id } });
        types.push({ key: row.key, outcome: "removed" });
      }
    }
    if (folder) {
      for (const key of retired.calls) {
        const own = await prisma.apiRequest.findMany({ where: { solutionId, folderId: folder.id, capability: { key } } });
        for (const r of own) await prisma.apiRequest.delete({ where: { id: r.id } });
        if (own.length) calls.push({ key, outcome: "removed" });
      }
    }
  }
  return { calls, types };
}

/* ─── Plateforme de la Solution ─── */

export type PackKey = keyof typeof COMPARATOR_PACKS;

/**
 * Plateforme d'une Solution, pour ne proposer (et n'accepter) que le pack qui lui correspond :
 * des sources ou transforms SailPoint n'ont aucun sens sur une Solution Saviynt.
 * Indices, par ordre de fiabilité : visualiseur rattaché, nom / URL / méthode d'authentification,
 * puis chemins des requêtes du catalogue (hors dossier du comparateur, qu'un pack posé par erreur
 * ne doit pas pouvoir « confirmer »). Indices contradictoires ou absents : null (les deux packs restent proposés).
 */
export async function detectPlatform(solutionId: string): Promise<PackKey | null> {
  const s = await prisma.solution.findUnique({ where: { id: solutionId }, include: { authMethod: { select: { name: true } } } });
  if (!s) return null;
  if (s.visualizer === "isc-identity") return "isc";
  // Chaque indice est lu SÉPARÉMENT, du plus fiable au moins fiable : le nom de la Solution prime
  // sur celui de sa méthode d'authentification (une méthode « ISC OAuth » réutilisée par une
  // Solution Saviynt ne doit pas la faire passer pour SailPoint).
  for (const text of [s.name, `${s.formatUrlApi} ${s.formatUrlTenant}`, s.authMethod?.name ?? ""]) {
    const sav = /saviynt|\/ECM\b/i.test(text);
    const isc = /sailpoint|identitynow|\bISC\b/i.test(text);
    if (sav !== isc) return sav ? "saviynt" : "isc";
  }

  const packFolders = await prisma.apiRequestFolder.findMany({ where: { solutionId, parentId: null, name: { in: [...Object.values(COMPARATOR_PACKS).map((p) => p.folder), SHARED_FOLDER] } }, select: { id: true } });
  const exclude = packFolders.map((f) => f.id);
  const paths = await prisma.apiRequest.findMany({ where: { solutionId, NOT: { folderId: { in: exclude } } }, select: { pathTemplate: true } });
  const savCount = paths.filter((p) => /^\/?ECM\//i.test(p.pathTemplate)).length;
  // ISC : anciens chemins versionnés en tête (/v3, /beta, /v2024…) ou Identity Security API (/sources/v1…).
  const iscCount = paths.filter((p) => /^\/?(v3|beta|v20\d\d)\//i.test(p.pathTemplate) || /^\/?(?!api\/)[a-z][a-z-]*\/v\d+(\/|$|\?)/i.test(p.pathTemplate)).length;
  if (savCount > iscCount * 3 && savCount > 0) return "saviynt";
  if (iscCount > savCount * 3 && iscCount > 0) return "isc";
  return null;
}

/** Pack d'origine d'un type, d'après ses appels (`isc.*` / `sav.*`). */
export function packOfType(t: { listCapability: string }): PackKey | null {
  for (const [key, pack] of Object.entries(COMPARATOR_PACKS) as [PackKey, (typeof COMPARATOR_PACKS)[PackKey]][]) {
    if (pack.catalog.some((c) => c.capability.key === t.listCapability) || (RETIRED_PACK_ITEMS[key]?.calls ?? []).includes(t.listCapability)) return key;
  }
  return null;
}

/**
 * Retire d'une Solution ce qu'un pack y a installé : ses types d'objets (tant qu'ils lisent encore
 * par les appels du pack) et les requêtes qu'il a posées dans son dossier. Les requêtes écrites par
 * l'utilisateur, et celles que le pack a seulement réutilisées ailleurs, ne sont jamais touchées.
 */
export async function uninstallPack(solutionId: string, packKey: PackKey) {
  const pack = COMPARATOR_PACKS[packKey];
  if (!pack) throw badRequest("Pack inconnu");
  const callKeys = [...pack.catalog.map((c) => c.capability.key), ...(RETIRED_PACK_ITEMS[packKey]?.calls ?? [])];
  const typeKeys = new Set([...pack.types.map((t) => t.key), ...(RETIRED_PACK_ITEMS[packKey]?.types ?? [])]);

  const types = await prisma.comparatorType.findMany({ where: { solutionId } });
  const removedTypes: string[] = [];
  for (const t of types) {
    if (typeKeys.has(t.key) && callKeys.includes(t.listCapability)) {
      await prisma.comparatorType.delete({ where: { id: t.id } });
      removedTypes.push(t.key);
    }
  }

  const removedCalls: string[] = [];
  const folder = await prisma.apiRequestFolder.findFirst({ where: { solutionId, parentId: null, name: pack.folder } });
  if (folder) {
    const own = await prisma.apiRequest.findMany({ where: { solutionId, folderId: folder.id, capability: { key: { in: callKeys } } }, select: { id: true, name: true, capability: { select: { key: true } } } });
    // Un appel que le pack a posé mais qu'une autre fonctionnalité utilise aussi (ISC : liste des
    // sources et des transforms, lue par le visualiseur) n'est pas supprimé : il passe dans le
    // dossier des appels partagés, pour ne pas casser cette autre fonctionnalité.
    // Seulement si cette autre fonctionnalité est en place sur la Solution (visualiseur rattaché ou
    // son dossier présent) : un pack posé sur la mauvaise plateforme est retiré en entier.
    const solution = await prisma.solution.findUnique({ where: { id: solutionId }, select: { visualizer: true } });
    const otherFolders = await prisma.apiRequestFolder.count({ where: { solutionId, parentId: null, name: { in: otherFeatureFolders("comparator") } } });
    const shared = solution?.visualizer || otherFolders > 0 ? usedElsewhere("comparator") : new Set<string>();
    let sharedFolder: { id: string } | null = null;
    for (const r of own) {
      if (r.capability && shared.has(r.capability.key)) {
        sharedFolder ??= await prisma.apiRequestFolder.findFirst({ where: { solutionId, parentId: null, name: SHARED_FOLDER } });
        if (!sharedFolder) {
          const last = await prisma.apiRequestFolder.findFirst({ where: { solutionId, parentId: null }, orderBy: { position: "desc" } });
          sharedFolder = await prisma.apiRequestFolder.create({ data: { solutionId, parentId: null, name: SHARED_FOLDER, position: (last?.position ?? -1) + 1 } });
        }
        await prisma.apiRequest.update({ where: { id: r.id }, data: { folderId: sharedFolder.id } });
        continue;
      }
      await prisma.apiRequest.delete({ where: { id: r.id } });
      removedCalls.push(r.name);
    }
    // Dossier vidé (et sans sous-dossier) : retiré aussi, il n'était là que pour le pack.
    const [left, sub] = await Promise.all([prisma.apiRequest.count({ where: { folderId: folder.id } }), prisma.apiRequestFolder.count({ where: { parentId: folder.id } })]);
    if (left === 0 && sub === 0) await prisma.apiRequestFolder.delete({ where: { id: folder.id } });
  }
  return { types: removedTypes, calls: removedCalls };
}
