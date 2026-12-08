/** Résout un chemin pointillé simple (ex: "data.access_token") dans un objet JSON désérialisé. */
export function getByPath(value: unknown, path: string): unknown {
  return path
    .split(".")
    .map((segment) => segment.trim())
    .filter(Boolean)
    .reduce<unknown>((acc, key) => {
      if (acc && typeof acc === "object" && key in (acc as Record<string, unknown>)) {
        return (acc as Record<string, unknown>)[key];
      }
      return undefined;
    }, value);
}

/**
 * Marqueur de traversée de liste dans un chemin : `conditions[].attribute` désigne l'attribut
 * de CHAQUE élément de `conditions`.
 *
 * `getByPath` ne l'interprète volontairement pas : il sert aussi à l'extraction du jeton
 * d'authentification, au lien de pagination et aux liaisons de séquence, où un chemin doit
 * toujours désigner UNE valeur. La traversée de liste est une lecture distincte, réservée aux
 * chemins qui la demandent explicitement.
 */
export const LIST_MARKER = "[]";

export function hasListMarker(path: string): boolean {
  return path.includes(LIST_MARKER);
}

function readKey(source: unknown, key: string): unknown {
  if (source && typeof source === "object" && key in (source as Record<string, unknown>)) {
    return (source as Record<string, unknown>)[key];
  }
  return undefined;
}

/**
 * Toutes les valeurs désignées par un chemin qui traverse des listes.
 *
 * `conditions[].attribute` → `["statuskey", …]` ; `a[].b[].c` → à plat, sur les deux niveaux.
 * Un segment sans marqueur se lit comme dans `getByPath`. Un élément où le champ est ABSENT ne
 * produit rien, alors qu'un champ présent à `null` produit `null` : c'est ce qui permet à un
 * critère `is_null` de distinguer « aucune valeur » de « une valeur vide ».
 */
export function getAllByPath(value: unknown, path: string): unknown[] {
  const segments = path
    .split(".")
    .map((segment) => segment.trim())
    .filter(Boolean);

  let courant: unknown[] = [value];
  for (const segment of segments) {
    if (segment.endsWith(LIST_MARKER)) {
      const cle = segment.slice(0, -LIST_MARKER.length);
      courant = courant.flatMap((source) => {
        const liste = cle ? readKey(source, cle) : source;
        return Array.isArray(liste) ? liste : [];
      });
    } else {
      courant = courant.flatMap((source) => {
        const valeur = readKey(source, segment);
        return valeur === undefined ? [] : [valeur];
      });
    }
  }
  return courant;
}
