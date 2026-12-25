import { prisma } from "../../lib/prisma";
import { badRequest, notFound } from "../../lib/httpError";
import { msg } from "../../lib/i18nMessage";
import { installStarterPack } from "../visualizers/isc/catalog.service";
import { COMPARATOR_PACKS } from "../comparator/packs";
import { detectPlatform, implementedCapabilities, installCall, installPack } from "../comparator/types.service";
import { KITS, LEGACY_ISC_PATH, packFolders, SHARED_FOLDER, sharedKeys, type Kit, type KitKey } from "./definitions";
import { SPECIFICATIONS_FOLDER } from "../specifications/pack";
import { installSchedulePack } from "../visualizers/schedules/load.service";

/**
 * Installation d'un kit de plateforme en une séquence :
 *   1. méthode d'authentification (réutilisée si une méthode du même nom existe) ;
 *   2. Solution (réutilisée si une Solution du kit existe déjà pour cette plateforme) ;
 *   3. fusion des appels en double que les packs ont pu poser séparément ;
 *   4. appels partagés entre fonctionnalités, posés une seule fois dans « Shared calls » ;
 *   5. pack de chaque fonctionnalité (visualiseur, comparateur), qui réutilise les appels partagés.
 * Rejouable sans risque : ce qui existe est respecté, seul ce qui manque est créé.
 */

const kitOf = (key: string): Kit => {
  const kit = KITS[key as KitKey];
  if (!kit) throw notFound("Kit");
  return kit;
};

async function rootFolder(solutionId: string, name: string, create: boolean) {
  const found = await prisma.apiRequestFolder.findFirst({ where: { solutionId, parentId: null, name } });
  if (found || !create) return found;
  const last = await prisma.apiRequestFolder.findFirst({ where: { solutionId, parentId: null }, orderBy: { position: "desc" } });
  return prisma.apiRequestFolder.create({ data: { solutionId, parentId: null, name, position: (last?.position ?? -1) + 1 } });
}

/** Ids de requêtes cités ailleurs (étapes de séquence, opérations en masse, procédures) : jamais supprimées. */
async function referencedText(solutionId: string): Promise<string> {
  const [sequences, bulk, procedures] = await Promise.all([
    prisma.apiSequence.findMany({ where: { solutionId }, select: { steps: true } }),
    prisma.bulkScenario.findMany({ select: { steps: true } }),
    prisma.procedure.findMany({ where: { solutionId }, select: { content: true } }),
  ]);
  return [...sequences.map((s) => s.steps), ...bulk.map((b) => b.steps), ...procedures.map((p) => p.content)].join("\n");
}

export type MergeReport = { removed: string[]; moved: string[]; kept: string[] };

/**
 * Fusionne les appels en double d'un kit dans une Solution. Pour chaque capability du kit, la
 * requête qui sert (la plus ancienne, même règle que l'exécution) est gardée ; les autres, si un
 * pack les a posées (dans l'un de ses dossiers) et que rien ne les cite, sont supprimées — elles
 * n'étaient jamais appelées. Un appel partagé par plusieurs fonctionnalités rejoint « Shared calls ».
 * Les requêtes écrites par l'utilisateur hors des dossiers des packs ne sont jamais touchées.
 */
export async function mergeDuplicates(solutionId: string, kit: Kit): Promise<MergeReport> {
  const report: MergeReport = { removed: [], moved: [], kept: [] };
  const keys = [...new Set(kit.features.flatMap((f) => f.catalog.map((c) => c.capability.key)))];
  const shared = new Set(sharedKeys(kit));
  const folders = await prisma.apiRequestFolder.findMany({ where: { solutionId, parentId: null, name: { in: packFolders(kit) } }, select: { id: true, name: true } });
  const packFolderIds = new Set(folders.map((f) => f.id));
  const requests = await prisma.apiRequest.findMany({
    where: { solutionId, capability: { key: { in: keys } } },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, folderId: true, capability: { select: { key: true } } },
  });
  const cited = await referencedText(solutionId);
  const byKey = new Map<string, typeof requests>();
  for (const r of requests) byKey.set(r.capability!.key, [...(byKey.get(r.capability!.key) ?? []), r]);

  for (const [key, list] of byKey) {
    const [keep, ...extra] = list;
    for (const r of extra) {
      if (r.folderId && packFolderIds.has(r.folderId) && !cited.includes(r.id)) {
        await prisma.apiRequest.delete({ where: { id: r.id } });
        report.removed.push(r.name);
      } else report.kept.push(r.name);
    }
    const sharedFolderId = folders.find((f) => f.name === SHARED_FOLDER)?.id;
    if (shared.has(key) && keep.folderId && packFolderIds.has(keep.folderId) && keep.folderId !== sharedFolderId) {
      const sf = await rootFolder(solutionId, SHARED_FOLDER, true);
      if (sf && !folders.some((f) => f.id === sf.id)) {
        folders.push({ id: sf.id, name: SHARED_FOLDER });
        packFolderIds.add(sf.id);
      }
      await prisma.apiRequest.update({ where: { id: keep.id }, data: { folderId: sf!.id } });
      report.moved.push(keep.name);
    }
  }
  return report;
}

/** Solutions d'une plateforme : son nom de kit, ou une plateforme détectée identique. */
async function solutionsOf(kit: Kit) {
  const all = await prisma.solution.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, visualizer: true } });
  const out: typeof all = [];
  for (const s of all) if (s.name === kit.solution.name || (await detectPlatform(s.id)) === kit.key) out.push(s);
  // La Solution du kit d'abord : c'est elle que l'accueil met à jour par défaut.
  return out.sort((a, b) => Number(b.name === kit.solution.name) - Number(a.name === kit.solution.name));
}

export type KitSolutionStatus = {
  id: string;
  name: string;
  /** Appels du kit que la Solution n'implémente pas encore. */
  missingCalls: number;
  totalCalls: number;
  /** Types d'objets du comparateur absents. */
  missingTypes: number;
  /** Requêtes en double posées par les packs et que rien ne cite (fusionnables). */
  duplicates: number;
  /** Requêtes des packs encore sur d'anciens chemins (ISC /v3, /beta, /v2024…) : « Mettre à jour » les réécrit. */
  legacyPackCalls: number;
  /** Requêtes de l'utilisateur, hors dossiers des packs, sur d'anciens chemins : à revoir à la main. */
  legacyOwnCalls: number;
};

export async function kitStatus() {
  return Promise.all(
    Object.values(KITS).map(async (kit) => {
      const keys = [...new Set(kit.features.flatMap((f) => f.catalog.map((c) => c.capability.key)))];
      const typeKeys = COMPARATOR_PACKS[kit.key].types.map((t) => t.key);
      const solutions: KitSolutionStatus[] = [];
      for (const s of await solutionsOf(kit)) {
        const implemented = await implementedCapabilities(s.id);
        const folders = await prisma.apiRequestFolder.findMany({ where: { solutionId: s.id, parentId: null, name: { in: packFolders(kit) } }, select: { id: true } });
        const reqs = await prisma.apiRequest.findMany({ where: { solutionId: s.id, capability: { key: { in: keys } } }, orderBy: { createdAt: "asc" }, select: { id: true, folderId: true, capability: { select: { key: true } } } });
        const cited = await referencedText(s.id);
        const seen = new Set<string>();
        let duplicates = 0;
        for (const r of reqs) {
          if (seen.has(r.capability!.key) && folders.some((f) => f.id === r.folderId) && !cited.includes(r.id)) duplicates++;
          seen.add(r.capability!.key);
        }
        const types = await prisma.comparatorType.findMany({ where: { solutionId: s.id }, select: { key: true } });
        const legacy = kit.key === "isc" ? (await prisma.apiRequest.findMany({ where: { solutionId: s.id }, select: { pathTemplate: true, folderId: true } })).filter((r) => LEGACY_ISC_PATH.test(r.pathTemplate)) : [];
        const inPack = (r: { folderId: string | null }) => folders.some((f) => f.id === r.folderId);
        solutions.push({
          id: s.id,
          name: s.name,
          missingCalls: keys.filter((k) => !implemented.has(k)).length,
          totalCalls: keys.length,
          missingTypes: typeKeys.filter((k) => !types.some((t) => t.key === k)).length,
          duplicates,
          legacyPackCalls: legacy.filter(inPack).length,
          legacyOwnCalls: legacy.filter((r) => !inPack(r)).length,
        });
      }
      return {
        key: kit.key,
        label: kit.label,
        solutionName: kit.solution.name,
        authMethodName: kit.authMethod.name,
        authFields: kit.authMethod.definition.fields.map((c) => c.label),
        urlApi: kit.solution.formatUrlApi,
        features: kit.features.map((f) => ({ key: f.key, folder: f.folder, calls: f.catalog.length })),
        sharedCalls: sharedKeys(kit).length,
        totalCalls: keys.length,
        comparatorTypes: typeKeys.length,
        solutions,
      };
    })
  );
}

export async function installKit(key: string, opts: { solutionId?: string; refresh?: boolean } = {}) {
  const kit = kitOf(key);

  // 1-2. Solution existante (choisie, ou celle du kit), sinon méthode d'authentification + Solution.
  let solution = opts.solutionId
    ? await prisma.solution.findUnique({ where: { id: opts.solutionId } })
    : (await prisma.solution.findFirst({ where: { name: kit.solution.name } })) ?? null;
  if (opts.solutionId && !solution) throw notFound("Solution");
  if (solution) {
    const platform = await detectPlatform(solution.id);
    if (platform && platform !== kit.key) {
      if (opts.solutionId) throw badRequest("Different platform", msg("comparator.errors.wrongPack", { pack: kit.label, platform: KITS[platform].label }));
      solution = null; // homonyme d'une autre plateforme : une Solution du kit est créée à côté
    }
  }
  let authMethod: { id: string; name: string; created: boolean } | null = null;
  let solutionCreated = false;
  if (!solution) {
    const existing = await prisma.authMethod.findFirst({ where: { name: kit.authMethod.name } });
    const am = existing ?? (await prisma.authMethod.create({ data: { name: kit.authMethod.name, definition: JSON.stringify(kit.authMethod.definition) } }));
    authMethod = { id: am.id, name: am.name, created: !existing };
    let name = kit.solution.name;
    for (let n = 2; await prisma.solution.findFirst({ where: { name } }); n++) name = `${kit.solution.name} (${n})`;
    solution = await prisma.solution.create({ data: { name, formatUrlTenant: kit.solution.formatUrlTenant, formatUrlApi: kit.solution.formatUrlApi, authMethodId: am.id, visualizer: kit.solution.visualizer } });
    solutionCreated = true;
  } else if (kit.solution.visualizer && !solution.visualizer) {
    solution = await prisma.solution.update({ where: { id: solution.id }, data: { visualizer: kit.solution.visualizer } });
  }
  const solutionId = solution.id;

  // Empreinte des requêtes de la Solution, sans leurs dates ni leur place (les déplacements sont comptés par la fusion) : en mise à jour, seules celles que le kit
  // change vraiment (ici ou dans l'installation d'une fonctionnalité) sont comptées comme réécrites.
  const prints = async () => new Map((await prisma.apiRequest.findMany({ where: { solutionId } })).map(({ createdAt: _c, updatedAt: _u, folderId: _f, position: _o, ...r }) => [r.id, JSON.stringify(r)]));
  const before = opts.refresh ? await prints() : new Map<string, string>();
  // 3. Doublons laissés par des installations séparées.
  const merged = await mergeDuplicates(solutionId, kit);

  // 4. Appels partagés, une seule fois.
  const sharedResult: { key: string; outcome: string; message?: string }[] = [];
  const keys = sharedKeys(kit);
  if (keys.length) {
    const implemented = await implementedCapabilities(solutionId);
    const entries = keys.map((k) => kit.features.flatMap((f) => f.catalog).find((c) => c.capability.key === k)!);
    const needed = entries.filter((e) => !implemented.has(e.capability.key));
    const folder = needed.length ? await rootFolder(solutionId, SHARED_FOLDER, true) : null;
    for (const [i, e] of entries.entries()) {
      try {
        sharedResult.push({ key: e.capability.key, outcome: await installCall(solutionId, folder?.id ?? "", e, i, implemented) });
      } catch (err) {
        sharedResult.push({ key: e.capability.key, outcome: "error", message: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  // 5. Chaque fonctionnalité.
  const features: { key: string; created: number; already: number; updated: number; errors: string[]; types?: { created: number; updated: number } }[] = [];
  for (const f of kit.features) {
    if (f.key === "schedules") {
      const r = await installSchedulePack(solutionId);
      features.push({ key: f.key, created: r.calls.filter((x) => x.outcome === "created").length, already: r.calls.filter((x) => x.outcome === "already").length, updated: 0, errors: r.calls.filter((x) => x.outcome === "error").map((x) => `${x.key}: ${x.message}`) });
    } else if (f.key === "specifications") {
      const implemented = await implementedCapabilities(solutionId);
      const missing = f.catalog.filter((e) => !implemented.has(e.capability.key));
      const folder = missing.length ? await rootFolder(solutionId, SPECIFICATIONS_FOLDER, true) : null;
      const errors: string[] = [];
      for (const [i, e] of missing.entries()) {
        try {
          await installCall(solutionId, folder!.id, e, i, implemented);
        } catch (err) {
          errors.push(`${e.capability.key}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      features.push({ key: f.key, created: missing.length - errors.length, already: f.catalog.length - missing.length, updated: 0, errors });
    } else if (f.key === "visualizer") {
      const r = await installStarterPack(solutionId);
      features.push({ key: f.key, created: r.items.filter((x) => x.outcome === "created").length, already: r.items.filter((x) => x.outcome === "already").length, updated: 0, errors: r.items.filter((x) => x.outcome === "error").map((x) => `${x.key}: ${x.message}`) });
    } else {
      const r = await installPack(solutionId, kit.key, opts.refresh ?? false);
      features.push({
        key: f.key,
        created: r.calls.filter((x) => x.outcome === "created").length,
        already: r.calls.filter((x) => x.outcome === "already").length,
        updated: r.calls.filter((x) => x.outcome === "updated").length,
        errors: r.calls.filter((x) => x.outcome === "error").map((x) => `${x.key}: ${x.message}`),
        types: { created: r.types.filter((x) => x.outcome === "created").length, updated: r.types.filter((x) => x.outcome === "updated").length },
      });
    }
  }
  // 6. Mise à jour : les appels que les packs ont posés (dossiers des fonctionnalités et appels
  // partagés) reprennent la définition actuelle du pack — chemins de l'Identity Security API, en-têtes,
  // pagination. Les requêtes de l'utilisateur hors de ces dossiers ne sont jamais réécrites.
  let refreshed = 0;
  if (opts.refresh) {
    const implemented = await implementedCapabilities(solutionId);
    const entries = [...new Map(kit.features.flatMap((f) => f.catalog).map((c) => [c.capability.key, c])).values()];
    const folders = await prisma.apiRequestFolder.findMany({ where: { solutionId, parentId: null, name: { in: packFolders(kit) } }, select: { id: true } });
    for (const folder of folders) {
      for (const [i, e] of entries.entries()) {
        try {
          await installCall(solutionId, folder.id, e, i, implemented, true);
        } catch {
          /* contrat incompatible d'une capability modifiée à la main : la requête reste telle quelle */
        }
      }
    }
    for (const [id, print] of await prints()) if (before.has(id) && before.get(id) !== print) refreshed++;
  }
  // Le comparateur, en mise à jour, a pu réécrire ses propres appels : nouvelle passe de fusion.
  const after = await mergeDuplicates(solutionId, kit);

  return {
    kit: kit.key,
    solution: { id: solutionId, name: solution.name, created: solutionCreated },
    authMethod,
    shared: sharedResult,
    features,
    refreshed,
    merged: { removed: [...merged.removed, ...after.removed], moved: [...merged.moved, ...after.moved], kept: [...new Set([...merged.kept, ...after.kept])] },
  };
}
