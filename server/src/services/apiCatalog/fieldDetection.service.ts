import { getByPath, LIST_MARKER } from "../../lib/objectPath";

/**
 * Détection des champs renvoyés par une réponse d'API, pour préremplir le contrat de sortie
 * d'une capability sans les saisir à la main.
 *
 * **Seuls les NOMS de champ et leur type inféré sortent d'ici — jamais les valeurs.** La
 * réponse brute peut contenir des données sensibles ; le contrat, lui, ne décrit qu'une forme.
 * C'est le même principe que la sanitisation des steps ailleurs dans le projet.
 *
 * NOTE : jumeau client dans `client/src/lib/apiCatalog/fieldDetection.ts` (import Postman : les
 * exemples de réponse ne quittent pas le navigateur). Ce fichier fait autorité ; toute correction
 * ici doit être reportée là-bas.
 */

export type DetectedFieldType = "string" | "number" | "boolean" | "object" | "array";

export type DetectedField = {
  key: string;
  type: DetectedFieldType;
  /** Vrai si le champ est présent dans TOUS les éléments échantillonnés (indice de `required`). */
  presentInAll: boolean;
};

export type FieldDetection = {
  fields: DetectedField[];
  /** Nombre d'éléments réellement inspectés (une collection est plafonnée). */
  sampledItems: number;
  /** `rootPath` effectivement utilisé (celui de la requête, ou détecté automatiquement). */
  rootPathUsed: string;
  /** Forme de la racine analysée : une liste d'objets, un objet unique, ou rien d'exploitable. */
  shape: "array" | "object" | "none";
};

/** Plafond d'échantillonnage : inspecter quelques dizaines d'éléments suffit à couvrir les clés. */
const SAMPLE_CAP = 50;

/**
 * Profondeur maximale de descente dans les objets imbriqués. Un champ `object` est lu en
 * cascade : ses sous-champs apparaissent en chemin pointillé (`connectionAttributes.host`),
 * compatible avec `getByPath` côté extraction. Le plafond évite un parcours pathologique.
 */
const MAX_DEPTH = 5;
/** Plafond total de champs détectés (objet très large ou récursif) : on arrête d'en ajouter. */
const MAX_FIELDS = 300;

function inferType(value: unknown): DetectedFieldType {
  if (Array.isArray(value)) return "array";
  if (value === null) return "string"; // null ne révèle rien : on retombe sur le défaut du contrat
  switch (typeof value) {
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    case "object":
      return "object";
    default:
      return "string";
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Localise la racine à analyser.
 *
 * Si un `rootPath` est fourni (celui de l'extraction de la requête), on le suit. Sinon on tente
 * une détection : la réponse elle-même si c'est un tableau, sinon la première propriété qui est
 * un tableau d'objets (cas courant `{ items: [...] }`, `{ data: [...] }`), sinon la réponse si
 * c'est un objet (cas d'un « item » unique).
 */
function locateRoot(raw: unknown, rootPath: string): { root: unknown; rootPathUsed: string } {
  if (rootPath.trim()) return { root: getByPath(raw, rootPath), rootPathUsed: rootPath.trim() };
  if (Array.isArray(raw)) return { root: raw, rootPathUsed: "" };

  if (isPlainObject(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      if (Array.isArray(value) && value.some(isPlainObject)) {
        return { root: value, rootPathUsed: key };
      }
    }
  }
  return { root: raw, rootPathUsed: "" };
}

/** État d'agrégation partagé entre les éléments échantillonnés (ordre, type, comptage). */
type Aggregat = {
  position: string[];
  typeParCle: Map<string, DetectedFieldType>;
  compteParCle: Map<string, number>;
};

/**
 * Éléments inspectés par liste imbriquée, pour CHAQUE élément de la collection. Quelques-uns
 * suffisent à révéler la forme des objets d'une liste ; le plafond protège d'une réponse où
 * chaque ligne porte des centaines de sous-éléments.
 */
const ELEMENTS_PAR_LISTE = 20;

/**
 * Parcourt un objet en **cascade** : chaque champ est enregistré, et si sa valeur est
 * elle-même un objet, on descend dedans en préfixant les sous-champs (`parent.enfant`).
 *
 * Une liste d'OBJETS est elle aussi parcourue : le champ garde son entrée `array`, et les
 * champs de ses éléments apparaissent en plus sous `liste[].champ` (`conditions[].attribute`).
 * C'est la même syntaxe que lisent l'extraction et les widgets. Une liste de valeurs simples
 * (`["a", "b"]`) ou vide reste une feuille : elle n'a pas de sous-champ à révéler.
 *
 * `vus` collecte les chemins de CET élément (pour le comptage de présence), tandis que
 * `ordre`/`typeParCle` sont partagés entre tous les éléments. Un sous-champ de liste compte
 * donc « présent » pour un élément de la collection dès qu'UN de ses sous-éléments le porte.
 */
function parcourir(objet: Record<string, unknown>, prefixe: string, depth: number, agg: Aggregat, vus: Set<string>) {
  for (const [key, value] of Object.entries(objet)) {
    if (agg.position.length >= MAX_FIELDS && !agg.typeParCle.has(prefixe ? `${prefixe}.${key}` : key)) return;
    const chemin = prefixe ? `${prefixe}.${key}` : key;

    if (!agg.typeParCle.has(chemin)) {
      agg.position.push(chemin);
      agg.typeParCle.set(chemin, inferType(value));
    } else if (agg.typeParCle.get(chemin) === "string" && value !== null) {
      // Un premier échantillon `null` a pu donner "string" par défaut : on affine si un
      // élément suivant porte une vraie valeur.
      agg.typeParCle.set(chemin, inferType(value));
    }
    vus.add(chemin);

    if (isPlainObject(value) && depth < MAX_DEPTH) {
      parcourir(value, chemin, depth + 1, agg, vus);
    } else if (Array.isArray(value) && depth < MAX_DEPTH) {
      for (const element of value.filter(isPlainObject).slice(0, ELEMENTS_PAR_LISTE)) {
        parcourir(element, `${chemin}${LIST_MARKER}`, depth + 1, agg, vus);
      }
    }
  }
}

export function detectFields(raw: unknown, rootPath: string): FieldDetection {
  const { root, rootPathUsed } = locateRoot(raw, rootPath);

  // Une collection d'objets, ou un objet unique : dans les deux cas on parcourt en cascade et
  // on préserve l'ordre de première apparition (plus lisible qu'un tri alphabétique).
  const objets = Array.isArray(root) ? root.filter(isPlainObject).slice(0, SAMPLE_CAP) : isPlainObject(root) ? [root] : [];

  if (objets.length === 0) return { fields: [], sampledItems: 0, rootPathUsed, shape: "none" };

  const agg: Aggregat = { position: [], typeParCle: new Map(), compteParCle: new Map() };
  for (const objet of objets) {
    const vus = new Set<string>();
    parcourir(objet, "", 0, agg, vus);
    for (const chemin of vus) agg.compteParCle.set(chemin, (agg.compteParCle.get(chemin) ?? 0) + 1);
  }

  return {
    fields: agg.position.map((key) => ({
      key,
      type: agg.typeParCle.get(key)!,
      presentInAll: agg.compteParCle.get(key) === objets.length,
    })),
    sampledItems: objets.length,
    rootPathUsed,
    shape: Array.isArray(root) ? "array" : "object",
  };
}
