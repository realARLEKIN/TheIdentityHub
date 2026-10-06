import { buildFormTemplate } from "../formUrlEncoded";
import type { ApiBodyType, ApiMethod, ApiRequestHeader, ApiRequestParam, ApiRequestQueryParam, I18nMessage } from "../types";

/**
 * Lecture d'une collection Postman (v2.0 / v2.1) et conversion en définitions du catalogue d'API.
 *
 * Module PUR : aucun appel réseau, aucun état React. Il prend le JSON, rend un arbre converti —
 * toute la logique de conversion vit ici, et nulle part ailleurs (le serveur ne lit jamais le
 * format Postman : il revalide les définitions déjà converties).
 *
 * Principes (cf. PLAN-import-postman.md) :
 * - AUCUN secret n'est repris : en-têtes d'authentification, blocs `auth`, valeurs de variables
 *   sont écartés et signalés. L'authentification est celle de la Solution, injectée par le moteur.
 * - Fidélité avant complétude : ce qui ne se convertit pas exactement est dit (requête
 *   « partielle » avec ses motifs, ou « non importable »), jamais transformé en silence.
 * - Toute définition produite ne référence que des paramètres qu'elle déclare : elle passe le
 *   garde-fou `assertTemplatesAreSafe` du serveur.
 */

export const POSTMAN_MAX_FILE_BYTES = 10 * 1024 * 1024;

const API_METHODS: readonly ApiMethod[] = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"];

/** Définition convertie, prête à être envoyée (après sélection) à la route d'import. */
export type ApiRequestDefinitionDraft = {
  nom: string;
  description: string | null;
  method: ApiMethod;
  pathTemplate: string;
  headers: ApiRequestHeader[];
  queryParams: ApiRequestQueryParam[];
  bodyType: ApiBodyType;
  bodyTemplate: string | null;
  params: ApiRequestParam[];
};

export type PostmanImportNode =
  | { kind: "folder"; key: string; nom: string; description?: string; enfants: PostmanImportNode[] }
  | {
      kind: "request";
      key: string;
      nom: string;
      /** Méthode d'origine, pour l'affichage (y compris une méthode non prise en charge). */
      method: string;
      status: "importable" | "partial" | "unsupported";
      /** Ce qui n'a pas pu être repris fidèlement — vide si "importable". */
      reasons: I18nMessage[];
      /** Écarts SANS perte de fonction (en-tête d'authentification écarté…), pour information. */
      notes: I18nMessage[];
      /** Absente si "unsupported". */
      definition?: ApiRequestDefinitionDraft;
    };

export type PostmanParseResult =
  | {
      ok: true;
      collectionNom: string;
      tree: PostmanImportNode[];
      /** Préfixes de base détectés, du plus fréquent au moins fréquent. */
      detectedPrefixes: string[];
      /** Préfixe effectivement retiré des URL. */
      basePrefix: string;
      /** Ce qui n'est pas importé au niveau de la collection (authentification, scripts…). */
      notices: I18nMessage[];
    }
  | { ok: false; error: I18nMessage };

const K = "apiCatalog.postman";
const m = (key: string, params?: Record<string, string | number>): I18nMessage =>
  params ? { key: `${K}.${key}`, params } : { key: `${K}.${key}` };

// ---------------------------------------------------------------------------
// Lecture du fichier
// ---------------------------------------------------------------------------

/** Texte du fichier → JSON. Retire un BOM UTF-8 ; une erreur de syntaxe est rendue avec sa position. */
export function readPostmanJson(text: string): { ok: true; json: unknown } | { ok: false; error: I18nMessage } {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  try {
    return { ok: true, json: JSON.parse(clean) };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return { ok: false, error: m("errors.invalidJson", { detail }) };
  }
}

// ---------------------------------------------------------------------------
// Petits utilitaires de lecture tolérante (le format Postman est lâche)
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

/** Une description Postman est une chaîne OU un objet `{ content, type }`. */
function readDescription(value: unknown): string | undefined {
  const text = isObject(value) ? str(value.content) : typeof value === "string" ? value : "";
  return text.trim() ? text.trim() : undefined;
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function hasScript(events: unknown): boolean {
  return arr(events).some((e) => {
    if (!isObject(e) || !isObject(e.script)) return false;
    const exec = e.script.exec;
    const code = Array.isArray(exec) ? exec.join("\n") : str(exec);
    return code.trim().length > 0;
  });
}

function authType(auth: unknown): string | null {
  if (!isObject(auth)) return null;
  const type = str(auth.type);
  return type && type !== "noauth" ? type : null;
}

// ---------------------------------------------------------------------------
// Variables → paramètres déclarés
// ---------------------------------------------------------------------------

/** `{{var}}` Postman (espaces tolérés autour du nom). */
const POSTMAN_VAR = /\{\{\s*([^{}]+?)\s*\}\}/g;
/** Même motif sans `g` : `.test()` sur une regex globale avance `lastIndex` (résultats faux). */
const HAS_POSTMAN_VAR = /\{\{\s*[^{}]+?\s*\}\}/;
/** Jeton de gabarit Identity Hub — identique à celui reconnu par le serveur. */
const IH_PLACEHOLDER = /\{([a-zA-Z0-9_.]+)\}/g;
/** En-têtes qui portent une authentification : écartés, le moteur injecte celle de la Solution. */
const AUTH_HEADER_EXACT = /^(authorization|proxy-authorization|cookie)$/i;
const AUTH_HEADER_PATTERN = /api[-_]?key|token|secret/i;

/**
 * Paramètres déclarés d'UNE requête : une variable Postman distincte = un paramètre, quel que soit
 * le nombre de fois où elle est utilisée. La clé est assainie (`user-id` → `user_id`) et
 * dédoublonnée (`user_id`, `user_id_2`) ; le libellé garde le nom Postman, que l'utilisateur reconnaît.
 */
class ParamRegistry {
  private byOrigin = new Map<string, string>();
  private keys = new Set<string>();
  readonly params: ApiRequestParam[] = [];
  readonly dynamicVars: string[] = [];

  /** `origin` distingue les variables `{{x}}` des variables de chemin `:x`. */
  keyFor(origin: string, name: string, label: string): string {
    const known = this.byOrigin.get(origin);
    if (known) return known;
    const base = name.replace(/[^a-zA-Z0-9_]/g, "_") || "var";
    let key = base;
    for (let n = 2; this.keys.has(key); n++) key = `${base}_${n}`;
    this.keys.add(key);
    this.byOrigin.set(origin, key);
    this.params.push({ cle: key, label: label.trim() || name, type: "string", required: true });
    return key;
  }

  /** `{{nom}}` → `{cle}`. Les variables dynamiques (`{{$guid}}`) deviennent un paramètre à fournir. */
  variable(name: string): string {
    if (name.startsWith("$")) {
      const bare = name.slice(1);
      if (!this.dynamicVars.includes(name)) this.dynamicVars.push(name);
      return `{${this.keyFor(`var:${name}`, bare, name)}}`;
    }
    return `{${this.keyFor(`var:${name}`, name, name)}}`;
  }
}

/**
 * Texte Postman → gabarit Identity Hub. Renvoie `conflict` si le texte contient DÉJÀ un jeton à
 * accolade simple (`{id}`) : Postman l'envoie tel quel, Identity Hub le substituerait — aucune
 * conversion n'est fidèle, la requête est alors non importable.
 */
function convertTemplate(text: string, registry: ParamRegistry): { value: string; conflict: string | null } {
  const outside = text.replace(POSTMAN_VAR, "");
  const literal = [...outside.matchAll(IH_PLACEHOLDER)][0];
  const value = text.replace(POSTMAN_VAR, (_all, name: string) => registry.variable(name));
  return { value, conflict: literal ? literal[0] : null };
}

// ---------------------------------------------------------------------------
// URL
// ---------------------------------------------------------------------------

type ParsedUrl = {
  /** Partie avant `?` (schéma + hôte + chemin), telle qu'écrite dans Postman. */
  base: string;
  query: { key: string; value: string; disabled: boolean }[];
  /** Description des variables de chemin `:x` (url.variable[]). */
  pathVarLabels: Map<string, string>;
};

function splitQuery(qs: string): { key: string; value: string; disabled: boolean }[] {
  if (!qs) return [];
  return qs
    .split("&")
    .filter((chunk) => chunk !== "")
    .map((chunk) => {
      const idx = chunk.indexOf("=");
      return { key: idx < 0 ? chunk : chunk.slice(0, idx), value: idx < 0 ? "" : chunk.slice(idx + 1), disabled: false };
    });
}

function parseUrl(url: unknown): ParsedUrl {
  const pathVarLabels = new Map<string, string>();
  if (!isObject(url)) {
    const raw = str(url).split("#")[0];
    const q = raw.indexOf("?");
    return { base: q < 0 ? raw : raw.slice(0, q), query: q < 0 ? [] : splitQuery(raw.slice(q + 1)), pathVarLabels };
  }

  for (const v of arr(url.variable)) {
    if (!isObject(v) || !str(v.key)) continue;
    const label = readDescription(v.description);
    if (label) pathVarLabels.set(str(v.key), label);
  }

  let base: string;
  let rawQuery = "";
  if (typeof url.raw === "string" && url.raw) {
    const raw = url.raw.split("#")[0];
    const q = raw.indexOf("?");
    base = q < 0 ? raw : raw.slice(0, q);
    rawQuery = q < 0 ? "" : raw.slice(q + 1);
  } else {
    // Sans `raw` : reconstruction depuis host / path.
    const protocol = str(url.protocol);
    const host = Array.isArray(url.host) ? url.host.map(str).join(".") : str(url.host);
    const path = Array.isArray(url.path) ? url.path.map((p) => (isObject(p) ? str(p.value) : str(p))).join("/") : str(url.path);
    base = `${protocol ? `${protocol}://` : ""}${host}${path ? `/${path}` : ""}`;
  }

  // Le tableau `query` porte l'état « désactivé » : il fait foi quand il existe.
  const query = Array.isArray(url.query)
    ? url.query
        .filter(isObject)
        .map((q) => ({ key: str(q.key), value: str(q.value), disabled: q.disabled === true }))
    : splitQuery(rawQuery);
  return { base, query, pathVarLabels };
}

/** Préfixe « de base » candidat d'une URL : première variable, ou schéma + hôte. */
function prefixCandidate(base: string): string | null {
  const variable = /^\{\{\s*[^{}]+?\s*\}\}/.exec(base);
  if (variable) return variable[0];
  const origin = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]+/i.exec(base);
  return origin ? origin[0] : null;
}

// ---------------------------------------------------------------------------
// Conversion d'une requête
// ---------------------------------------------------------------------------

type RequestNode = Extract<PostmanImportNode, { kind: "request" }>;

type Counters = {
  scripts: number;
  responses: number;
  disabledQuery: number;
  disabledHeaders: number;
  authHeaders: number;
  settings: number;
};

function convertRequest(
  item: Json,
  key: string,
  basePrefix: string,
  inheritedScript: boolean,
  counters: Counters
): RequestNode {
  const nom = str(item.name).trim() || "Request";
  // `request` peut être une simple chaîne d'URL (GET implicite).
  const request: Json = isObject(item.request) ? item.request : { url: item.request };
  const method = (str(request.method) || "GET").toUpperCase();

  if (hasScript(item.event) || inheritedScript) counters.scripts++;
  if (arr(item.response).length > 0) counters.responses++;
  if (isObject(item.protocolProfileBehavior) && Object.keys(item.protocolProfileBehavior).length > 0) counters.settings++;

  if (!API_METHODS.includes(method as ApiMethod)) {
    return { kind: "request", key, nom, method, status: "unsupported", reasons: [m("reasons.method", { method })], notes: [] };
  }

  const registry = new ParamRegistry();
  const reasons: I18nMessage[] = [];
  const notes: I18nMessage[] = [];
  const conflicts: string[] = [];
  const conv = (text: string) => {
    const result = convertTemplate(text, registry);
    if (result.conflict) conflicts.push(result.conflict);
    return result.value;
  };

  // --- URL → chemin relatif à la base de la Solution
  const url = parseUrl(request.url);
  let rest: string;
  if (basePrefix && url.base.startsWith(basePrefix)) {
    rest = url.base.slice(basePrefix.length);
  } else {
    // Hors de la base retenue : on retire ce qui ressemble à une base pour garder un chemin
    // relatif, mais la requête est signalée — elle visait un autre hôte.
    const candidate = prefixCandidate(url.base);
    rest = candidate ? url.base.slice(candidate.length) : url.base;
    if (basePrefix || candidate) reasons.push(m("reasons.outsideBase", { url: url.base }));
  }
  if (!rest.startsWith("/")) rest = `/${rest}`;
  // `{{var}}` d'abord (le contrôle des accolades littérales porte sur le texte Postman), puis
  // variables de chemin `:userId` → `{userId}`, libellé = description de la variable.
  const pathTemplate = conv(rest).replace(/(^|\/):([A-Za-z_][A-Za-z0-9_.-]*)/g, (_all, sep: string, name: string) => {
    const cle = registry.keyFor(`path:${name}`, name, url.pathVarLabels.get(name) ?? name);
    return `${sep}{${cle}}`;
  });

  // --- Paramètres de requête
  const queryParams: ApiRequestQueryParam[] = [];
  for (const q of url.query) {
    if (q.disabled) {
      counters.disabledQuery++;
      notes.push(m("notes.disabledQuery", { name: q.key }));
      continue;
    }
    if (!q.key) continue;
    if (HAS_POSTMAN_VAR.test(q.key)) {
      reasons.push(m("reasons.variableInQueryKey", { name: q.key }));
      continue;
    }
    queryParams.push({ cle: q.key, valueTemplate: conv(q.value) });
  }

  // --- Corps
  const body = isObject(request.body) ? request.body : null;
  const mode = body ? str(body.mode) : "";
  let bodyType: ApiBodyType = "none";
  let bodyTemplate: string | null = null;
  const rawHeaders = arr(request.header).filter(isObject);
  const contentType = rawHeaders.find((h) => str(h.key).toLowerCase() === "content-type" && h.disabled !== true);
  if (body && body.disabled !== true && mode) {
    if (mode === "raw") {
      const raw = str(body.raw);
      const options = isObject(body.options) && isObject(body.options.raw) ? body.options.raw : null;
      const language = options ? str(options.language).toLowerCase() : "";
      const looksJson =
        language === "json" ||
        (!language && (/json/i.test(str(contentType?.value)) || /^[[{]/.test(raw.trim())));
      if (!raw.trim()) {
        // Corps vide : rien à envoyer.
      } else if (looksJson) {
        bodyType = "json";
        bodyTemplate = conv(raw);
      } else {
        reasons.push(m("reasons.rawBody", { language: language || "text" }));
      }
    } else if (mode === "urlencoded") {
      const pairs = arr(body.urlencoded)
        .filter(isObject)
        .filter((p) => p.disabled !== true && str(p.key) !== "")
        .map((p) => ({ cle: conv(str(p.key)), valeur: conv(str(p.value)) }));
      if (pairs.length > 0) {
        bodyType = "form_urlencoded";
        bodyTemplate = buildFormTemplate(pairs);
      }
    } else {
      reasons.push(m("reasons.bodyMode", { mode }));
    }
  }

  // --- En-têtes
  const headers: ApiRequestHeader[] = [];
  for (const h of rawHeaders) {
    const name = str(h.key).trim();
    if (!name) continue;
    if (h.disabled === true) {
      counters.disabledHeaders++;
      notes.push(m("notes.disabledHeader", { name }));
      continue;
    }
    if (AUTH_HEADER_EXACT.test(name) || AUTH_HEADER_PATTERN.test(name)) {
      counters.authHeaders++;
      notes.push(m("notes.authHeader", { name }));
      continue;
    }
    if (name.toLowerCase() === "content-type" && (bodyType === "json" || bodyType === "form_urlencoded")) {
      notes.push(m("notes.contentType"));
      continue;
    }
    if (HAS_POSTMAN_VAR.test(name)) {
      reasons.push(m("reasons.variableInHeaderName", { name }));
      continue;
    }
    headers.push({ nom: name, valueTemplate: conv(str(h.value)) });
  }

  if (authType(request.auth)) notes.push(m("notes.requestAuth", { type: authType(request.auth)! }));

  if (conflicts.length > 0) {
    return {
      kind: "request",
      key,
      nom,
      method,
      status: "unsupported",
      reasons: [m("reasons.literalPlaceholder", { token: [...new Set(conflicts)].join(", ") })],
      notes,
    };
  }

  for (const name of registry.dynamicVars) reasons.push(m("reasons.dynamicVariable", { name: `{{${name}}}` }));

  const definition: ApiRequestDefinitionDraft = {
    nom,
    description: readDescription(request.description) ?? readDescription(item.description) ?? null,
    method: method as ApiMethod,
    pathTemplate,
    headers,
    queryParams,
    bodyType,
    bodyTemplate,
    params: registry.params,
  };
  return { kind: "request", key, nom, method, status: reasons.length > 0 ? "partial" : "importable", reasons, notes, definition };
}

// ---------------------------------------------------------------------------
// Collection
// ---------------------------------------------------------------------------

function collectBases(items: unknown[], out: string[], depth = 0) {
  if (depth > 200) return;
  for (const item of items) {
    if (!isObject(item)) continue;
    if (Array.isArray(item.item)) collectBases(item.item, out, depth + 1);
    else if ("request" in item) {
      const request = isObject(item.request) ? item.request : { url: item.request };
      out.push(parseUrl(request.url).base);
    }
  }
}

/** Préfixes candidats, du plus fréquent au moins fréquent (à égalité : ordre d'apparition). */
export function detectBasePrefixes(items: unknown[]): string[] {
  const bases: string[] = [];
  collectBases(items, bases);
  const counts = new Map<string, number>();
  for (const base of bases) {
    const candidate = prefixCandidate(base);
    if (candidate) counts.set(candidate, (counts.get(candidate) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([prefix]) => prefix);
}

export function parsePostmanCollection(json: unknown, options: { basePrefix: string | null }): PostmanParseResult {
  if (!isObject(json)) return { ok: false, error: m("errors.notCollection") };

  if (!Array.isArray(json.item)) {
    if (Array.isArray(json.requests) || Array.isArray(json.folders)) return { ok: false, error: m("errors.v1") };
    if (Array.isArray(json.values)) return { ok: false, error: m("errors.environment") };
    return { ok: false, error: m("errors.notCollection") };
  }

  const info = isObject(json.info) ? json.info : {};
  const schema = str(info.schema);
  if (!/collection\/v2\.[01]\.0/.test(schema)) return { ok: false, error: m("errors.unsupportedSchema", { schema: schema || "—" }) };

  const detectedPrefixes = detectBasePrefixes(json.item);
  const basePrefix = options.basePrefix ?? detectedPrefixes[0] ?? "";

  const counters: Counters = { scripts: 0, responses: 0, disabledQuery: 0, disabledHeaders: 0, authHeaders: 0, settings: 0 };
  const authTypes = new Set<string>();
  let folderDescriptions = 0;
  let requestCount = 0;

  const collectionAuth = authType(json.auth);
  if (collectionAuth) authTypes.add(collectionAuth);

  const walk = (items: unknown[], prefix: string, inheritedScript: boolean, depth: number): PostmanImportNode[] => {
    if (depth > 200) return [];
    const nodes: PostmanImportNode[] = [];
    items.forEach((raw, index) => {
      if (!isObject(raw)) return;
      const key = prefix ? `${prefix}/${index}` : String(index);
      if (Array.isArray(raw.item)) {
        const folderAuth = authType(raw.auth);
        if (folderAuth) authTypes.add(folderAuth);
        const description = readDescription(raw.description);
        if (description) folderDescriptions++;
        nodes.push({
          kind: "folder",
          key,
          nom: str(raw.name).trim() || "Folder",
          ...(description ? { description } : {}),
          enfants: walk(raw.item, key, inheritedScript || hasScript(raw.event), depth + 1),
        });
      } else if ("request" in raw) {
        requestCount++;
        const requestAuth = isObject(raw.request) ? authType(raw.request.auth) : null;
        if (requestAuth) authTypes.add(requestAuth);
        nodes.push(convertRequest(raw, key, basePrefix, inheritedScript, counters));
      }
    });
    return nodes;
  };

  const tree = walk(json.item, "", hasScript(json.event), 0);
  if (requestCount === 0) return { ok: false, error: m("errors.empty") };

  const notices: I18nMessage[] = [];
  if (authTypes.size > 0) notices.push(m("notices.auth", { types: [...authTypes].join(", ") }));
  const variables = arr(json.variable).length;
  if (variables > 0) notices.push(m("notices.variableValues", { count: variables }));
  if (counters.authHeaders > 0) notices.push(m("notices.authHeaders", { count: counters.authHeaders }));
  if (counters.scripts > 0) notices.push(m("notices.scripts", { count: counters.scripts }));
  if (counters.responses > 0) notices.push(m("notices.responses", { count: counters.responses }));
  if (counters.disabledQuery + counters.disabledHeaders > 0)
    notices.push(m("notices.disabled", { count: counters.disabledQuery + counters.disabledHeaders }));
  if (folderDescriptions > 0) notices.push(m("notices.folderDescriptions", { count: folderDescriptions }));
  if (counters.settings > 0) notices.push(m("notices.settings", { count: counters.settings }));

  return { ok: true, collectionNom: str(info.name).trim() || "Postman", tree, detectedPrefixes, basePrefix, notices };
}

// ---------------------------------------------------------------------------
// Aides à la sélection et au plan d'import (partagées par la modale)
// ---------------------------------------------------------------------------

export function summarizeTree(tree: PostmanImportNode[]) {
  const totals = { folders: 0, requests: 0, partial: 0, unsupported: 0 };
  const visit = (nodes: PostmanImportNode[]) => {
    for (const node of nodes) {
      if (node.kind === "folder") {
        totals.folders++;
        visit(node.enfants);
      } else {
        totals.requests++;
        if (node.status === "partial") totals.partial++;
        if (node.status === "unsupported") totals.unsupported++;
      }
    }
  };
  visit(tree);
  return totals;
}

/** Clés des requêtes sélectionnables (non « unsupported ») d'un sous-arbre. */
export function selectableRequestKeys(nodes: PostmanImportNode[]): string[] {
  const keys: string[] = [];
  const visit = (list: PostmanImportNode[]) => {
    for (const node of list) {
      if (node.kind === "folder") visit(node.enfants);
      else if (node.status !== "unsupported") keys.push(node.key);
    }
  };
  visit(nodes);
  return keys;
}

/**
 * Nom d'une requête importée qui entre en conflit (décision D2 : le nom reste unique par
 * Solution). Premier recours : qualifier par le dossier Postman — `Get user (v2)` ; ensuite un
 * numéro. Le serveur applique EXACTEMENT la même règle : l'aperçu n'est qu'une annonce.
 */
export function uniqueRequestName(nom: string, folderNom: string | null, taken: Set<string>): string {
  if (!taken.has(nom)) return nom;
  const qualified = folderNom ? `${nom} (${folderNom})` : null;
  if (qualified && !taken.has(qualified)) return qualified;
  const base = qualified ?? nom;
  let n = 2;
  while (taken.has(`${base} (${n})`)) n++;
  return `${base} (${n})`;
}

export type PostmanImportPlan = {
  folders: { tempId: string; parentTempId: string | null; nom: string }[];
  requests: { key: string; folderTempId: string | null; originalNom: string; definition: ApiRequestDefinitionDraft }[];
};

/**
 * Plan d'import des requêtes sélectionnées : seuls les dossiers qui contiennent au moins une
 * requête retenue sont créés. `wrapperNom` regroupe tout sous un dossier (décision D5).
 */
export function buildImportPlan(tree: PostmanImportNode[], selected: Set<string>, wrapperNom: string | null): PostmanImportPlan {
  const plan: PostmanImportPlan = { folders: [], requests: [] };
  const wrapperId = wrapperNom ? "wrapper" : null;
  if (wrapperNom) plan.folders.push({ tempId: "wrapper", parentTempId: null, nom: wrapperNom });

  const visit = (nodes: PostmanImportNode[], parentTempId: string | null) => {
    for (const node of nodes) {
      if (node.kind === "folder") {
        if (!selectableRequestKeys(node.enfants).some((k) => selected.has(k))) continue;
        const tempId = `f:${node.key}`;
        plan.folders.push({ tempId, parentTempId, nom: node.nom });
        visit(node.enfants, tempId);
      } else if (node.definition && node.status !== "unsupported" && selected.has(node.key)) {
        plan.requests.push({ key: node.key, folderTempId: parentTempId, originalNom: node.nom, definition: node.definition });
      }
    }
  };
  visit(tree, wrapperId);
  return plan;
}
