import { HttpError, badRequest } from "../../lib/httpError";
import { msg } from "../../lib/i18nMessage";
import type { Db } from "../exportImport/types";

/**
 * Arbre des dossiers du catalogue d'API : contrôles partagés par les routes (création,
 * modification, réordonnancement, suppression) et par les imports (package, Postman).
 *
 * Toutes les remontées de la chaîne des parents sont BORNÉES par le nombre de dossiers de la
 * Solution — même garde-fou que les zones imbriquées des matrices de flux : une base déjà abîmée
 * (boucle écrite à la main) ne peut pas faire tourner une requête indéfiniment.
 */

type FolderLink = { id: string; parentId: string | null; name: string };

/** Chemin lisible d'un dossier (`v1 / Users`), pour les messages. Racine → "". */
export function folderPathLabel(folders: Map<string, FolderLink>, id: string | null): string {
  const names: string[] = [];
  let courant = id;
  for (let pas = 0; courant && pas <= folders.size; pas += 1) {
    const folder = folders.get(courant);
    if (!folder) break;
    names.unshift(folder.name);
    courant = folder.parentId;
  }
  return names.join(" / ");
}

export async function loadSolutionFolders(db: Db, solutionId: string): Promise<Map<string, FolderLink>> {
  const rows = await db.apiRequestFolder.findMany({
    where: { solutionId },
    select: { id: true, parentId: true, name: true },
  });
  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * Vrai si `ancestorId` est `folderId` lui-même ou l'un de ses ancêtres, d'après une table
 * id → parent (éventuellement déjà modifiée par un réordonnancement en cours).
 */
function reachesThroughParents(parents: Map<string, string | null>, startId: string | null, targetId: string): boolean {
  let courant = startId;
  for (let pas = 0; courant && pas <= parents.size; pas += 1) {
    if (courant === targetId) return true;
    courant = parents.get(courant) ?? null;
  }
  return false;
}

/**
 * Refuse qu'un dossier devienne son propre parent ou celui d'un de ses descendants.
 * `parents` donne le parent de chaque dossier de la Solution (après modification éventuelle).
 */
export function assertNoFolderCycle(parents: Map<string, string | null>, folderId: string, parentId: string | null): void {
  if (!parentId) return;
  if (parentId === folderId) {
    throw badRequest("Un dossier ne peut pas être son propre dossier parent", msg("apiCatalog.errors.folderOwnParent"));
  }
  if (reachesThroughParents(parents, parentId, folderId)) {
    throw badRequest(
      "Ce déplacement placerait un dossier dans l'un de ses sous-dossiers",
      msg("apiCatalog.errors.folderCycle")
    );
  }
}

/**
 * Doublon de nom dans un même dossier parent : message lisible plutôt que l'erreur brute de
 * contrainte unique (« un dossier Users existe déjà dans v2 »).
 */
export async function assertFolderNameFree(
  db: Db,
  solutionId: string,
  parentId: string | null,
  name: string,
  excludeId?: string
): Promise<void> {
  const existing = await db.apiRequestFolder.findFirst({
    where: { solutionId, parentId, name, ...(excludeId ? { NOT: { id: excludeId } } : {}) },
    select: { id: true },
  });
  if (!existing) return;
  const folders = await loadSolutionFolders(db, solutionId);
  throw folderDuplicateError(name, folderPathLabel(folders, parentId));
}

export function folderDuplicateError(name: string, parentPath: string): HttpError {
  return parentPath
    ? new HttpError(409, `Un dossier « ${name} » existe déjà dans « ${parentPath} »`, msg("apiCatalog.errors.folderDuplicateIn", { name: name, parent: parentPath }))
    : new HttpError(409, `Un dossier « ${name} » existe déjà à la racine`, msg("apiCatalog.errors.folderDuplicateRoot", { name: name }));
}

/**
 * Contrôle global d'un arbre après réordonnancement : pas deux frères de même nom. Fait en
 * mémoire avant d'écrire, pour nommer le doublon au lieu de laisser la contrainte échouer.
 */
export function assertSiblingNamesUnique(folders: Map<string, FolderLink>, parents: Map<string, string | null>): void {
  const vus = new Set<string>();
  for (const [id, parentId] of parents) {
    const folder = folders.get(id);
    if (!folder) continue;
    const key = `${parentId ?? ""}\u0000${folder.name}`;
    if (vus.has(key)) {
      const pathParents = new Map([...folders].map(([k, v]) => [k, { ...v, parentId: parents.get(k) ?? null }]));
      throw folderDuplicateError(folder.name, folderPathLabel(pathParents, parentId));
    }
    vus.add(key);
  }
}
