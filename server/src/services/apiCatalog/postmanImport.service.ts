import { HttpError, badRequest } from "../../lib/httpError";
import { msg } from "../../lib/i18nMessage";
import { prisma } from "../../lib/prisma";
import { importedRequestDefinitionSchema, postmanImportSchema } from "../../schemas/apiCatalog.schema";
import { normalizeRequestBody } from "./formUrlEncoded";
import { assertTemplatesAreSafe } from "./validation";

/**
 * Création, côté serveur, des requêtes issues d'une collection Postman.
 *
 * - Chaque définition repasse par le schéma et `assertTemplatesAreSafe`, exactement comme une
 *   requête saisie à la main : une seule invalide → RIEN n'est créé, et l'erreur la nomme.
 * - Tout ou rien, dans une transaction.
 * - Les conflits de noms sont résolus ICI (décision D2 : le nom reste unique par Solution) selon
 *   la même règle que l'aperçu client — entre l'aperçu et l'import, le catalogue a pu changer.
 * - Un dossier dont le chemin existe déjà est RÉUTILISÉ (fusion), jamais dupliqué.
 */

export type PostmanImportResult = {
  foldersCreated: number;
  foldersReused: number;
  requestsCreated: number;
  renamed: { from: string; to: string }[];
  /** Requêtes créées (id, nom final), dans l'ordre de la charge reçue — pour les rattacher ensuite. */
  requests: { id: string; name: string }[];
  /** Dossier où l'import est arrivé (regroupement ou destination), `null` = racine. */
  arrivalFolderId: string | null;
};

/** Même règle que `uniqueRequestName` du module client `postman.ts` — à garder identiques. */
export function uniqueRequestName(name: string, folderNom: string | null, taken: Set<string>): string {
  if (!taken.has(name)) return name;
  const qualified = folderNom ? `${name} (${folderNom})` : null;
  if (qualified && !taken.has(qualified)) return qualified;
  const base = qualified ?? name;
  let n = 2;
  while (taken.has(`${base} (${n})`)) n++;
  return `${base} (${n})`;
}

/** Erreur d'une requête nommée : la clé i18n d'origine, augmentée du nom de la requête. */
function rejectRequest(name: string, err: unknown): never {
  if (err instanceof HttpError) {
    throw new HttpError(
      err.status,
      `Requête « ${name} » : ${err.message}`,
      err.i18n ? { key: err.i18n.key, params: { ...(err.i18n.params ?? {}), requestName: name } } : msg("apiCatalog.errors.postmanRequestInvalid", { requestName: name })
    );
  }
  throw err;
}

export async function importPostmanCollection(body: unknown): Promise<PostmanImportResult> {
  const data = postmanImportSchema.parse(body);

  // 1. Validation intégrale AVANT toute écriture.
  const definitions = data.requests.map((item, index) => {
    const parsed = importedRequestDefinitionSchema.safeParse(item.definition);
    const nomBrut = (item.definition as { name?: unknown } | null)?.name;
    const name = typeof nomBrut === "string" && nomBrut.trim() ? nomBrut.trim() : `#${index + 1}`;
    if (!parsed.success) {
      throw new HttpError(
        400,
        `Requête « ${name} » : définition invalide`,
        msg("apiCatalog.errors.postmanRequestInvalid", { requestName: name })
      );
    }
    try {
      assertTemplatesAreSafe(parsed.data);
    } catch (err) {
      rejectRequest(parsed.data.name, err);
    }
    return { folderTempId: item.folderTempId, definition: parsed.data };
  });

  const tempIds = new Set<string>();
  for (const folder of data.folders) {
    if (tempIds.has(folder.tempId)) throw badRequest("Identifiant de dossier en double", msg("apiCatalog.errors.postmanInvalidTree"));
    // Un parent doit être déclaré AVANT son enfant : aucun cycle possible par construction.
    if (folder.parentTempId && !tempIds.has(folder.parentTempId)) {
      throw badRequest("Dossier parent inconnu ou déclaré après son enfant", msg("apiCatalog.errors.postmanInvalidTree"));
    }
    tempIds.add(folder.tempId);
  }
  for (const item of definitions) {
    if (item.folderTempId && !tempIds.has(item.folderTempId)) {
      throw badRequest("Dossier de requête inconnu", msg("apiCatalog.errors.postmanInvalidTree"));
    }
  }

  return prisma.$transaction(async (tx) => {
    const solution = await tx.solution.findUnique({ where: { id: data.solutionId } });
    if (!solution) throw badRequest("Solution inconnue", msg("apiCatalog.errors.solutionUnknown"));
    if (data.destinationFolderId) {
      const destination = await tx.apiRequestFolder.findUnique({ where: { id: data.destinationFolderId } });
      if (!destination || destination.solutionId !== data.solutionId) {
        throw badRequest("Dossier inconnu pour cette solution", msg("apiCatalog.errors.folderUnknown"));
      }
    }

    // 2. Dossiers : réutilisés quand le chemin existe, créés après leurs frères sinon.
    const result: PostmanImportResult = { foldersCreated: 0, foldersReused: 0, requestsCreated: 0, renamed: [], requests: [], arrivalFolderId: data.destinationFolderId };
    const realId = new Map<string, string>();
    const nomOf = new Map<string, string>();
    for (const [index, folder] of data.folders.entries()) {
      const parentId = folder.parentTempId ? realId.get(folder.parentTempId)! : data.destinationFolderId;
      const existing = await tx.apiRequestFolder.findFirst({ where: { solutionId: data.solutionId, parentId, name: folder.name } });
      let id: string;
      if (existing) {
        id = existing.id;
        result.foldersReused++;
      } else {
        const max = await tx.apiRequestFolder.aggregate({ where: { solutionId: data.solutionId, parentId }, _max: { position: true } });
        id = (await tx.apiRequestFolder.create({ data: { solutionId: data.solutionId, parentId, name: folder.name, position: (max._max.position ?? -1) + 1 } })).id;
        result.foldersCreated++;
      }
      realId.set(folder.tempId, id);
      nomOf.set(folder.tempId, folder.name);
      // Le premier dossier de premier niveau est le point d'arrivée quand l'import est regroupé.
      if (index === 0 && !folder.parentTempId && data.folders.filter((f) => !f.parentTempId).length === 1) result.arrivalFolderId = id;
    }

    // 3. Requêtes : noms rendus uniques (D2), rangées après le contenu existant de leur dossier.
    const taken = new Set((await tx.apiRequest.findMany({ where: { solutionId: data.solutionId }, select: { name: true } })).map((r) => r.name));
    const nextOrdre = new Map<string | null, number>();
    for (const item of definitions) {
      const folderId = item.folderTempId ? realId.get(item.folderTempId)! : data.destinationFolderId;
      if (!nextOrdre.has(folderId)) {
        const max = await tx.apiRequest.aggregate({ where: { solutionId: data.solutionId, folderId }, _max: { position: true } });
        nextOrdre.set(folderId, (max._max.position ?? -1) + 1);
      }
      const position = nextOrdre.get(folderId)!;
      nextOrdre.set(folderId, position + 1);

      const def = item.definition;
      const name = uniqueRequestName(def.name, item.folderTempId ? nomOf.get(item.folderTempId)! : null, taken);
      taken.add(name);
      if (name !== def.name) result.renamed.push({ from: def.name, to: name });

      const created = await tx.apiRequest.create({
        data: {
          solutionId: data.solutionId,
          folderId,
          name,
          description: def.description ?? null,
          position,
          method: def.method,
          pathTemplate: def.pathTemplate,
          headers: JSON.stringify(def.headers),
          queryParams: JSON.stringify(def.queryParams),
          bodyType: def.bodyType,
          bodyTemplate: normalizeRequestBody(def.bodyType, def.bodyTemplate),
          params: JSON.stringify(def.params),
          pagination: JSON.stringify(def.pagination),
          extraction: JSON.stringify(def.extraction),
          requiresConfirmation: null,
          expectedStatus: null,
        },
      });
      result.requests.push({ id: created.id, name });
      result.requestsCreated++;
    }

    return result;
  }, { timeout: 60_000 });
}
