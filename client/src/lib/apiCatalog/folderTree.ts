import type { ApiRequestFolder } from "@/lib/types";

/**
 * Lecture de l'arbre des dossiers du catalogue (`parentId` null = racine).
 *
 * Les remontées sont bornées par le nombre de dossiers, comme côté serveur : une donnée abîmée
 * (boucle) ne doit jamais figer l'écran.
 */

/** Dossiers enfants de chaque dossier (clé `null` = racine), dans l'ordre reçu du serveur. */
export function childFoldersByParent(folders: ApiRequestFolder[]): Map<string | null, ApiRequestFolder[]> {
  const ids = new Set(folders.map((f) => f.id));
  const map = new Map<string | null, ApiRequestFolder[]>();
  for (const folder of folders) {
    // Un parent introuvable (donnée incohérente) range le dossier à la racine plutôt que de le perdre.
    const key = folder.parentId && ids.has(folder.parentId) ? folder.parentId : null;
    const list = map.get(key) ?? [];
    list.push(folder);
    map.set(key, list);
  }
  return map;
}

/** Ids du dossier et de tous ses descendants. */
export function descendantIds(folders: ApiRequestFolder[], rootId: string): Set<string> {
  const children = childFoldersByParent(folders);
  const result = new Set<string>([rootId]);
  const stack = [rootId];
  while (stack.length > 0 && result.size <= folders.length) {
    const id = stack.pop()!;
    for (const child of children.get(id) ?? []) {
      if (result.has(child.id)) continue;
      result.add(child.id);
      stack.push(child.id);
    }
  }
  return result;
}

/** Chemin lisible d'un dossier : `v1 / Users`. */
export function folderPath(folders: ApiRequestFolder[], id: string | null): string {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const names: string[] = [];
  let courant = id;
  for (let pas = 0; courant && pas <= folders.length; pas += 1) {
    const folder = byId.get(courant);
    if (!folder) break;
    names.unshift(folder.name);
    courant = folder.parentId;
  }
  return names.join(" / ");
}

/** Dossiers en ordre d'arbre (parent puis ses enfants), avec leur chemin et leur profondeur. */
export function flattenFolderTree(folders: ApiRequestFolder[]): { folder: ApiRequestFolder; path: string; depth: number }[] {
  const children = childFoldersByParent(folders);
  const out: { folder: ApiRequestFolder; path: string; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (parentId: string | null, prefix: string, depth: number) => {
    for (const folder of children.get(parentId) ?? []) {
      if (seen.has(folder.id)) continue;
      seen.add(folder.id);
      const path = prefix ? `${prefix} / ${folder.name}` : folder.name;
      out.push({ folder, path, depth });
      walk(folder.id, path, depth + 1);
    }
  };
  walk(null, "", 0);
  return out;
}
