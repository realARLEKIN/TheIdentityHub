import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { badRequest, HttpError, notFound } from "../lib/httpError";
import {
  createApiRequestSchema,
  createApiSequenceSchema,
  createCapabilitySchema,
  createFolderSchema,
  detectFieldsSchema,
  reorderFoldersSchema,
  reorderRequestsSchema,
  reorderSequencesSchema,
  runRequestSchema,
  runSequenceSchema,
  updateApiRequestSchema,
  updateApiSequenceSchema,
  updateCapabilitySchema,
  updateFolderSchema,
  type ApiRequestDefinition,
  type SequenceStep,
} from "../schemas/apiCatalog.schema";
import {
  executePreparedRequest,
  loadEnvironnementExecutionContext,
  prepareApiRequest,
  type ExecutionResult,
} from "../services/apiCatalog/executor.service";
import { runCapability, resolveCapability } from "../services/apiCatalog/capabilityResolver.service";
import {
  executeSequence,
  resolveSequenceSteps,
  ROW_ERROR_KEY,
  ROW_STATUS_KEY,
} from "../services/apiCatalog/sequenceExecutor.service";
import { countSourcesHealth } from "../services/apiCatalog/sourcesHealth";
import {
  capabilityToApi,
  parseSequenceSteps,
  requestToApi,
  requestToDefinition,
  sequenceToApi,
} from "../services/apiCatalog/serialization";
import {
  assertCapabilityCoverage,
  assertTemplatesAreSafe,
  resolveRequiresConfirmation,
} from "../services/apiCatalog/validation";
import { getConfirmMethods } from "../services/appSettings.service";
import { normalizeRequestBody } from "../services/apiCatalog/formUrlEncoded";
import { detectFields } from "../services/apiCatalog/fieldDetection.service";
import { importPostmanCollection } from "../services/apiCatalog/postmanImport.service";
import { attachCapabilities } from "../services/apiCatalog/attachCapabilities.service";
import {
  assertFolderNameFree,
  assertNoFolderCycle,
  assertSiblingNamesUnique,
  folderPathLabel,
  loadSolutionFolders,
} from "../services/apiCatalog/folderTree";
import { msg } from "../lib/i18nMessage";
import { cleDeCopie, nomDeCopie } from "../lib/copyName";
import { duplicateSchema } from "../schemas/duplicate.schema";

export const apiCatalogRouter = Router();

// ---------------------------------------------------------------------------
// Capabilities
// ---------------------------------------------------------------------------

apiCatalogRouter.get(
  "/capabilities",
  asyncHandler(async (_req, res) => {
    const capabilities = await prisma.apiCapability.findMany({
      orderBy: { key: "asc" },
      include: { _count: { select: { requests: true, sequences: true } } },
    });
    res.json(capabilities.map(capabilityToApi));
  })
);

/**
 * Requêtes qui implémentent une capability, avec leur solution — pour proposer un échantillonnage
 * dans l'éditeur de contrat. Une capability peut être implémentée à travers plusieurs solutions ;
 * chaque requête ne s'échantillonne que sur un environnement de SA solution.
 */
apiCatalogRouter.get(
  "/capabilities/:id/implementers",
  asyncHandler(async (req, res) => {
    const solutionSelect = { solution: { select: { id: true, name: true } } };
    const capability = await prisma.apiCapability.findUnique({
      where: { id: req.params.id },
      include: {
        requests: { include: solutionSelect, orderBy: [{ position: "asc" }, { name: "asc" }] },
        sequences: { include: solutionSelect, orderBy: [{ position: "asc" }, { name: "asc" }] },
      },
    });
    if (!capability) throw notFound("Capability");

    // Requêtes ET séquences implémentent une capability. Le champ `type` dit lequel échantillonner
    // (`requestId` vs `sequenceId`) ; une séquence n'a pas de méthode HTTP unique.
    res.json([
      ...capability.requests.map((r) => ({
        id: r.id,
        name: r.name,
        type: "request" as const,
        method: r.method,
        solutionId: r.solutionId,
        solutionName: r.solution.name,
      })),
      ...capability.sequences.map((s) => ({
        id: s.id,
        name: s.name,
        type: "sequence" as const,
        method: null,
        solutionId: s.solutionId,
        solutionName: s.solution.name,
      })),
    ]);
  })
);

apiCatalogRouter.post(
  "/capabilities",
  asyncHandler(async (req, res) => {
    const data = createCapabilitySchema.parse(req.body);
    const capability = await prisma.apiCapability.create({
      data: {
        key: data.key,
        label: data.label,
        description: data.description,
        kind: data.kind,
        contract: JSON.stringify(data.contract),
      },
    });
    res.status(201).json(capabilityToApi(capability));
  })
);

apiCatalogRouter.put(
  "/capabilities/:id",
  asyncHandler(async (req, res) => {
    const data = updateCapabilitySchema.parse(req.body);
    const existing = await prisma.apiCapability.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound("Capability");

    const capability = await prisma.apiCapability.update({
      where: { id: existing.id },
      data: {
        key: data.key,
        label: data.label,
        description: data.description,
        kind: data.kind,
        ...(data.contract ? { contract: JSON.stringify(data.contract) } : {}),
      },
    });
    res.json(capabilityToApi(capability));
  })
);

apiCatalogRouter.delete(
  "/capabilities/:id",
  asyncHandler(async (req, res) => {
    const capability = await prisma.apiCapability.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { requests: true, sequences: true } } },
    });
    if (!capability) throw notFound("Capability");
    // Toute capability est supprimable : seule une implémentation existante bloque (requête
    // OU séquence), et c'est un blocage informatif (même contrat que les autres suppressions).
    if (capability._count.requests > 0 || capability._count.sequences > 0) {
      return res.status(409).json({
        error: "Des requêtes ou séquences implémentent cette capability",
        dependents: { requests: capability._count.requests, sequences: capability._count.sequences },
      });
    }

    await prisma.apiCapability.delete({ where: { id: capability.id } });
    res.status(204).send();
  })
);

/**
 * Duplication d'une capability : libellé, description, nature et CONTRAT recopiés. La clé,
 * unique et consommée par les widgets, reçoit un suffixe (`sources.list-copy`).
 *
 * Les requêtes et séquences qui implémentent l'original ne sont PAS recopiées ni rebranchées :
 * une capability est un contrat, ses implémentations appartiennent aux solutions. La copie
 * naît sans implémentation, comme une capability créée à la main.
 */
apiCatalogRouter.post(
  "/capabilities/:id/duplicate",
  asyncHandler(async (req, res) => {
    const { suffix } = duplicateSchema.parse(req.body ?? {});
    const source = await prisma.apiCapability.findUnique({ where: { id: req.params.id } });
    if (!source) throw notFound("Capability");

    const key = await cleDeCopie(source.key, suffix, async (candidat) =>
      Boolean(await prisma.apiCapability.findUnique({ where: { key: candidat } }))
    );
    const label = await nomDeCopie(source.label, suffix, async (candidat) =>
      Boolean(await prisma.apiCapability.findFirst({ where: { label: candidat } }))
    );
    const copie = await prisma.apiCapability.create({
      data: { key, label, description: source.description, kind: source.kind, contract: source.contract },
    });
    res.status(201).json(capabilityToApi(copie));
  })
);

// ---------------------------------------------------------------------------
// Dossiers
// ---------------------------------------------------------------------------

apiCatalogRouter.get(
  "/folders",
  asyncHandler(async (req, res) => {
    const { solutionId } = req.query;
    const folders = await prisma.apiRequestFolder.findMany({
      where: typeof solutionId === "string" ? { solutionId } : undefined,
      orderBy: [{ position: "asc" }, { name: "asc" }],
    });
    res.json(folders);
  })
);

// Réordonnancement des dossiers (glisser-déposer). Déclaré avant `/folders/:id`.
// Chaque item porte son parent cible : un dépôt peut déplacer ET réordonner dans le même geste.
apiCatalogRouter.put(
  "/folders/reorder",
  asyncHandler(async (req, res) => {
    const { items } = reorderFoldersSchema.parse(req.body);
    await prisma.$transaction(async (tx) => {
      const first = await tx.apiRequestFolder.findUnique({ where: { id: items[0].id }, select: { solutionId: true } });
      if (!first) throw notFound("Dossier", msg("apiCatalog.errors.folderNotFound"));
      const folders = await loadSolutionFolders(tx, first.solutionId);

      // Arbre APRÈS le dépôt : c'est lui qu'on contrôle (même Solution, pas de boucle, pas deux
      // frères de même nom) avant d'écrire quoi que ce soit.
      const parents = new Map([...folders.values()].map((f) => [f.id, f.parentId]));
      for (const item of items) {
        if (!folders.has(item.id)) throw badRequest("Dossier inconnu pour cette solution", msg("apiCatalog.errors.folderUnknown"));
        if (item.parentId && !folders.has(item.parentId)) {
          throw badRequest("Dossier parent inconnu pour cette solution", msg("apiCatalog.errors.folderUnknown"));
        }
        parents.set(item.id, item.parentId);
      }
      for (const item of items) assertNoFolderCycle(parents, item.id, item.parentId);
      assertSiblingNamesUnique(folders, parents);

      for (const [index, item] of items.entries()) {
        await tx.apiRequestFolder.update({ where: { id: item.id }, data: { position: index, parentId: item.parentId } });
      }
    });
    res.status(204).send();
  })
);

apiCatalogRouter.post(
  "/folders",
  asyncHandler(async (req, res) => {
    const data = createFolderSchema.parse(req.body);
    const solution = await prisma.solution.findUnique({ where: { id: data.solutionId } });
    if (!solution) throw badRequest("Solution inconnue", msg("apiCatalog.errors.solutionUnknown"));

    const parentId = data.parentId ?? null;
    if (parentId) {
      const parent = await prisma.apiRequestFolder.findUnique({ where: { id: parentId } });
      if (!parent || parent.solutionId !== data.solutionId) {
        throw badRequest("Dossier parent inconnu pour cette solution", msg("apiCatalog.errors.folderUnknown"));
      }
    }
    await assertFolderNameFree(prisma, data.solutionId, parentId, data.name);

    // Sans rang explicite, un nouveau dossier se range après ses frères.
    const position =
      data.position ??
      ((await prisma.apiRequestFolder.aggregate({ where: { solutionId: data.solutionId, parentId }, _max: { position: true } }))._max
        .position ?? -1) + 1;
    const folder = await prisma.apiRequestFolder.create({
      data: { solutionId: data.solutionId, name: data.name, parentId, position },
    });
    res.status(201).json(folder);
  })
);

apiCatalogRouter.put(
  "/folders/:id",
  asyncHandler(async (req, res) => {
    const data = updateFolderSchema.parse(req.body);
    const existing = await prisma.apiRequestFolder.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound("Dossier", msg("apiCatalog.errors.folderNotFound"));

    const parentId = data.parentId !== undefined ? data.parentId : existing.parentId;
    if (data.parentId !== undefined) {
      const folders = await loadSolutionFolders(prisma, existing.solutionId);
      if (parentId && !folders.has(parentId)) {
        throw badRequest("Dossier parent inconnu pour cette solution", msg("apiCatalog.errors.folderUnknown"));
      }
      const parents = new Map([...folders.values()].map((f) => [f.id, f.parentId]));
      assertNoFolderCycle(parents, existing.id, parentId);
    }
    await assertFolderNameFree(prisma, existing.solutionId, parentId, data.name ?? existing.name, existing.id);

    const folder = await prisma.apiRequestFolder.update({
      where: { id: existing.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.parentId !== undefined ? { parentId: data.parentId } : {}),
        ...(data.position !== undefined ? { position: data.position } : {}),
      },
    });
    res.json(folder);
  })
);

/**
 * Suppression d'un dossier : on retire un niveau de rangement, rien d'autre. Ses sous-dossiers
 * et ses requêtes REMONTENT D'UN NIVEAU, dans le parent du dossier supprimé (la racine pour un
 * dossier racine) — jamais détruits. Le tout dans une transaction.
 *
 * Un sous-dossier qui remonterait à côté d'un frère de même nom bloque la suppression avec un
 * message qui le nomme : le renommer en silence changerait un rangement que personne n'a choisi.
 */
apiCatalogRouter.delete(
  "/folders/:id",
  asyncHandler(async (req, res) => {
    await prisma.$transaction(async (tx) => {
      const folder = await tx.apiRequestFolder.findUnique({ where: { id: req.params.id } });
      if (!folder) throw notFound("Dossier", msg("apiCatalog.errors.folderNotFound"));

      const children = await tx.apiRequestFolder.findMany({ where: { parentId: folder.id }, orderBy: [{ position: "asc" }, { name: "asc" }] });
      const freres = await tx.apiRequestFolder.findMany({
        where: { solutionId: folder.solutionId, parentId: folder.parentId, NOT: { id: folder.id } },
        orderBy: [{ position: "asc" }, { name: "asc" }],
      });
      const nomsFreres = new Set(freres.map((f) => f.name));
      const conflit = children.find((e) => nomsFreres.has(e.name));
      if (conflit) {
        const folders = await loadSolutionFolders(tx, folder.solutionId);
        const cible = folderPathLabel(folders, folder.parentId);
        throw new HttpError(
          409,
          `Impossible de supprimer « ${folder.name} » : son sous-dossier « ${conflit.name} » remonterait à côté d'un dossier du même nom`,
          cible
            ? msg("apiCatalog.errors.folderDeleteConflictIn", { name: folder.name, child: conflit.name, parent: cible })
            : msg("apiCatalog.errors.folderDeleteConflictRoot", { name: folder.name, child: conflit.name })
        );
      }

      // Les sous-dossiers prennent la place du dossier supprimé parmi ses frères, dans leur ordre.
      const position = freres.findIndex((f) => f.position > folder.position || (f.position === folder.position && f.name > folder.name));
      const insertAt = position < 0 ? freres.length : position;
      const ordered = [...freres.slice(0, insertAt), ...children, ...freres.slice(insertAt)];
      for (const [index, f] of ordered.entries()) {
        await tx.apiRequestFolder.update({ where: { id: f.id }, data: { position: index, parentId: folder.parentId } });
      }

      // Les requêtes rejoignent le parent, après celles qui s'y trouvent déjà.
      const maxOrdre =
        (await tx.apiRequest.aggregate({ where: { solutionId: folder.solutionId, folderId: folder.parentId }, _max: { position: true } }))._max
          .position ?? -1;
      const requetes = await tx.apiRequest.findMany({ where: { folderId: folder.id }, orderBy: [{ position: "asc" }, { name: "asc" }] });
      for (const [index, r] of requetes.entries()) {
        await tx.apiRequest.update({ where: { id: r.id }, data: { folderId: folder.parentId, position: maxOrdre + 1 + index } });
      }

      await tx.apiRequestFolder.delete({ where: { id: folder.id } });
    });
    res.status(204).send();
  })
);

/**
 * Import d'une collection Postman : définitions déjà converties côté client, revalidées ici
 * une à une, créées en tout ou rien (cf. postmanImport.service.ts).
 */
/**
 * Rattachement en lot de requêtes à des capabilities (existantes ou créées), après un import
 * Postman : couverture du contrat vérifiée, tout ou rien (cf. attachCapabilities.service.ts).
 */
apiCatalogRouter.post(
  "/capabilities/attach",
  asyncHandler(async (req, res) => {
    res.json(await attachCapabilities(req.body));
  })
);

apiCatalogRouter.post(
  "/import/postman",
  asyncHandler(async (req, res) => {
    res.status(201).json(await importPostmanCollection(req.body));
  })
);

// ---------------------------------------------------------------------------
// Requêtes
// ---------------------------------------------------------------------------

/**
 * Contrôles communs à la création et à la mise à jour : garde-fou de sécurité sur les
 * templates et couverture du contrat de capability par le mapping d'extraction.
 *
 * La confirmation n'est plus dérivée ici : la surcharge tri-état est persistée telle quelle
 * et la résolution se fait à l'exécution, pour qu'un changement de config globale s'applique
 * immédiatement aux requêtes existantes sans avoir à les rééditer.
 */
async function validateRequestDefinition(
  definition: Omit<ApiRequestDefinition, "requiresConfirmation">,
  capabilityId: string | null | undefined
): Promise<void> {
  assertTemplatesAreSafe(definition);

  if (capabilityId) {
    const capability = await prisma.apiCapability.findUnique({ where: { id: capabilityId } });
    if (!capability) throw badRequest("Capability inconnue", msg("apiCatalog.errors.capabilityUnknown"));
    assertCapabilityCoverage(capability.contract, definition.extraction, capability.key);
  }
}

apiCatalogRouter.get(
  "/requests",
  asyncHandler(async (req, res) => {
    const { solutionId } = req.query;
    const requests = await prisma.apiRequest.findMany({
      where: typeof solutionId === "string" ? { solutionId } : undefined,
      orderBy: [{ position: "asc" }, { name: "asc" }],
      include: { capability: true },
    });
    res.json(requests.map(requestToApi));
  })
);

/**
 * Réordonnancement des requêtes (glisser-déposer). Enregistré en un seul appel : le rang
 * `ordre` est réassigné selon l'index reçu, et un éventuel changement de `folderId` est
 * persisté au passage (déplacement inter-dossiers). Déclaré AVANT `/requests/:id` pour que
 * "reorder" ne soit pas capté comme un identifiant.
 */
apiCatalogRouter.put(
  "/requests/reorder",
  asyncHandler(async (req, res) => {
    const { items } = reorderRequestsSchema.parse(req.body);
    await prisma.$transaction(
      items.map((item, index) =>
        prisma.apiRequest.update({
          where: { id: item.id },
          data: { position: index, folderId: item.folderId },
        })
      )
    );
    res.status(204).send();
  })
);

apiCatalogRouter.get(
  "/requests/:id",
  asyncHandler(async (req, res) => {
    const request = await prisma.apiRequest.findUnique({
      where: { id: req.params.id },
      include: { capability: true },
    });
    if (!request) throw notFound("Requête API", msg("apiCatalog.errors.requestNotFound"));
    res.json(requestToApi(request));
  })
);

apiCatalogRouter.post(
  "/requests",
  asyncHandler(async (req, res) => {
    const data = createApiRequestSchema.parse(req.body);

    const solution = await prisma.solution.findUnique({ where: { id: data.solutionId } });
    if (!solution) throw badRequest("Solution inconnue", msg("apiCatalog.errors.solutionUnknown"));

    if (data.folderId) {
      const folder = await prisma.apiRequestFolder.findUnique({ where: { id: data.folderId } });
      if (!folder || folder.solutionId !== data.solutionId) throw badRequest("Dossier inconnu pour cette solution", msg("apiCatalog.errors.folderUnknown"));
    }

    await validateRequestDefinition(data, data.capabilityId);

    const request = await prisma.apiRequest.create({
      data: {
        solutionId: data.solutionId,
        folderId: data.folderId ?? null,
        capabilityId: data.capabilityId ?? null,
        name: data.name,
        description: data.description ?? null,
        method: data.method,
        pathTemplate: data.pathTemplate,
        headers: JSON.stringify(data.headers),
        queryParams: JSON.stringify(data.queryParams),
        bodyType: data.bodyType,
        bodyTemplate: normalizeRequestBody(data.bodyType, data.bodyTemplate),
        params: JSON.stringify(data.params),
        pagination: JSON.stringify(data.pagination),
        extraction: JSON.stringify(data.extraction),
        requiresConfirmation: data.requiresConfirmation ?? null,
        expectedStatus: data.expectedStatus ?? null,
      },
      include: { capability: true },
    });

    res.status(201).json(requestToApi(request));
  })
);

apiCatalogRouter.put(
  "/requests/:id",
  asyncHandler(async (req, res) => {
    const data = updateApiRequestSchema.parse(req.body);
    const existing = await prisma.apiRequest.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound("Requête API");

    if (data.folderId) {
      const folder = await prisma.apiRequestFolder.findUnique({ where: { id: data.folderId } });
      if (!folder || folder.solutionId !== existing.solutionId) throw badRequest("Dossier inconnu pour cette solution", msg("apiCatalog.errors.folderUnknown"));
    }

    // La définition est validée dans son état APRÈS fusion : une mise à jour partielle
    // ne doit jamais pouvoir contourner le garde-fou sur les templates.
    const current = requestToDefinition(existing);
    const merged = {
      method: data.method ?? current.method,
      pathTemplate: data.pathTemplate ?? current.pathTemplate,
      headers: data.headers ?? current.headers,
      queryParams: data.queryParams ?? current.queryParams,
      bodyType: data.bodyType ?? current.bodyType,
      bodyTemplate: data.bodyTemplate !== undefined ? data.bodyTemplate : current.bodyTemplate,
      params: data.params ?? current.params,
      pagination: data.pagination ?? current.pagination,
      extraction: data.extraction ?? current.extraction,
    };
    const capabilityId = data.capabilityId !== undefined ? data.capabilityId : existing.capabilityId;
    await validateRequestDefinition(merged, capabilityId);

    const request = await prisma.apiRequest.update({
      where: { id: existing.id },
      data: {
        ...(data.folderId !== undefined ? { folderId: data.folderId } : {}),
        ...(data.capabilityId !== undefined ? { capabilityId: data.capabilityId } : {}),
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        method: merged.method,
        pathTemplate: merged.pathTemplate,
        headers: JSON.stringify(merged.headers),
        queryParams: JSON.stringify(merged.queryParams),
        bodyType: merged.bodyType,
        bodyTemplate: normalizeRequestBody(merged.bodyType, merged.bodyTemplate),
        params: JSON.stringify(merged.params),
        pagination: JSON.stringify(merged.pagination),
        extraction: JSON.stringify(merged.extraction),
        ...(data.requiresConfirmation !== undefined ? { requiresConfirmation: data.requiresConfirmation } : {}),
        ...(data.expectedStatus !== undefined ? { expectedStatus: data.expectedStatus } : {}),
      },
      include: { capability: true },
    });

    res.json(requestToApi(request));
  })
);

apiCatalogRouter.delete(
  "/requests/:id",
  asyncHandler(async (req, res) => {
    const request = await prisma.apiRequest.findUnique({ where: { id: req.params.id } });
    if (!request) throw notFound("Requête API", msg("apiCatalog.errors.requestNotFound"));

    // Une requête référencée par une étape de séquence ne peut pas être supprimée : le lien
    // est porté dans le JSON `steps` (pas une FK relationnelle), on scanne donc les séquences
    // de la solution. Blocage informatif, même contrat que les autres suppressions.
    const sequences = await prisma.apiSequence.findMany({ where: { solutionId: request.solutionId } });
    const usedBy = sequences.filter((seq) =>
      parseSequenceSteps(seq.steps).some((step) => step.requestId === request.id)
    );
    if (usedBy.length > 0) {
      return res.status(409).json({
        error: "Cette requête est utilisée par une ou plusieurs séquences",
        dependents: { sequences: usedBy.map((s) => s.name) },
      });
    }

    await prisma.apiRequest.delete({ where: { id: request.id } });
    res.status(204).send();
  })
);

/**
 * Duplication d'une requête : copie EXACTE de la définition enregistrée. Les colonnes sont
 * recopiées telles quelles plutôt que reconstruites depuis un DTO, qui pourrait en perdre une
 * partie (surcharge de confirmation tri-état, statut attendu…). Même dossier, même rang : la
 * copie apparaît juste à côté de l'original.
 *
 * La copie n'implémente AUCUNE capability. Le résolveur retient la requête la plus ANCIENNE
 * d'une capability : une copie liée resterait inerte, puis deviendrait sans prévenir la source
 * des tableaux de bord le jour où l'original est supprimé. Une requête « similaire » sert
 * d'ailleurs le plus souvent une AUTRE capability ; la lier reste un geste explicite.
 */
apiCatalogRouter.post(
  "/requests/:id/duplicate",
  asyncHandler(async (req, res) => {
    const { suffix } = duplicateSchema.parse(req.body ?? {});
    const source = await prisma.apiRequest.findUnique({ where: { id: req.params.id } });
    if (!source) throw notFound("Requête API", msg("apiCatalog.errors.requestNotFound"));
    // Même garde-fou qu'à la création : une définition en base ne doit jamais s'en dispenser.
    assertTemplatesAreSafe(requestToDefinition(source));

    const name = await nomDeCopie(source.name, suffix, async (candidat) =>
      Boolean(await prisma.apiRequest.findFirst({ where: { solutionId: source.solutionId, name: candidat } }))
    );
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, capabilityId: _capabilityId, ...colonnes } = source;
    const copie = await prisma.apiRequest.create({
      data: { ...colonnes, name, capabilityId: null },
      include: { capability: true },
    });
    res.status(201).json(requestToApi(copie));
  })
);

// ---------------------------------------------------------------------------
// Exécution
// ---------------------------------------------------------------------------

/**
 * Prépare une exécution de requête (enregistrée ou brouillon) sur un environnement, jusqu'au
 * portillon de confirmation. Partagé par `/run` et `/detect-fields` pour que les deux résolvent
 * la définition, le garde-fou de sécurité et la confirmation exactement de la même façon.
 */
type RunOutcome =
  | { kind: "confirmation"; body: Record<string, unknown> }
  | { kind: "prepared"; prepared: Awaited<ReturnType<typeof prepareApiRequest>>; definition: ApiRequestDefinition };

async function prepareRun(data: z.infer<typeof runRequestSchema>): Promise<RunOutcome> {
  const context = await loadEnvironnementExecutionContext(data.environmentId);

  let definition: ApiRequestDefinition;
  // Résolue à l'exécution, jamais figée en base : modifier la config globale doit
  // s'appliquer immédiatement aux requêtes déjà enregistrées.
  const confirmMethods = await getConfirmMethods();

  if (data.requestId) {
    const stored = await prisma.apiRequest.findUnique({ where: { id: data.requestId } });
    if (!stored) throw notFound("Requête API");
    // Une requête appartient à la Solution : elle ne peut s'exécuter que sur un
    // environnement de cette Solution.
    if (stored.solutionId !== context.solutionId) {
      throw badRequest(
        "Cette requête n'appartient pas à la solution de l'environnement ciblé",
        msg("apiCatalog.errors.requestWrongSolution")
      );
    }
    definition = {
      ...requestToDefinition(stored),
      requiresConfirmation: resolveRequiresConfirmation(stored.method, stored.requiresConfirmation, confirmMethods),
    };
  } else {
    const draft = data.requestDraft!;
    await validateRequestDefinition(draft, draft.capabilityId);
    definition = {
      ...draft,
      requiresConfirmation: resolveRequiresConfirmation(draft.method, draft.requiresConfirmation, confirmMethods),
    };
  }

  const prepared = await prepareApiRequest({
    environmentId: data.environmentId,
    request: definition,
    inputs: data.inputs,
    context,
  });

  // Garantie serveur : une requête soumise à confirmation n'est jamais exécutée sans
  // accord explicite. Le frontend affiche une boîte de dialogue, mais c'est ce test qui fait foi.
  if (prepared.requiresConfirmation && !data.confirmed) {
    return {
      kind: "confirmation",
      body: {
        error: "Confirmation requise avant d'exécuter cette requête sur l'environnement cible",
        confirmationRequired: true,
        method: prepared.method,
        url: prepared.url,
        environment: {
          id: context.environmentId,
          name: context.environnementNom,
          classification: context.classification,
          tenant: context.envContext.tenant,
        },
      },
    };
  }

  return { kind: "prepared", prepared, definition };
}

apiCatalogRouter.post(
  "/run",
  asyncHandler(async (req, res) => {
    const data = runRequestSchema.parse(req.body);
    const outcome = await prepareRun(data);
    if (outcome.kind === "confirmation") return res.status(428).json(outcome.body);

    const result = await executePreparedRequest(outcome.prepared);
    res.json({ ...result, method: outcome.prepared.method, url: outcome.prepared.url });
  })
);

/**
 * Détection des champs renvoyés par une requête, pour préremplir le contrat d'une capability.
 * Passe par le même chemin que `/run` (garde-fou + portillon de confirmation), mais ne renvoie
 * QUE les noms de champ et leur type — jamais les valeurs échantillonnées.
 */
apiCatalogRouter.post(
  "/detect-fields",
  asyncHandler(async (req, res) => {
    const data = detectFieldsSchema.parse(req.body);

    // Séquence : on lit les colonnes de ses lignes de sortie (hors clés internes __status/__error).
    if (data.sequenceId) {
      const context = await loadEnvironnementExecutionContext(data.environmentId);
      const stored = await prisma.apiSequence.findUnique({ where: { id: data.sequenceId } });
      if (!stored) throw notFound("Séquence", msg("apiCatalog.errors.sequenceNotFound"));
      if (stored.solutionId !== context.solutionId) {
        throw badRequest(
          "Cette séquence n'appartient pas à la solution de l'environnement ciblé",
          msg("apiCatalog.errors.sequenceWrongSolution")
        );
      }
      const steps = await resolveSequenceSteps(context.solutionId, parseSequenceSteps(stored.steps));
      const outcome = await executeSequence({
        environmentId: data.environmentId,
        steps,
        inputs: data.inputs,
        confirmed: data.confirmed,
        context,
      });

      if (outcome.confirmationRequired) {
        return res.status(428).json({
          error: "Confirmation requise avant d'exécuter cette séquence sur l'environnement cible",
          confirmationRequired: true,
          method: outcome.method,
          url: outcome.url,
          environment: {
            id: context.environmentId,
            name: context.environnementNom,
            classification: context.classification,
            tenant: context.envContext.tenant,
          },
        });
      }
      if (outcome.result.status !== "ok") {
        return res.status(422).json({
          error: "L'échantillonnage de la séquence a échoué",
          message: outcome.result.message,
          i18n: msg("apiCatalog.errors.sequenceSamplingFailed"),
        });
      }

      // Les lignes SONT déjà le tableau utile : pas de rootPath. On retire les colonnes de
      // service ajoutées par le moteur de séquence.
      const detection = detectFields(outcome.result.extracted, "");
      detection.fields = detection.fields.filter((f) => f.key !== ROW_STATUS_KEY && f.key !== ROW_ERROR_KEY);
      return res.json(detection);
    }

    // Requête (enregistrée ou brouillon) : même chemin que /run.
    const outcome = await prepareRun({
      requestId: data.requestId,
      requestDraft: data.requestDraft,
      environmentId: data.environmentId,
      inputs: data.inputs,
      confirmed: data.confirmed,
    });
    if (outcome.kind === "confirmation") return res.status(428).json(outcome.body);

    const result = await executePreparedRequest(outcome.prepared);
    if (result.status !== "ok") {
      return res.status(422).json({
        error: "L'appel d'échantillonnage a échoué",
        message: result.message,
        i18n: msg("apiCatalog.errors.requestSamplingFailed"),
      });
    }

    const detection = detectFields(result.rawBody, outcome.definition.extraction.rootPath);
    res.json(detection);
  })
);

// ---------------------------------------------------------------------------
// Séquences (chaînage / itération)
// ---------------------------------------------------------------------------

async function assertSequenceContext(solutionId: string, capabilityId: string | null | undefined) {
  const solution = await prisma.solution.findUnique({ where: { id: solutionId } });
  if (!solution) throw badRequest("Solution inconnue", msg("apiCatalog.errors.solutionUnknown"));
  if (capabilityId) {
    const capability = await prisma.apiCapability.findUnique({ where: { id: capabilityId } });
    if (!capability) throw badRequest("Capability inconnue", msg("apiCatalog.errors.capabilityUnknown"));
  }
}

apiCatalogRouter.get(
  "/sequences",
  asyncHandler(async (req, res) => {
    const { solutionId } = req.query;
    const sequences = await prisma.apiSequence.findMany({
      where: typeof solutionId === "string" ? { solutionId } : undefined,
      orderBy: [{ position: "asc" }, { name: "asc" }],
      include: { capability: true },
    });
    res.json(sequences.map(sequenceToApi));
  })
);

// Réordonnancement des séquences (glisser-déposer). Déclaré avant `/sequences/:id`.
apiCatalogRouter.put(
  "/sequences/reorder",
  asyncHandler(async (req, res) => {
    const { items } = reorderSequencesSchema.parse(req.body);
    await prisma.$transaction(
      items.map((item, index) =>
        prisma.apiSequence.update({ where: { id: item.id }, data: { position: index } })
      )
    );
    res.status(204).send();
  })
);

apiCatalogRouter.get(
  "/sequences/:id",
  asyncHandler(async (req, res) => {
    const sequence = await prisma.apiSequence.findUnique({
      where: { id: req.params.id },
      include: { capability: true },
    });
    if (!sequence) throw notFound("Séquence");
    res.json(sequenceToApi(sequence));
  })
);

apiCatalogRouter.post(
  "/sequences",
  asyncHandler(async (req, res) => {
    const data = createApiSequenceSchema.parse(req.body);
    await assertSequenceContext(data.solutionId, data.capabilityId);
    // Valide les références (requêtes de la solution) et les liaisons (paramètres déclarés).
    await resolveSequenceSteps(data.solutionId, data.steps);

    const sequence = await prisma.apiSequence.create({
      data: {
        solutionId: data.solutionId,
        capabilityId: data.capabilityId ?? null,
        name: data.name,
        description: data.description ?? null,
        steps: JSON.stringify(data.steps),
      },
      include: { capability: true },
    });
    res.status(201).json(sequenceToApi(sequence));
  })
);

apiCatalogRouter.put(
  "/sequences/:id",
  asyncHandler(async (req, res) => {
    const data = updateApiSequenceSchema.parse(req.body);
    const existing = await prisma.apiSequence.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound("Séquence");
    if (data.capabilityId) await assertSequenceContext(existing.solutionId, data.capabilityId);
    if (data.steps !== undefined) await resolveSequenceSteps(existing.solutionId, data.steps);

    const sequence = await prisma.apiSequence.update({
      where: { id: existing.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.capabilityId !== undefined ? { capabilityId: data.capabilityId } : {}),
        ...(data.steps !== undefined ? { steps: JSON.stringify(data.steps) } : {}),
      },
      include: { capability: true },
    });
    res.json(sequenceToApi(sequence));
  })
);

apiCatalogRouter.delete(
  "/sequences/:id",
  asyncHandler(async (req, res) => {
    await prisma.apiSequence.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);

/**
 * Duplication d'une séquence : ses étapes sont recopiées à l'identique et continuent de citer
 * les MÊMES requêtes de la solution (on duplique l'enchaînement, pas les appels qu'il compose).
 * Comme pour une requête, la copie n'implémente aucune capability — voir la duplication de
 * requête pour la raison.
 */
apiCatalogRouter.post(
  "/sequences/:id/duplicate",
  asyncHandler(async (req, res) => {
    const { suffix } = duplicateSchema.parse(req.body ?? {});
    const source = await prisma.apiSequence.findUnique({ where: { id: req.params.id } });
    if (!source) throw notFound("Séquence", msg("apiCatalog.errors.sequenceNotFound"));
    // Les requêtes citées doivent toujours exister dans la solution.
    await resolveSequenceSteps(source.solutionId, parseSequenceSteps(source.steps));

    const name = await nomDeCopie(source.name, suffix, async (candidat) =>
      Boolean(await prisma.apiSequence.findFirst({ where: { solutionId: source.solutionId, name: candidat } }))
    );
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, capabilityId: _capabilityId, ...colonnes } = source;
    const copie = await prisma.apiSequence.create({
      data: { ...colonnes, name, capabilityId: null },
      include: { capability: true },
    });
    res.status(201).json(sequenceToApi(copie));
  })
);

apiCatalogRouter.post(
  "/sequences/run",
  asyncHandler(async (req, res) => {
    const data = runSequenceSchema.parse(req.body);
    const context = await loadEnvironnementExecutionContext(data.environmentId);

    const rawSteps: SequenceStep[] = data.sequenceId
      ? await (async () => {
          const stored = await prisma.apiSequence.findUnique({ where: { id: data.sequenceId } });
          if (!stored) throw notFound("Séquence", msg("apiCatalog.errors.sequenceNotFound"));
          if (stored.solutionId !== context.solutionId) {
            throw badRequest(
          "Cette séquence n'appartient pas à la solution de l'environnement ciblé",
          msg("apiCatalog.errors.sequenceWrongSolution")
        );
          }
          return parseSequenceSteps(stored.steps);
        })()
      : data.sequenceDraft!.steps;

    // Résout les requêtes référencées dans la solution de l'environnement ciblé.
    const steps = await resolveSequenceSteps(context.solutionId, rawSteps);

    const outcome = await executeSequence({
      environmentId: data.environmentId,
      steps,
      inputs: data.inputs,
      confirmed: data.confirmed,
      context,
    });

    if (outcome.confirmationRequired) {
      return res.status(428).json({
        error: "Confirmation requise avant d'exécuter cette séquence sur l'environnement cible",
        confirmationRequired: true,
        method: outcome.method,
        url: outcome.url,
        environment: {
          id: context.environmentId,
          name: context.environnementNom,
          classification: context.classification,
          tenant: context.envContext.tenant,
        },
      });
    }

    res.json(outcome.result);
  })
);

// ---------------------------------------------------------------------------
// Consommateurs de capabilities (Lot 5)
//
// Point de contrôle du lot : ces endpoints consomment une CAPABILITY (par sa clé),
// jamais un id de requête. Le résolveur choisit l'implémentation de la Solution.
// ---------------------------------------------------------------------------

/** N'expose jamais le corps brut de la réponse dans les agrégats (sortie extraite + steps sanitisés). */
function stripRawBody(result: ExecutionResult) {
  const { rawBody: _rawBody, ...rest } = result;
  return rest;
}

const dashboardEnvInclude = {
  client: { select: { id: true, name: true } },
  solution: { select: { id: true, name: true } },
} as const;

type DashboardEnv = {
  id: string;
  classification: string;
  tenantName: string;
  client: { id: string; name: string } | null;
  solution: { id: string; name: string } | null;
};

function envIdentity(env: DashboardEnv) {
  return {
    environmentId: env.id,
    clientId: env.client?.id ?? null,
    clientName: env.client?.name ?? null,
    solutionName: env.solution?.name ?? null,
    classification: env.classification,
    tenantName: env.tenantName,
  };
}

/**
 * Widget « Santé des sources » : exécute la capability (par défaut `sources.list`) sur
 * chaque Environnement actif dont la Solution l'implémente, et agrège n sources / m en
 * erreur. Les environnements non couverts sont listés à part, sans bruit d'erreur.
 * Même forme que le health check global existant (filtrage optionnel par clientId).
 */
apiCatalogRouter.post(
  "/capabilities/:cle/run-all",
  asyncHandler(async (req, res) => {
    const capabilityKey = req.params.key;
    const { clientId } = req.query;

    const capability = await prisma.apiCapability.findUnique({ where: { key: capabilityKey } });
    if (!capability) throw notFound("Capability");

    const environments = (await prisma.environment.findMany({
      where: { active: true, ...(typeof clientId === "string" ? { clientId } : {}) },
      include: dashboardEnvInclude,
      orderBy: [{ client: { name: "asc" } }, { classification: "asc" }],
    })) as DashboardEnv[];

    const covered: unknown[] = [];
    const uncovered: unknown[] = [];

    // Séquentiel : cohérent avec le health check global, évite une rafale de connexions.
    for (const env of environments) {
      if (!env.solution) {
        uncovered.push(envIdentity(env));
        continue;
      }
      const request = await resolveCapability(env.solution.id, capabilityKey);
      if (!request) {
        uncovered.push(envIdentity(env));
        continue;
      }

      try {
        const outcome = await runCapability(env.id, capabilityKey);
        if (!outcome.covered) {
          uncovered.push(envIdentity(env));
          continue;
        }
        // Balayage non interactif : on n'exécute jamais une requête soumise à confirmation,
        // on remonte l'état pour que l'utilisateur sache quoi régler.
        if (outcome.confirmationRequired) {
          covered.push({
            ...envIdentity(env),
            requestName: outcome.request.name,
            status: "confirmation_required",
            total: 0,
            errored: 0,
            itemCount: 0,
            truncated: false,
            durationMs: 0,
            message: msg("capability.confirmationRequired", { name: outcome.request.name }),
            steps: [],
          });
          continue;
        }
        const { total, errored } = countSourcesHealth(outcome.result.extracted);
        covered.push({
          ...envIdentity(env),
          requestName: outcome.request.name,
          status: outcome.result.status,
          total,
          errored,
          itemCount: outcome.result.itemCount ?? total,
          truncated: outcome.result.truncated,
          durationMs: outcome.result.durationMs,
          message: outcome.result.message,
          steps: outcome.result.steps,
        });
      } catch (err) {
        // Erreur de configuration (credential manquant, définition invalide…) : on la
        // signale sur l'environnement concerné, jamais en faisant échouer tout le balayage.
        covered.push({
          ...envIdentity(env),
          status: "error",
          total: 0,
          errored: 0,
          itemCount: 0,
          truncated: false,
          durationMs: 0,
          message: (err as Error).message,
          steps: [],
        });
      }
    }

    res.json({ capabilityKey, covered, uncovered });
  })
);
