/**
 * Valeurs propres à un environnement : ce qui diffère d'un tenant à l'autre PAR NATURE (hôte d'une
 * API cible `api-dev.domain.com` / `api.domain.com`, suffixe de domaine, compte de service…).
 *
 * Chaque environnement donne une valeur à des noms communs (`apiHost` = api-dev.domain.com sur DEV,
 * api.domain.com sur PROD). Alors :
 *   - à la comparaison, chaque valeur est remplacée par `{{nom}}` dans le texte des objets de SON
 *     environnement : `https://api-dev.domain.com/v1` et `https://api.domain.com/v1` deviennent tous deux
 *     `https://{{apiHost}}/v1` et ne sont plus une différence ;
 *   - à l'alignement, une valeur copiée de la source est traduite en celle de la cible ;
 *   - `{{nom}}` dans les champs ajoutés à toute écriture (writeExtras) prend la valeur de la cible.
 * Seuls les textes changent (jamais les clés ni la forme des objets) ; les valeurs les plus longues
 * passent d'abord, pour qu'une valeur contenue dans une autre ne la coupe pas.
 */

type Json = unknown;
type Row = Record<string, unknown>;
export type EnvValues = Record<string, string>;

export const VALUE_NAME = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
/** Une valeur trop courte (« dev ») remplacerait n'importe quel mot : 3 caractères au moins. */
export const MIN_VALUE_LENGTH = 3;

const isObj = (v: unknown): v is Row => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Remplace dans tous les textes de `v` (à toute profondeur) ; renvoie la même référence si rien ne change. */
function mapStrings(v: Json, fn: (s: string) => string): Json {
  if (typeof v === "string") return fn(v);
  if (Array.isArray(v)) {
    const out = v.map((x) => mapStrings(x, fn));
    return out.some((x, i) => x !== v[i]) ? out : v;
  }
  if (!isObj(v)) return v;
  let changed = false;
  const out: Row = {};
  for (const [k, x] of Object.entries(v)) {
    out[k] = mapStrings(x, fn);
    if (out[k] !== x) changed = true;
  }
  return changed ? out : v;
}

/** Remplacement simultané (une valeur remplacée n'est pas re-remplacée) ; null si rien à remplacer. */
function replacer(pairs: [string, string][]): ((s: string) => string) | null {
  const usable = pairs.filter(([from]) => from.length >= MIN_VALUE_LENGTH).sort((a, b) => b[0].length - a[0].length);
  if (!usable.length) return null;
  const to = new Map(usable);
  const re = new RegExp(usable.map(([from]) => escape(from)).join("|"), "g");
  return (s) => (s.length >= MIN_VALUE_LENGTH ? s.replace(re, (m) => to.get(m) ?? m) : s);
}

/** Vue comparée : chaque valeur de l'environnement remplacée par `{{nom}}`. */
export function tokenize(v: Json, values: EnvValues): Json {
  const fn = replacer(Object.entries(values).map(([name, value]) => [value, `{{${name}}}`]));
  return fn ? mapStrings(v, fn) : v;
}

/** Valeurs de la source traduites en celles de la cible (noms connus des deux côtés). */
export function translate(v: Json, from: EnvValues, to: EnvValues): Json {
  const pairs = Object.entries(from).flatMap(([name, value]): [string, string][] => (to[name] !== undefined && to[name] !== value ? [[value, to[name]]] : []));
  const fn = replacer(pairs);
  return fn ? mapStrings(v, fn) : v;
}

/** `{{nom}}` remplacé par la valeur de l'environnement ; les noms sans valeur sont rendus à part. */
export function resolveTokens<T>(v: T, values: EnvValues): { value: T; missing: string[] } {
  const missing = new Set<string>();
  const value = mapStrings(v, (s) =>
    s.replace(/\{\{([A-Za-z][A-Za-z0-9_.-]*)\}\}/g, (m, name: string) => {
      if (values[name] !== undefined) return values[name];
      missing.add(name);
      return m;
    })
  ) as T;
  return { value, missing: [...missing] };
}

/** Lecture tolérante de la colonne JSON (objet nom → valeur, textes seulement). */
export function parseValues(raw: string | null | undefined): EnvValues {
  try {
    const v = JSON.parse(raw ?? "{}");
    if (!isObj(v)) return {};
    return Object.fromEntries(Object.entries(v).filter(([k, x]) => VALUE_NAME.test(k) && typeof x === "string" && x.length > 0)) as EnvValues;
  } catch {
    return {};
  }
}

/** Erreur de saisie, ou null : noms valides, valeurs d'au moins 3 caractères, pas deux noms pour une même valeur. */
export function validateValues(values: EnvValues): string | null {
  const seen = new Map<string, string>();
  for (const [name, value] of Object.entries(values)) {
    if (!VALUE_NAME.test(name)) return `Invalid name: ${name}`;
    if (value.length < MIN_VALUE_LENGTH) return `${name}: a value needs at least ${MIN_VALUE_LENGTH} characters`;
    if (value.length > 500) return `${name}: value too long`;
    if (seen.has(value)) return `${name} and ${seen.get(value)} have the same value`;
    seen.set(value, name);
  }
  return null;
}
