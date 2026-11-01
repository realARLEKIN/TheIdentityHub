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
  cle: string;
  label: string;
  scope: PackEntry["scope"];
  required: boolean;
  usage: PackEntry["usage"];
  /** Appel livré par le pack (pour afficher ce qui sera créé). */
  expected: { method: string; path: string };
  status: "ready" | "missing";
  implementedBy: { kind: "request" | "sequence"; id: string; nom: string; method?: string; path?: string } | null;
};

export async function readiness(solutionId: string): Promise<{ solution: { id: string; nom: string }; items: ReadinessItem[] }> {
  const solution = await prisma.solution.findUnique({ where: { id: solutionId }, select: { id: true, nom: true } });
  if (!solution) throw notFound("Solution");

  const cles = ISC_STARTER_PACK.map((e) => e.capability.cle);
  const capabilities = await prisma.apiCapability.findMany({ where: { cle: { in: cles } } });
  const capByCle = new Map(capabilities.map((c) => [c.cle, c]));
  const capIds = capabilities.map((c) => c.id);
  const [requests, sequences] = await Promise.all([
    prisma.apiRequest.findMany({ where: { solutionId, capabilityId: { in: capIds } }, orderBy: { createdAt: "asc" } }),
    prisma.apiSequence.findMany({ where: { solutionId, capabilityId: { in: capIds } }, orderBy: { createdAt: "asc" } }),
  ]);

  const items = ISC_STARTER_PACK.map((entry): ReadinessItem => {
    const cap = capByCle.get(entry.capability.cle);
    // Même ordre de résolution que runCapability : la requête la plus ancienne, sinon une séquence.
    const request = cap ? requests.find((r) => r.capabilityId === cap.id) : undefined;
    const sequence = cap && !request ? sequences.find((s) => s.capabilityId === cap.id) : undefined;
    const implementedBy = request
      ? { kind: "request" as const, id: request.id, nom: request.nom, method: request.method, path: request.pathTemplate }
      : sequence
        ? { kind: "sequence" as const, id: sequence.id, nom: sequence.nom }
        : null;
    return {
      cle: entry.capability.cle,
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
  cle: string;
  outcome: "created" | "already" | "error";
  requestNom?: string;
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

  let folder = await prisma.apiRequestFolder.findFirst({ where: { solutionId, parentId: null, nom: ISC_PACK_FOLDER } });
  const before = await readiness(solutionId);
  const items: InstallItem[] = [];

  for (const [index, entry] of ISC_STARTER_PACK.entries()) {
    const cle = entry.capability.cle;
    if (before.items[index].status === "ready") {
      items.push({ cle, outcome: "already", requestNom: before.items[index].implementedBy?.nom });
      continue;
    }
    try {
      let capability = await prisma.apiCapability.findUnique({ where: { cle } });
      let capabilityCreated = false;
      if (!capability) {
        capability = await prisma.apiCapability.create({
          data: {
            cle,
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
      assertCapabilityCoverage(capability.contract, r.extraction, cle);

      if (!folder) {
        const last = await prisma.apiRequestFolder.findFirst({ where: { solutionId, parentId: null }, orderBy: { ordre: "desc" } });
        folder = await prisma.apiRequestFolder.create({ data: { solutionId, parentId: null, nom: ISC_PACK_FOLDER, ordre: (last?.ordre ?? -1) + 1 } });
      }
      // Le nom du pack s'il est libre ; sinon « (2) », « (3) »… — une requête homonyme faite à la main est respectée.
      const existe = async (candidat: string) => Boolean(await prisma.apiRequest.findFirst({ where: { solutionId, nom: candidat } }));
      let nom = r.nom;
      for (let n = 2; await existe(nom); n++) nom = `${r.nom} (${n})`;
      await prisma.apiRequest.create({
        data: {
          solutionId,
          folderId: folder.id,
          capabilityId: capability.id,
          nom,
          description: r.description,
          ordre: index,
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
      items.push({ cle, outcome: "created", requestNom: nom, capabilityCreated });
    } catch (err) {
      items.push({ cle, outcome: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }
  return { items, folderId: folder?.id ?? "" };
}
