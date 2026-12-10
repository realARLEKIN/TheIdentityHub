import { buildFormTemplate } from "../formUrlEncoded";
import type { ApiBodyType, ApiMethod, ApiPagination, ApiRequestHeader, ApiRequestParam, ApiRequestQueryParam, I18nMessage } from "../types";

/**
 * Lecture d'une collection Postman (v2.0 / v2.1) et conversion en définitions du catalogue d'API.
 *
 * Module PUR : aucun appel réseau, aucun état React. Il prend le JSON, rend un arbre converti —
 * toute la logique de conversion vit ici, et nulle part ailleurs (le serveur ne lit jamais le
 * format Postman : il revalide les définitions déjà converties).
 *
 * Principes (cf. SPECIFICATION.md §6.3) :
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
  name: string;
  description: string | null;
  method: ApiMethod;
  pathTemplate: string;
  headers: ApiRequestHeader[];
  queryParams: ApiRequestQueryParam[];
  bodyType: ApiBodyType;
  bodyTemplate: string | null;
  params: ApiRequestParam[];
  /** Pagination pré-remplie quand la collection porte un couple offset / limit. */
  pagination?: ApiPagination;
};

export type PostmanImportNode =
  | { kind: "folder"; key: string; name: string; description?: string; children: PostmanImportNode[] }
  | {
      kind: "request";
      key: string;
      name: string;
      /** Méthode d'origine, pour l'affichage (y compris une méthode non prise en charge). */
      method: string;
      status: "importable" | "partial" | "unsupported";
      /** Ce qui n'a pas pu être repris fidèlement — vide si "importable". */
      reasons: I18nMessage[];
      /** Écarts SANS perte de fonction (en-tête d'authentification écarté…), pour information. */
      notes: I18nMessage[];
      /** Absente si "unsupported". */
      definition?: ApiRequestDefinitionDraft;
      /**
       * Premier exemple de réponse JSON enregistré dans Postman (un 2xx de préférence). Il ne
       * quitte JAMAIS le navigateur : il sert seulement à proposer un contrat de capability
       * (noms et types de champs) après l'import.
       */
      example?: unknown;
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
      /**
       * Valeur de la variable de préfixe (`{{baseUrl}}` → `https://{tenant}.api.identitynow.com`),
       * lue SEULEMENT pour la comparer à l'URL API de la Solution — jamais importée.
       */
      basePrefixValue: string | null;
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

function isOauthScript(events: unknown): boolean {
  return arr(events).some((e) => {
    if (!isObject(e) || !isObject(e.script)) return false;
    const exec = e.script.exec;
    const code = Array.isArray(exec) ? exec.join("\n") : str(exec);
    return /oauth\/token|client_credentials|grant_type/i.test(code);
  });
}

/**
 * Valeur d'une variable de préfixe (`{{baseUrl}}`), variables imbriquées résolues depuis la
 * collection ; `{{tenant}}` devient le `{tenant}` d'Identity Hub. Lue pour comparaison avec
 * l'URL API de la Solution, jamais importée (décision D4) — et seulement si elle a la forme
 * d'une URL.
 */
function resolvePrefixValue(prefix: string, variables: unknown): string | null {
  const name = /^\{\{\s*([^{}]+?)\s*\}\}$/.exec(prefix)?.[1];
  if (!name) return null;
  const values = new Map(arr(variables).filter(isObject).map((v) => [str(v.key), str(v.value)]));
  let value = values.get(name);
  if (!value) return null;
  for (let pass = 0; pass < 5 && /\{\{/.test(value); pass++) {
    value = value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (all, inner: string) =>
      /^tenant$/i.test(inner) ? "{tenant}" : (values.get(inner) ?? all)
    );
  }
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : null;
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
const HAS_POSTMAN_VAR = /\{\{\s*[^{}]+?\s*\}\}/;
/** Jeton de gabarit Identity Hub — identique à celui reconnu par le serveur. */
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
  keyFor(origin: string, name: string, label: string, required = true, defaultValue?: string, type: ApiRequestParam["type"] = "string"): string {
    const known = this.byOrigin.get(origin);
    if (known) return known;
    const base = name.replace(/[^a-zA-Z0-9_]/g, "_") || "var";
    let key = base;
    for (let n = 2; this.keys.has(key); n++) key = `${base}_${n}`;
    this.keys.add(key);
    this.byOrigin.set(origin, key);
    this.params.push({ key: key, label: label.trim() || name, type, required, ...(defaultValue !== undefined ? { defaultValue } : {}) });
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

/** Accolade simple dans le texte Postman, éventuellement précédée d'un `$` (`${x}`). */
// Le tiret est admis (`{redirect-uri}`) : invisible pour le moteur, mais c'est le même
// emplacement de documentation, qui devient un paramètre à la clé assainie (`redirect_uri`).
const LITERAL_BRACE = /(\$?)\{([a-zA-Z0-9_.-]+)\}/g;

/**
 * Texte Postman → gabarit Identity Hub.
 *
 * Une accolade simple déjà présente dans le texte (`/sod-violations/{sodKey}`) est, dans une
 * collection de documentation, un emplacement « à remplacer » : Postman l'enverrait tel quel
 * (et l'appel échouerait), Identity Hub en fait un paramètre déclaré — c'est l'intention de
 * l'auteur, et elle est signalée (`placeholders`). En revanche `${x}` (gabarit propre à la
 * cible, ex. Saviynt `${task.accountName}`) et une clé pointée (`{env.tenant}`) doivent
 * arriver INTACTS à la cible ; le moteur les substituerait sans échappement possible : ce sont
 * des `conflicts`, et la requête est alors non importable.
 */
function convertTemplate(
  text: string,
  registry: ParamRegistry
): { value: string; conflicts: string[]; placeholders: string[] } {
  const conflicts: string[] = [];
  const placeholders: string[] = [];
  // Segments pairs : texte littéral ; impairs : noms des variables `{{…}}`.
  const value = text
    .split(/\{\{\s*([^{}]+?)\s*\}\}/)
    .map((segment, index) => {
      if (index % 2 === 1) return registry.variable(segment);
      return segment.replace(LITERAL_BRACE, (all, dollar: string, name: string) => {
        if (dollar || name.includes(".")) {
          conflicts.push(all);
          return all;
        }
        placeholders.push(`{${name}}`);
        return registry.variable(name);
      });
    })
    .join("");
  return { value, conflicts, placeholders };
}

/**
 * Champs dont la VALEUR littérale est un secret (`password`, `client_secret`, `refresh_token`,
 * `apiKey`…). Le nom doit FINIR par le mot : `PASSWORD_MIN_LENGTH` ou `passwordExpired` ne sont
 * pas des secrets. La valeur est remplacée par un paramètre à fournir à l'exécution.
 */
const SENSITIVE_KEY = /(password|passwd|pwd|secret|token|apikey|api[_-]key)$/i;

/** Valeur qui n'est qu'une variable ou un emplacement : rien de littéral à protéger. */
function isOnlyPlaceholder(value: string): boolean {
  return /^\s*(\{\{[^{}]+\}\}|\$?\{[^{}]+\})\s*$/.test(value);
}

/** `(Required)` / `(Optional)` en tête de description : convention des collections générées. */
const REQUIRED_MARK = /^\s*\(required\)/i;

/**
 * Libellé lisible d'une entrée tirée d'une description Postman : première phrase, liens
 * Markdown aplatis, sans la marque `(Required)`. L'exemple de valeur est ajouté pour guider la
 * saisie — jamais pour un champ sensible, jamais une variable.
 */
function inputLabel(name: string, description: string | undefined, example?: string): string {
  const text = (description ?? "")
    .replace(/^\s*\((required|optional)\)\s*/i, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]/g, "")
    .split(/\n|(?<=\.)\s/)[0]
    .trim();
  const base = text ? (text.length > 100 ? `${text.slice(0, 99)}…` : text) : name;
  const ex = (example ?? "").trim();
  if (!ex || SENSITIVE_KEY.test(name) || /\{\{|\{/.test(ex)) return base;
  return `${base} — ex. ${ex.length > 40 ? `${ex.slice(0, 39)}…` : ex}`;
}

/**
 * Exemple qui a la forme d'une CONSTANTE (`true`, `250`, `csv`, `CCG`) : il peut servir de valeur
 * par défaut à une entrée obligatoire (`X-SailPoint-Experimental: true`). Un identifiant
 * d'exemple ou une expression de filtre n'en est pas une : l'utilisateur doit la saisir.
 */
const CONSTANT_EXAMPLE = /^(true|false|\d{1,6}|[A-Za-z][A-Za-z_]{0,15})$/;

const OFFSET_KEYS = new Set(["offset"]);
const LIMIT_KEYS = new Set(["limit", "max", "pagesize", "page_size", "size"]);

/**
 * Couple offset / limit parmi les paramètres de requête (actifs ou non) : c'est la pagination
 * du moteur. Le moteur ajoute LUI-MÊME ces deux paramètres à chaque page ; ils sortent donc de
 * la liste des paramètres. Taille de page = valeur d'exemple (plafonnée à 1000), sinon 250 ;
 * départ à 0 sauf offset réellement envoyé.
 */
function detectPagination(query: { key: string; value: string; disabled: boolean }[]): { pagination: ApiPagination; keys: Set<string> } | null {
  const offset = query.find((q) => OFFSET_KEYS.has(q.key.toLowerCase()));
  const limit = query.find((q) => LIMIT_KEYS.has(q.key.toLowerCase()));
  if (!offset || !limit) return null;
  const size = Number.parseInt(limit.value, 10);
  const start = Number.parseInt(offset.value, 10);
  return {
    pagination: {
      mode: "offset_limit",
      offsetParam: offset.key,
      limitParam: limit.key,
      pageSize: Number.isFinite(size) && size > 0 ? Math.min(size, 1000) : 250,
      // Un offset DÉSACTIVÉ n'est qu'un exemple de documentation (`offset=10`) : en partir
      // sauterait les premiers éléments. Seul un offset réellement envoyé fixe le départ.
      startOffset: !offset.disabled && Number.isFinite(start) && start >= 0 ? start : 0,
    },
    keys: new Set([offset.key, limit.key]),
  };
}

/** Type de contenu que le moteur pose lui-même pour un type de corps. */
const ENGINE_CONTENT_TYPE: Partial<Record<ApiBodyType, string>> = {
  json: "application/json",
  form_urlencoded: "application/x-www-form-urlencoded",
  multipart: "multipart/form-data",
};

function sensitiveVariable(key: string): string {
  return `{{${key}}}`;
}

/** Remplace, dans un corps JSON (valide ou gabarit), la valeur littérale des champs sensibles. */
function maskSensitiveJson(raw: string, masked: string[]): string {
  return raw.replace(/"([^"\\]*)"(\s*:\s*)"((?:[^"\\]|\\.)*)"/g, (all, key: string, sep: string, value: string) => {
    if (!SENSITIVE_KEY.test(key) || !value || isOnlyPlaceholder(value)) return all;
    masked.push(key);
    return `"${key}"${sep}"${sensitiveVariable(key)}"`;
  });
}

// ---------------------------------------------------------------------------
// URL
// ---------------------------------------------------------------------------

type ParsedUrl = {
  /** Partie avant `?` (schéma + hôte + chemin), telle qu'écrite dans Postman. */
  base: string;
  query: { key: string; value: string; disabled: boolean; description?: string }[];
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
        .map((q) => ({ key: str(q.key), value: str(q.value), disabled: q.disabled === true, description: readDescription(q.description) }))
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
  sensitiveValues: number;
  optionalInputs: number;
  paginated: number;
  scripts: number;
  responses: number;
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
  const name = str(item.name).trim() || "Request";
  // `request` peut être une simple chaîne d'URL (GET implicite).
  const request: Json = isObject(item.request) ? item.request : { url: item.request };
  const method = (str(request.method) || "GET").toUpperCase();

  if (hasScript(item.event) || inheritedScript) counters.scripts++;
  if (arr(item.response).length > 0) counters.responses++;
  if (isObject(item.protocolProfileBehavior) && Object.keys(item.protocolProfileBehavior).length > 0) counters.settings++;

  if (!API_METHODS.includes(method as ApiMethod)) {
    return { kind: "request", key, name, method, status: "unsupported", reasons: [m("reasons.method", { method })], notes: [] };
  }

  const registry = new ParamRegistry();
  const reasons: I18nMessage[] = [];
  const notes: I18nMessage[] = [];
  const conflicts: string[] = [];
  const placeholders = new Set<string>();
  const masked: string[] = [];
  const conv = (text: string) => {
    const result = convertTemplate(text, registry);
    conflicts.push(...result.conflicts);
    result.placeholders.forEach((p) => placeholders.add(p));
    return result.value;
  };
  /** Valeur d'un champ nommé : un secret littéral devient un paramètre. */
  const convValue = (key: string, value: string) => {
    if (SENSITIVE_KEY.test(key) && value && !isOnlyPlaceholder(value)) {
      masked.push(key);
      return conv(sensitiveVariable(key));
    }
    return conv(value);
  };

  // --- URL → chemin relatif à la base de la Solution
  const url = parseUrl(request.url);
  // Les collections copiées depuis une documentation traînent des espaces (insécables compris).
  url.base = url.base.trim();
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
    const key = registry.keyFor(`path:${name}`, name, inputLabel(name, url.pathVarLabels.get(name)));
    return `${sep}{${key}}`;
  });

  // --- Paramètres de requête
  const paging = detectPagination(url.query);
  if (paging && paging.pagination.mode === "offset_limit") {
    const p = paging.pagination;
    notes.push(m("notes.pagination", { offset: p.offsetParam, limit: p.limitParam, size: p.pageSize }));
    counters.paginated++;
  }
  /**
   * Entrée FACULTATIVE tirée d'un élément désactivé : Postman ne l'envoie pas, mais elle
   * documente un filtre possible (`filters`, `sorters`, `X-SailPoint-Experimental`…). Elle
   * devient un paramètre facultatif ; laissée vide, le moteur n'envoie rien. Une description
   * « (Required) » en fait un paramètre obligatoire (la requête d'origine était incomplète).
   */
  const optionalInput = (name: string, value: string, description: string | undefined) => {
    const required = REQUIRED_MARK.test(description ?? "");
    const defaultValue = required && !SENSITIVE_KEY.test(name) && CONSTANT_EXAMPLE.test(value.trim()) ? value.trim() : undefined;
    if (required) notes.push(m("notes.disabledRequired", { name }));
    else counters.optionalInputs++;
    return `{${registry.keyFor(`opt:${name}`, name, inputLabel(name, description, value), required, defaultValue)}}`;
  };
  const queryParams: ApiRequestQueryParam[] = [];
  for (const q of url.query) {
    if (paging?.keys.has(q.key)) continue;
    if (!q.key) continue;
    if (q.disabled) {
      if (HAS_POSTMAN_VAR.test(q.key)) continue;
      queryParams.push({ key: q.key, valueTemplate: optionalInput(q.key, q.value, q.description) });
      continue;
    }
    if (HAS_POSTMAN_VAR.test(q.key)) {
      reasons.push(m("reasons.variableInQueryKey", { name: q.key }));
      continue;
    }
    queryParams.push({ key: q.key, valueTemplate: convValue(q.key, q.value) });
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
        bodyTemplate = conv(maskSensitiveJson(raw, masked));
      } else {
        reasons.push(m("reasons.rawBody", { language: language || "text" }));
      }
    } else if (mode === "urlencoded") {
      const pairs = arr(body.urlencoded)
        .filter(isObject)
        .filter((p) => p.disabled !== true && str(p.key) !== "")
        .map((p) => ({ key: conv(str(p.key)), value: convValue(str(p.key), str(p.value)) }));
      if (pairs.length > 0) {
        bodyType = "form_urlencoded";
        bodyTemplate = buildFormTemplate(pairs);
      }
    } else if (mode === "formdata") {
      // Corps `multipart` (même format de paires). Un champ FICHIER devient un paramètre de type
      // `file`, à fournir à l'exécution : le fichier de l'auteur (chemin local `src`) n'est pas
      // repris — il n'existe que sur son poste.
      const fields = arr(body.formdata).filter(isObject).filter((p) => p.disabled !== true && str(p.key) !== "");
      const pairs = fields.map((p) => {
        if (str(p.type) !== "file") return { key: conv(str(p.key)), value: convValue(str(p.key), str(p.value)) };
        const name = str(p.key);
        notes.push(m("notes.fileParam", { name }));
        const key = registry.keyFor(`file:${name}`, name, inputLabel(name, readDescription(p.description)), true, undefined, "file");
        return { key: conv(name), value: `{${key}}` };
      });
      if (pairs.length > 0) {
        bodyType = "multipart";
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
    if (AUTH_HEADER_EXACT.test(name) || AUTH_HEADER_PATTERN.test(name)) {
      counters.authHeaders++;
      notes.push(m("notes.authHeader", { name }));
      continue;
    }
    if (h.disabled === true) {
      // Un Content-Type désactivé ne documente aucun filtre : il est simplement ignoré.
      if (name.toLowerCase() === "content-type" || HAS_POSTMAN_VAR.test(name)) continue;
      headers.push({ name: name, valueTemplate: optionalInput(name, str(h.value), readDescription(h.description)) });
      continue;
    }
    if (name.toLowerCase() === "content-type" && ENGINE_CONTENT_TYPE[bodyType]) {
      // Écarté seulement s'il redit ce que le moteur pose : `application/json-patch+json`
      // (PATCH SailPoint) ou un jeu de caractères explicite sont conservés.
      const media = str(h.value).split(";")[0].trim().toLowerCase();
      // multipart : toujours écarté, la frontière du corps est propre à chaque envoi.
      if (media === ENGINE_CONTENT_TYPE[bodyType] && (bodyType === "multipart" || !str(h.value).includes(";"))) {
        notes.push(m("notes.contentType"));
        continue;
      }
    }
    if (HAS_POSTMAN_VAR.test(name)) {
      reasons.push(m("reasons.variableInHeaderName", { name }));
      continue;
    }
    headers.push({ name: name, valueTemplate: conv(str(h.value)) });
  }

  if (authType(request.auth)) notes.push(m("notes.requestAuth", { type: authType(request.auth)! }));

  for (const token of placeholders) notes.push(m("notes.placeholder", { token }));
  for (const name of new Set(masked)) notes.push(m("notes.sensitiveValue", { name }));
  if (masked.length > 0) counters.sensitiveValues++;

  if (conflicts.length > 0) {
    return {
      kind: "request",
      key,
      name,
      method,
      status: "unsupported",
      reasons: [m("reasons.literalPlaceholder", { token: [...new Set(conflicts)].join(", ") })],
      notes,
    };
  }

  for (const name of registry.dynamicVars) reasons.push(m("reasons.dynamicVariable", { name: `{{${name}}}` }));

  const definition: ApiRequestDefinitionDraft = {
    name,
    description: readDescription(request.description) ?? readDescription(item.description) ?? null,
    method: method as ApiMethod,
    pathTemplate,
    headers,
    queryParams,
    bodyType,
    bodyTemplate,
    params: registry.params,
    ...(paging ? { pagination: paging.pagination } : {}),
  };
  const example = readExample(item.response);
  return {
    kind: "request",
    key,
    name,
    method,
    status: reasons.length > 0 ? "partial" : "importable",
    reasons,
    notes,
    definition,
    ...(example !== undefined ? { example } : {}),
  };
}

/** Premier exemple de réponse dont le corps est du JSON — un 2xx de préférence. */
function readExample(responses: unknown): unknown {
  const parsed = arr(responses)
    .filter(isObject)
    .map((r) => {
      try {
        const body = str(r.body).trim();
        return body ? { code: Number(r.code) || 0, json: JSON.parse(body) as unknown } : null;
      } catch {
        return null;
      }
    })
    .filter((r): r is { code: number; json: unknown } => r !== null && typeof r.json === "object" && r.json !== null);
  return (parsed.find((r) => r.code >= 200 && r.code < 300) ?? parsed.find((r) => r.code === 0))?.json;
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

  const counters: Counters = { sensitiveValues: 0, optionalInputs: 0, paginated: 0, scripts: 0, responses: 0, authHeaders: 0, settings: 0 };
  // Un script de collection ou de dossier qui obtient un jeton OAuth : à reproduire par la
  // méthode d'authentification de la Solution, pas dans le catalogue.
  let oauthScript = isOauthScript(json.event);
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
        if (isOauthScript(raw.event)) oauthScript = true;
        nodes.push({
          kind: "folder",
          key,
          name: str(raw.name).trim() || "Folder",
          ...(description ? { description } : {}),
          children: walk(raw.item, key, inheritedScript || hasScript(raw.event), depth + 1),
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
  if (counters.sensitiveValues > 0) notices.push(m("notices.sensitiveValues", { count: counters.sensitiveValues }));
  if (counters.scripts > 0) notices.push(m("notices.scripts", { count: counters.scripts }));
  if (oauthScript) notices.push(m("notices.oauthScript"));
  if (counters.paginated > 0) notices.push(m("notices.pagination", { count: counters.paginated }));
  if (counters.optionalInputs > 0) notices.push(m("notices.optionalInputs", { count: counters.optionalInputs }));
  if (counters.responses > 0) notices.push(m("notices.responses", { count: counters.responses }));
  if (folderDescriptions > 0) notices.push(m("notices.folderDescriptions", { count: folderDescriptions }));
  if (counters.settings > 0) notices.push(m("notices.settings", { count: counters.settings }));

  return {
    ok: true,
    collectionNom: str(info.name).trim() || "Postman",
    tree,
    detectedPrefixes,
    basePrefix,
    basePrefixValue: resolvePrefixValue(basePrefix, json.variable),
    notices,
  };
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
        visit(node.children);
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
      if (node.kind === "folder") visit(node.children);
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
export function uniqueRequestName(name: string, folderNom: string | null, taken: Set<string>): string {
  if (!taken.has(name)) return name;
  const qualified = folderNom ? `${name} (${folderNom})` : null;
  if (qualified && !taken.has(qualified)) return qualified;
  const base = qualified ?? name;
  let n = 2;
  while (taken.has(`${base} (${n})`)) n++;
  return `${base} (${n})`;
}

export type PostmanImportPlan = {
  folders: { tempId: string; parentTempId: string | null; name: string }[];
  requests: { key: string; folderTempId: string | null; originalNom: string; definition: ApiRequestDefinitionDraft }[];
};

/**
 * Plan d'import des requêtes sélectionnées : seuls les dossiers qui contiennent au moins une
 * requête retenue sont créés. `wrapperNom` regroupe tout sous un dossier (décision D5).
 */
export function buildImportPlan(tree: PostmanImportNode[], selected: Set<string>, wrapperNom: string | null): PostmanImportPlan {
  const plan: PostmanImportPlan = { folders: [], requests: [] };
  const wrapperId = wrapperNom ? "wrapper" : null;
  if (wrapperNom) plan.folders.push({ tempId: "wrapper", parentTempId: null, name: wrapperNom });

  const visit = (nodes: PostmanImportNode[], parentTempId: string | null) => {
    for (const node of nodes) {
      if (node.kind === "folder") {
        if (!selectableRequestKeys(node.children).some((k) => selected.has(k))) continue;
        const tempId = `f:${node.key}`;
        plan.folders.push({ tempId, parentTempId, name: node.name });
        visit(node.children, tempId);
      } else if (node.definition && node.status !== "unsupported" && selected.has(node.key)) {
        plan.requests.push({ key: node.key, folderTempId: parentTempId, originalNom: node.name, definition: node.definition });
      }
    }
  };
  visit(tree, wrapperId);
  return plan;
}
