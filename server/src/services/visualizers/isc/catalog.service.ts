import { prisma } from "../../../lib/prisma";
import { badRequest, notFound } from "../../../lib/httpError";
import { normalizeRequestBody } from "../../apiCatalog/formUrlEncoded";
import { assertCapabilityCoverage, assertTemplatesAreSafe } from "../../apiCatalog/validation";
import { ISC_PACK_FOLDER, ISC_STARTER_PACK, type PackEntry } from "./starterPack";

/**
 * Le visualiseur et le catalogue d'API : état de préparation d'une Solution (quelles
 * capabilities du pack elle implémente) et installation des appels manquants.
 */

export type ReadinessItem = {
  key: string;
  label: string;
  scope: PackEntry["scope"];
  required: boolean;
  usage: PackEntry["usage"];
  /** Appel livré par le pack (pour afficher ce qui sera créé). */
  expected: { method: string; path: string };
  status: "ready" | "missing";
  implementedBy: { kind: "request" | "sequence"; id: string; name: string; method?: string; path?: string } | null;
};

export async function readiness(solutionId: string): Promise<{ solution: { id: string; name: string }; items: ReadinessItem[] }> {
  const solution = await prisma.solution.findUnique({ where: { id: solutionId }, select: { id: true, name: true } });
  if (!solution) throw notFound("Solution");

  const cles = ISC_STARTER_PACK.map((e) => e.capability.key);
  const capabilities = await prisma.apiCapability.findMany({ where: { key: { in: cles } } });
  const capByCle = new Map(capabilities.map((c) => [c.key, c]));
  const capIds = capabilities.map((c) => c.id);
  const [requests, sequences] = await Promise.all([
    prisma.apiRequest.findMany({ where: { solutionId, capabilityId: { in: capIds } }, orderBy: { createdAt: "asc" } }),
    prisma.apiSequence.findMany({ where: { solutionId, capabilityId: { in: capIds } }, orderBy: { createdAt: "asc" } }),
  ]);

  const items = ISC_STARTER_PACK.map((entry): ReadinessItem => {
    const cap = capByCle.get(entry.capability.key);
    // Même ordre de résolution que runCapability : la requête la plus ancienne, sinon une séquence.
    const request = cap ? requests.find((r) => r.capabilityId === cap.id) : undefined;
    const sequence = cap && !request ? sequences.find((s) => s.capabilityId === cap.id) : undefined;
    const implementedBy = request
      ? { kind: "request" as const, id: request.id, name: request.name, method: request.method, path: request.pathTemplate }
      : sequence
        ? { kind: "sequence" as const, id: sequence.id, name: sequence.name }
        : null;
    return {
      key: entry.capability.key,
      label: entry.capability.label,
      scope: entry.scope,
      required: entry.required,
      usage: entry.usage,
      expected: { method: entry.request.method, path: entry.request.pathTemplate },
      status: implementedBy ? "ready" : "missing",
      implementedBy,
    };
  });
  return { solution, items };
}

export type InstallItem = {
  key: string;
  outcome: "created" | "already" | "error";
  requestName?: string;
  capabilityCreated?: boolean;
  message?: string;
};

/**
 * Installe dans la Solution les appels du pack qui lui manquent.
 *
 * - Capability : réutilisée si la clé existe déjà (le référentiel appartient à l'utilisateur,
 *   on ne la modifie pas), créée sinon.
 * - Requête : créée seulement si la Solution n'implémente pas encore la capability — une
 *   implémentation existante (requête ou séquence, même faite à la main) est respectée.
 * - Rangement dans un dossier dédié à la racine du catalogue de la Solution.
 *
 * Chaque appel est indépendant : un échec (capability existante au contrat incompatible) est
 * rapporté sans empêcher les autres.
 */
export async function installStarterPack(solutionId: string): Promise<{ items: InstallItem[]; folderId: string }> {
  const solution = await prisma.solution.findUnique({ where: { id: solutionId } });
  if (!solution) throw badRequest("Solution inconnue");

  let folder = await prisma.apiRequestFolder.findFirst({ where: { solutionId, parentId: null, name: ISC_PACK_FOLDER } });
  const before = await readiness(solutionId);
  const items: InstallItem[] = [];

  for (const [index, entry] of ISC_STARTER_PACK.entries()) {
    const key = entry.capability.key;
    if (before.items[index].status === "ready") {
      items.push({ key, outcome: "already", requestName: before.items[index].implementedBy?.name });
      continue;
    }
    try {
      let capability = await prisma.apiCapability.findUnique({ where: { key } });
      let capabilityCreated = false;
      if (!capability) {
        capability = await prisma.apiCapability.create({
          data: {
            key,
            label: entry.capability.label,
            description: entry.capability.description,
            kind: entry.capability.kind,
            contract: JSON.stringify(entry.capability.contract),
          },
        });
        capabilityCreated = true;
      }

      const r = entry.request;
      assertTemplatesAreSafe(r);
      assertCapabilityCoverage(capability.contract, r.extraction, key);

      if (!folder) {
        const last = await prisma.apiRequestFolder.findFirst({ where: { solutionId, parentId: null }, orderBy: { position: "desc" } });
        folder = await prisma.apiRequestFolder.create({ data: { solutionId, parentId: null, name: ISC_PACK_FOLDER, position: (last?.position ?? -1) + 1 } });
      }
      // Le nom du pack s'il est libre ; sinon « (2) », « (3) »… — une requête homonyme faite à la main est respectée.
      const existe = async (candidat: string) => Boolean(await prisma.apiRequest.findFirst({ where: { solutionId, name: candidat } }));
      let name = r.name;
      for (let n = 2; await existe(name); n++) name = `${r.name} (${n})`;
      await prisma.apiRequest.create({
        data: {
          solutionId,
          folderId: folder.id,
          capabilityId: capability.id,
          name,
          description: r.description,
          position: index,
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
      items.push({ key, outcome: "created", requestName: name, capabilityCreated });
    } catch (err) {
      items.push({ key, outcome: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }
  return { items, folderId: folder?.id ?? "" };
}
