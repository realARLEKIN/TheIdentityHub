import crypto from "node:crypto";
import { prisma } from "../../lib/prisma";
import { badRequest, notFound } from "../../lib/httpError";
import { getAllByPath, getByPath, hasListMarker } from "../../lib/objectPath";
import { env as appEnv } from "../../config/env";
import { authDefinitionSchema, type AuthDefinition } from "../../schemas/authDefinition.schema";
import { decryptCredentials } from "../credential.service";
import { fetchWithTimeout, isAbortError, nextLinkUrl } from "../httpClient";
import { buildAuthHeaders } from "../proxyAuth.service";
import { clearCachedToken } from "../tokenCache";
import { parseFormBody } from "./formUrlEncoded";
import {
  resolveStrictTemplate,
  envUrlContext,
  resolveTemplate,
  TemplateResolutionError,
  type EnvContext,
  type ResolutionContext,
  RawJson,
} from "../template";
import {
  FILE_INPUT_MAX_BYTES,
  FILE_INPUTS_MAX_TOTAL_BYTES,
  fileInputSchema,
  type ApiRequestDefinition,
  type Extraction,
  type Pagination,
} from "../../schemas/apiCatalog.schema";
import { msg, type I18nMessage } from "../../lib/i18nMessage";
import { getMaxIterationItems } from "../appSettings.service";

/**
 * Noyau d'exécution partagé par le proxy, le health check et le runner du catalogue :
 * résolution de l'URL cible, injection des en-têtes d'authentification, appel HTTP.
 *
 * Garantie de sanitisation : les `steps` renvoyés ne contiennent que méthode + URL +
 * code HTTP + durée. Aucun en-tête d'authentification, aucun token, aucune valeur de
 * credential n'y transite — et pour le catalogue c'est vrai par construction, puisque
 * le contexte de résolution des templates n'expose que `inputs` et `env`.
 */

/** Garde-fou anti-boucle sur le suivi de `next_link` — indépendant du plafond d'items (configurable). */
const MAX_PAGES = 100;

export function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

/**
 * Contexte "sûr" pour l'AFFICHAGE des URLs : les valeurs de credentials sont masquées.
 * Si un template d'auth référence un credential, il n'apparaîtra jamais en clair dans
 * la console. Le contexte réel (avec secrets) ne sert qu'à l'appel réseau.
 */
export function maskedCredentialContext(
  credentials: Record<string, string>,
  resolvedApiUrl: string
): Record<string, string> {
  const masked: Record<string, string> = { format_url_api: resolvedApiUrl, access_token: "«token»" };
  for (const key of Object.keys(credentials)) masked[key] = "«masqué»";
  return masked;
}

// ---------------------------------------------------------------------------
// Contexte d'exécution d'un environnement (commun proxy / runner)
// ---------------------------------------------------------------------------

export type EnvironnementExecutionContext = {
  environmentId: string;
  solutionId: string;
  authDefinition: AuthDefinition;
  credentials: Record<string, string>;
  resolvedApiUrl: string;
  envContext: EnvContext;
  environnementNom: string;
  classification: string;
};

/**
 * Charge et valide tout ce qu'il faut pour appeler l'API d'un environnement.
 * Reproduit à l'identique les contrôles et messages d'erreur historiquement portés
 * par la route proxy (ordre des vérifications compris).
 */
export async function loadEnvironnementExecutionContext(
  environmentId: string
): Promise<EnvironnementExecutionContext> {
  const environment = await prisma.environment.findUnique({
    where: { id: environmentId },
    include: { solution: { include: { authMethod: true } }, credential: true, client: true },
  });

  if (!environment || !environment.solution) throw notFound("Environnement");
  if (!environment.active) throw badRequest("Environnement désactivé");
  if (!environment.credential) throw badRequest("Aucun credential configuré pour cet environnement");

  const authDefinition = authDefinitionSchema.parse(JSON.parse(environment.solution.authMethod.definition));
  const credentials = decryptCredentials(environment.credential.values);
  const resolvedApiUrl = resolveTemplate(environment.solution.formatUrlApi, envUrlContext(environment));

  return {
    environmentId: environment.id,
    solutionId: environment.solutionId,
    authDefinition,
    credentials,
    resolvedApiUrl,
    envContext: {
      tenant: environment.tenantName,
      classification: environment.classification,
      clientName: environment.client?.name ?? "",
      solutionName: environment.solution.name,
      clientNom: environment.client?.name ?? "",
      solutionNom: environment.solution.name,
    },
    environnementNom: `${environment.client?.name ?? ""} — ${environment.solution.name} (${environment.classification})`,
    classification: environment.classification,
  };
}

// ---------------------------------------------------------------------------
// Préparation / exécution d'une requête du catalogue
// ---------------------------------------------------------------------------

// `label`/`detail`/`message` sont des clés i18n + paramètres, résolues côté client
// (cf. lib/i18nMessage.ts) : le serveur ignore la langue de l'utilisateur.
export type ExecutionStep = {
  label: I18nMessage;
  ok: boolean;
  method: string;
  url: string;
  httpStatus?: number;
  durationMs: number;
  detail?: I18nMessage;
};

export type ExecutionResult = {
  status: "ok" | "http_error" | "unreachable" | "error";
  httpStatus?: number;
  durationMs: number;
  rawBody: unknown;
  extracted: unknown;
  itemCount?: number;
  /** Plafond de pagination atteint : la sortie est tronquée. */
  truncated: boolean;
  /** Pages rejouées après un 429 (limitation de débit du tenant). */
  throttled?: number;
  message: I18nMessage;
  steps: ExecutionStep[];
};

/** Attente progressive après un 429, plafonnée : au-delà, le 429 devient le résultat. */
export const BACKOFF_429_MS = [1000, 3000, 8000];

export type PreparedRequest = {
  method: string;
  /** URL cible résolue de la première page (sans en-tête d'authentification). */
  url: string;
  headers: Record<string, string>;
  body?: string | Buffer;
  /** Description du corps sans le contenu des fichiers (multipart avec fichiers). */
  bodySummary?: string;
  requiresConfirmation: boolean;
  /** Statut HTTP attendu (optionnel) : si absent, tout 2xx vaut succès. */
  expectedStatus?: number | null;
  pagination: Pagination;
  extraction: Extraction;
  context: EnvironnementExecutionContext;
};

/**
 * Ne retient que les paramètres DÉCLARÉS : une entrée non déclarée n'entre jamais
 * dans le contexte de résolution. Applique les valeurs par défaut, contrôle les
 * paramètres obligatoires et convertit selon le type déclaré.
 */
/** Fichier décodé, prêt à devenir une partie `multipart` (jamais substitué dans un texte). */
export type FileValue = { kind: "file"; name: string; type: string; data: Buffer };

export function isFileValue(value: unknown): value is FileValue {
  return typeof value === "object" && value !== null && (value as { kind?: unknown }).kind === "file";
}

function decodeFileInput(key: string, raw: unknown, budget: { total: number }): FileValue {
  const parsed = fileInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw badRequest(`Le paramètre ${key} attend un fichier`, msg("apiCatalog.errors.fileInputInvalid", { param: key }));
  }
  const data = Buffer.from(parsed.data.base64, "base64");
  if (data.length > FILE_INPUT_MAX_BYTES) {
    throw badRequest(`Fichier trop volumineux : ${parsed.data.name}`, msg("apiCatalog.errors.fileTooLarge", { name: parsed.data.name, max: FILE_INPUT_MAX_BYTES / 1024 / 1024 }));
  }
  budget.total += data.length;
  if (budget.total > FILE_INPUTS_MAX_TOTAL_BYTES) {
    throw badRequest("Fichiers trop volumineux", msg("apiCatalog.errors.filesTooLarge", { max: FILE_INPUTS_MAX_TOTAL_BYTES / 1024 / 1024 }));
  }
  return { kind: "file", name: parsed.data.name, type: parsed.data.type || "application/octet-stream", data };
}

function prepareInputs(
  params: ApiRequestDefinition["params"],
  inputs: Record<string, unknown>
): Record<string, unknown> {
  const prepared: Record<string, unknown> = {};
  const budget = { total: 0 };

  for (const param of params) {
    const raw = inputs[param.key] ?? (param.type !== "file" && param.defaultValue !== undefined && param.defaultValue !== "" ? param.defaultValue : undefined);

    if (raw === undefined || raw === null || raw === "") {
      if (param.required) throw badRequest(`Paramètre obligatoire manquant : ${param.key}`);
      prepared[param.key] = "";
      continue;
    }

    if (param.type === "file") {
      prepared[param.key] = decodeFileInput(param.key, raw, budget);
      continue;
    }

    if (param.type === "json") {
      // Objet ou liste fournis par le serveur, ou texte JSON saisi dans le catalogue : toujours validé.
      let text: string;
      try {
        text = typeof raw === "string" ? JSON.stringify(JSON.parse(raw)) : JSON.stringify(raw);
      } catch {
        throw badRequest(`Le paramètre ${param.key} doit être du JSON valide`);
      }
      prepared[param.key] = new RawJson(text);
      continue;
    }

    if (param.type === "number") {
      const numeric = Number(raw);
      if (Number.isNaN(numeric)) throw badRequest(`Le paramètre ${param.key} doit être un nombre`);
      prepared[param.key] = numeric;
    } else if (param.type === "boolean") {
      prepared[param.key] = raw === true || raw === "true";
    } else {
      prepared[param.key] = String(raw);
    }
  }

  return prepared;
}

function appendQuery(url: string, entries: [string, string][]): string {
  if (entries.length === 0) return url;
  const separator = url.includes("?") ? "&" : "?";
  const search = entries.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join("&");
  return `${url}${separator}${search}`;
}

/**
 * En-tête par défaut (`Accept`, `Content-Type`) posé SEULEMENT si la requête n'en définit pas
 * déjà un, quelle que soit la casse. Sans cela, `Content-Type` (requête) et `content-type`
 * (défaut) partaient tous deux, et `fetch` les fusionnait en une valeur invalide — un PATCH
 * `application/json-patch+json` ou un `Accept: text/csv` ne pouvait pas être exprimé.
 */
function setDefaultHeader(headers: Record<string, string>, name: string, value: string) {
  if (Object.keys(headers).some((key) => key.toLowerCase() === name)) return;
  headers[name] = value;
}

type MultipartField = { name: string; value: string } | { name: string; file: FileValue };

/**
 * Corps `multipart/form-data` : champs texte et fichiers (RFC 7578). Frontière aléatoire,
 * absente des valeurs ; noms de champ et de fichier échappés. Le corps reste une chaîne tant
 * qu'il n'y a que du texte, un Buffer dès qu'un fichier s'y trouve ; dans les deux cas il est
 * rejouable à l'identique pour chaque page d'une pagination. `summary` décrit le corps SANS
 * le contenu des fichiers (aperçu de simulation).
 */
function buildMultipart(fields: MultipartField[]): { body: string | Buffer; contentType: string; summary?: string } {
  const quote = (text: string) => text.replace(/"/g, "%22").replace(/\r|\n/g, " ");
  let boundary = `----IdentityHub${crypto.randomUUID().replace(/-/g, "")}`;
  const contains = (f: MultipartField) =>
    f.name.includes(boundary) || ("value" in f ? f.value.includes(boundary) : f.file.data.includes(boundary));
  while (fields.some(contains)) boundary += "x";

  const contentType = `multipart/form-data; boundary=${boundary}`;
  const head = (f: MultipartField) =>
    "value" in f
      ? `--${boundary}\r\nContent-Disposition: form-data; name="${quote(f.name)}"\r\n\r\n`
      : `--${boundary}\r\nContent-Disposition: form-data; name="${quote(f.name)}"; filename="${quote(f.file.name)}"\r\nContent-Type: ${f.file.type}\r\n\r\n`;
  const end = `--${boundary}--\r\n`;

  if (!fields.some((f) => "file" in f)) {
    return { body: fields.map((f) => `${head(f)}${(f as { value: string }).value}\r\n`).join("") + end, contentType };
  }
  const chunks: Buffer[] = [];
  for (const f of fields) {
    chunks.push(Buffer.from(head(f), "utf8"), "value" in f ? Buffer.from(f.value, "utf8") : f.file.data, Buffer.from("\r\n"));
  }
  chunks.push(Buffer.from(end));
  const summary = fields
    .map((f) => ("value" in f ? `${f.name}=${f.value}` : `${f.name}=<${f.file.name}, ${f.file.type}, ${f.file.data.length} o>`))
    .join("\n");
  return { body: Buffer.concat(chunks), contentType, summary };
}

/** Paramètres déclarés facultatifs et sans valeur par défaut. */
function optionalParamKeys(params: ApiRequestDefinition["params"]): Set<string> {
  return new Set(params.filter((p) => !p.required && (p.defaultValue === undefined || p.defaultValue === "")).map((p) => p.key));
}

/**
 * Un paramètre de requête ou un en-tête dont la valeur est EXACTEMENT un paramètre facultatif
 * (`{filters}`) n'est pas envoyé quand ce paramètre est laissé vide : c'est un filtre optionnel,
 * pas une valeur vide à transmettre (`?filters=` serait refusé, ou lu comme un filtre vide).
 */
function omittedWhenEmpty(template: string, optional: Set<string>, resolution: ResolutionContext): boolean {
  const only = /^\{(?:inputs\.)?([a-zA-Z0-9_]+)\}$/.exec(template.trim());
  if (!only || !optional.has(only[1])) return false;
  const value = resolution.inputs[only[1]];
  return value === undefined || value === null || value === "";
}

/**
 * Résout les templates d'une requête pour un environnement donné, sans effectuer
 * le moindre appel réseau (l'authentification est volontairement différée à
 * l'exécution) : permet de renvoyer l'URL cible résolue dans une réponse 428.
 */
export async function prepareApiRequest(input: {
  environmentId: string;
  request: ApiRequestDefinition;
  inputs: Record<string, unknown>;
  context?: EnvironnementExecutionContext;
}): Promise<PreparedRequest> {
  const context = input.context ?? (await loadEnvironnementExecutionContext(input.environmentId));
  const { request } = input;

  const resolution: ResolutionContext = {
    inputs: prepareInputs(request.params, input.inputs),
    env: context.envContext,
  };

  try {
    const path = resolveStrictTemplate(request.pathTemplate, resolution, "url");
    const baseUrl = joinUrl(context.resolvedApiUrl, path);

    const optional = optionalParamKeys(request.params);
    const query: [string, string][] = request.queryParams
      .filter((param) => !omittedWhenEmpty(param.valueTemplate, optional, resolution))
      .map((param) => [param.key, resolveStrictTemplate(param.valueTemplate, resolution, "raw")]);

    const headers: Record<string, string> = {};
    for (const header of request.headers) {
      if (omittedWhenEmpty(header.valueTemplate, optional, resolution)) continue;
      headers[header.name] = resolveStrictTemplate(header.valueTemplate, resolution, "raw");
    }
    setDefaultHeader(headers, "accept", "application/json");

    let body: string | Buffer | undefined;
    let bodySummary: string | undefined;
    if (request.bodyType === "json") {
      setDefaultHeader(headers, "content-type", "application/json");
      body = resolveStrictTemplate(request.bodyTemplate ?? "", resolution, "json");
    } else if (request.bodyType === "form_urlencoded") {
      setDefaultHeader(headers, "content-type", "application/x-www-form-urlencoded");
      body = resolveStrictTemplate(request.bodyTemplate ?? "", resolution, "form");
    } else if (request.bodyType === "multipart") {
      // Un champ dont la valeur est exactement un paramètre `file` devient une partie fichier ;
      // un champ dont la valeur est un paramètre facultatif laissé vide n'est pas envoyé.
      const fields: MultipartField[] = [];
      for (const { key, value } of parseFormBody(request.bodyTemplate ?? "")) {
        if (omittedWhenEmpty(value, optional, resolution)) continue;
        const name = resolveStrictTemplate(key, resolution, "raw");
        const only = /^\{(?:inputs\.)?([a-zA-Z0-9_]+)\}$/.exec(value.trim());
        const file = only ? resolution.inputs[only[1]] : undefined;
        fields.push(isFileValue(file) ? { name, file } : { name, value: resolveStrictTemplate(value, resolution, "raw") });
      }
      const multipart = buildMultipart(fields);
      // Le Content-Type porte la frontière du corps : il est TOUJOURS celui du moteur, même si la
      // requête en déclarait un (un `multipart/form-data` sans frontière serait illisible).
      for (const key of Object.keys(headers)) if (key.toLowerCase() === "content-type") delete headers[key];
      headers["content-type"] = multipart.contentType;
      body = multipart.body;
      bodySummary = multipart.summary;
    }

    return {
      method: request.method,
      url: appendQuery(baseUrl, query),
      headers,
      body,
      bodySummary,
      requiresConfirmation: request.requiresConfirmation,
      expectedStatus: request.expectedStatus ?? null,
      pagination: request.pagination,
      extraction: request.extraction,
      context,
    };
  } catch (err) {
    if (err instanceof TemplateResolutionError) throw badRequest(err.message);
    throw err;
  }
}

type PageOutcome =
  | { kind: "ok"; json: unknown; step: ExecutionStep; httpStatus: number }
  | { kind: "http_error"; step: ExecutionStep; httpStatus: number; json: unknown }
  | { kind: "network_error"; step: ExecutionStep };

async function fetchPage(
  url: string,
  method: string,
  headers: Record<string, string>,
  body: string | Buffer | undefined,
  timeoutMs: number,
  /** Si défini, seul ce statut vaut succès ; sinon tout 2xx. */
  expectedStatus?: number | null
): Promise<PageOutcome> {
  const start = Date.now();
  let response: Response;
  let text: string;
  try {
    response = await fetchWithTimeout(url, { method, headers, body }, timeoutMs);
    // Dans le try : le délai couvre aussi la lecture du corps.
    text = await response.text();
  } catch (err) {
    const durationMs = Date.now() - start;
    const detail = isAbortError(err)
      ? msg("console.detail.timeout")
      : msg("console.detail.networkError", { message: (err as Error).message });
    return {
      kind: "network_error",
      step: { label: msg("console.step.httpCall", { method, url }), ok: false, method, url, durationMs, detail },
    };
  }
  const durationMs = Date.now() - start;

  let json: unknown;
  try {
    json = text.length > 0 ? JSON.parse(text) : null;
  } catch {
    json = text;
  }

  const ok = expectedStatus == null ? response.ok : response.status === expectedStatus;

  const step: ExecutionStep = {
    label: msg("console.step.httpCall", { method, url }),
    ok,
    method,
    url,
    httpStatus: response.status,
    durationMs,
    detail:
      expectedStatus == null
        ? msg("console.detail.http", { status: response.status })
        : msg("console.detail.httpExpected", { status: response.status, expected: expectedStatus }),
  };

  // Le corps d'une réponse en erreur est gardé : les plateformes y expliquent l'échec (Saviynt `msg`, ISC `messages`).
  if (!ok) return { kind: "http_error", step, httpStatus: response.status, json };
  return { kind: "ok", json, step, httpStatus: response.status };
}

/** Localise le tableau/objet utile dans une réponse (`rootPath` vide = racine). */
function atRoot(json: unknown, rootPath: string): unknown {
  return rootPath.trim() ? getByPath(json, rootPath) : json;
}

function mapItem(item: unknown, mapping: Record<string, string>): unknown {
  const entries = Object.entries(mapping);
  if (entries.length === 0) return item;

  const mapped: Record<string, unknown> = {};
  for (const [field, chemin] of entries) {
    // "." désigne l'élément source lui-même (utile pour un champ de contrat "raw").
    // `liste[].champ` traverse une liste et donne TOUTES ses valeurs ; un chemin sans marqueur
    // garde exactement la lecture d'avant (une seule valeur).
    mapped[field] =
      chemin.trim() === "." ? item : hasListMarker(chemin) ? getAllByPath(item, chemin) : getByPath(item, chemin);
  }
  return mapped;
}

function extractFrom(json: unknown, extraction: Extraction): { extracted: unknown; itemCount?: number } {
  const root = atRoot(json, extraction.rootPath);
  if (Array.isArray(root)) {
    return { extracted: root.map((item) => mapItem(item, extraction.mapping)), itemCount: root.length };
  }
  return { extracted: mapItem(root, extraction.mapping) };
}

function pageItems(json: unknown, extraction: Extraction): unknown[] {
  const root = atRoot(json, extraction.rootPath);
  return Array.isArray(root) ? root : root === undefined || root === null ? [] : [root];
}

/**
 * Exécute une requête préparée : injecte l'authentification (moteur existant),
 * déroule la pagination et applique l'extraction.
 * Ne lève jamais sur un échec attendu — le résultat porte le statut et les steps.
 */
export async function executePreparedRequest(prepared: PreparedRequest): Promise<ExecutionResult> {
  const started = Date.now();
  const steps: ExecutionStep[] = [];
  const timeoutMs = appEnv.PROXY_TIMEOUT_MS;
  // Configurable (Exécution) : 0 = pas de limite, résolue à chaque exécution (jamais figée en base).
  const maxItems = await getMaxIterationItems();
  const capped = maxItems > 0;

  let authHeaders: Record<string, string>;
  try {
    authHeaders = await buildAuthHeaders(
      prepared.context.environmentId,
      prepared.context.authDefinition,
      prepared.context.credentials,
      prepared.context.resolvedApiUrl,
      timeoutMs
    );
  } catch (err) {
    return {
      status: "error",
      durationMs: Date.now() - started,
      rawBody: null,
      extracted: null,
      truncated: false,
      message: msg("apiCatalog.message.authFailed", { message: (err as Error).message }),
      steps: [
        {
          label: msg("console.step.authentication"),
          ok: false,
          method: prepared.method,
          url: prepared.context.resolvedApiUrl,
          durationMs: Date.now() - started,
          detail: msg("console.detail.raw", { message: (err as Error).message }),
        },
      ],
    };
  }

  const headers = { ...prepared.headers, ...authHeaders };

  /*
   * Jeton révoqué avant son expiration (rotation, révocation côté tenant) : le cache le servirait
   * jusqu'au bout et chaque appel échouerait en 401. Une seule fois par exécution, on l'écarte,
   * on en redemande un et on rejoue la page — un 401 signifie que rien n'a été traité.
   */
  let jetonRenouvele = false;
  const fetchAvecJeton = async (url: string, body: string | Buffer | undefined): Promise<PageOutcome> => {
    const outcome = await fetchPage(url, prepared.method, headers, body, timeoutMs, prepared.expectedStatus);
    if (outcome.kind !== "http_error" || outcome.httpStatus !== 401 || jetonRenouvele || prepared.context.authDefinition.mode !== "token_request") {
      return outcome;
    }
    jetonRenouvele = true;
    clearCachedToken(prepared.context.environmentId);
    try {
      Object.assign(
        headers,
        await buildAuthHeaders(prepared.context.environmentId, prepared.context.authDefinition, prepared.context.credentials, prepared.context.resolvedApiUrl, timeoutMs)
      );
    } catch {
      // Nouveau jeton refusé : le 401 d'origine reste le résultat, il dit le vrai problème.
      return outcome;
    }
    steps.push(outcome.step);
    return fetchPage(url, prepared.method, headers, body, timeoutMs, prepared.expectedStatus);
  };

  // Limitation de débit : un 429 signifie que rien n'a été traité, on ralentit et on rejoue la page
  // (POST compris) au lieu de faire échouer la ligne de séquence, le widget ou la comparaison.
  let throttled = 0;
  const fetchAuthed = async (url: string, body: string | Buffer | undefined): Promise<PageOutcome> => {
    let outcome = await fetchAvecJeton(url, body);
    for (const attente of BACKOFF_429_MS) {
      if (outcome.kind !== "http_error" || outcome.httpStatus !== 429) break;
      steps.push(outcome.step);
      throttled += 1;
      await new Promise((r) => setTimeout(r, attente));
      outcome = await fetchAvecJeton(url, body);
    }
    return outcome;
  };
  const pages: unknown[] = [];
  const items: unknown[] = [];
  let truncated = false;
  let lastHttpStatus: number | undefined;

  const finishError = (result: Pick<ExecutionResult, "status" | "message" | "httpStatus">, errorBody?: unknown): ExecutionResult => ({
    ...result,
    durationMs: Date.now() - started,
    rawBody: errorBody !== undefined ? errorBody : pages.length === 1 ? pages[0] : pages,
    extracted: null,
    truncated,
    throttled,
    steps,
  });

  if (prepared.pagination.mode === "none") {
    const outcome = await fetchAuthed(prepared.url, prepared.body);
    steps.push(outcome.step);
    if (outcome.kind === "network_error") {
      return finishError({ status: "unreachable", message: msg("apiCatalog.message.unreachable") });
    }
    if (outcome.kind === "http_error") {
      return finishError({
        status: "http_error",
        httpStatus: outcome.httpStatus,
        message: msg("apiCatalog.message.httpError", { status: outcome.httpStatus }),
      }, outcome.json);
    }
    pages.push(outcome.json);
    const { extracted, itemCount } = extractFrom(outcome.json, prepared.extraction);
    return {
      status: "ok",
      httpStatus: outcome.httpStatus,
      durationMs: Date.now() - started,
      rawBody: outcome.json,
      extracted,
      itemCount,
      truncated: false,
      throttled,
      message: msg("console.detail.http", { status: outcome.httpStatus }),
      steps,
    };
  }

  if (prepared.pagination.mode === "offset_limit") {
    const { offsetParam, limitParam, pageSize, startOffset, location } = prepared.pagination;
    let offset = startOffset;
    // Pagination dans le corps : le corps JSON de la requête reçoit offset et limite à chaque page.
    const inBody = location === "body";
    let baseBody: Record<string, unknown> = {};
    if (inBody) {
      try {
        const parsed = typeof prepared.body === "string" && prepared.body.trim() ? JSON.parse(prepared.body) : {};
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
        baseBody = parsed as Record<string, unknown>;
      } catch {
        return finishError({ status: "http_error", message: msg("apiCatalog.message.bodyPagingNeedsJson") });
      }
    }

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const paging: [string, string][] = [
        [offsetParam, String(offset)],
        [limitParam, String(pageSize)],
      ];
      const url = inBody ? prepared.url : appendQuery(prepared.url, paging);
      const body = inBody ? JSON.stringify({ ...baseBody, ...Object.fromEntries(paging) }) : prepared.body;
      const outcome = await fetchAuthed(url, body);
      steps.push(outcome.step);
      if (outcome.kind === "network_error") {
        return finishError({ status: "unreachable", message: msg("apiCatalog.message.unreachable") });
      }
      if (outcome.kind === "http_error") {
        return finishError({
          status: "http_error",
          httpStatus: outcome.httpStatus,
          message: msg("apiCatalog.message.httpError", { status: outcome.httpStatus }),
        }, outcome.json);
      }

      lastHttpStatus = outcome.httpStatus;
      pages.push(outcome.json);
      const batch = pageItems(outcome.json, prepared.extraction);
      items.push(...batch);

      if (capped && items.length >= maxItems) {
        truncated = true;
        items.length = maxItems;
        break;
      }
      if (batch.length === 0 || batch.length < pageSize) break;
      offset += pageSize;
    }
  } else {
    let url: string | undefined = prepared.url;

    for (let page = 0; page < MAX_PAGES && url; page += 1) {
      const outcome = await fetchAuthed(url, prepared.body);
      steps.push(outcome.step);
      if (outcome.kind === "network_error") {
        return finishError({ status: "unreachable", message: msg("apiCatalog.message.unreachable") });
      }
      if (outcome.kind === "http_error") {
        return finishError({
          status: "http_error",
          httpStatus: outcome.httpStatus,
          message: msg("apiCatalog.message.httpError", { status: outcome.httpStatus }),
        }, outcome.json);
      }

      lastHttpStatus = outcome.httpStatus;
      pages.push(outcome.json);
      items.push(...pageItems(outcome.json, prepared.extraction));

      if (capped && items.length >= maxItems) {
        truncated = true;
        items.length = maxItems;
        break;
      }

      const next = getByPath(outcome.json, prepared.pagination.nextPath);
      const token = typeof next === "string" && next.trim() ? next : undefined;
      const { nextParam } = prepared.pagination;
      if (token && nextParam) {
        url = appendQuery(prepared.url, [[nextParam, token]]);
      } else if (token) {
        const link = nextLinkUrl(url, token, prepared.url);
        if ("otherOrigin" in link) {
          return finishError({ status: "error", message: msg("apiCatalog.message.nextLinkOtherOrigin", { origin: link.otherOrigin }) });
        }
        url = link.url;
      } else {
        url = undefined;
      }
    }
  }

  return {
    status: "ok",
    httpStatus: lastHttpStatus,
    durationMs: Date.now() - started,
    rawBody: pages.length === 1 ? pages[0] : pages,
    extracted: items.map((item) => mapItem(item, prepared.extraction.mapping)),
    itemCount: items.length,
    truncated,
    throttled,
    message: truncated
      ? msg("apiCatalog.message.itemsTruncated", { count: items.length, cap: maxItems })
      : msg("apiCatalog.message.items", { count: items.length }),
    steps,
  };
}

/** Point d'entrée du runner : prépare puis exécute. */
export async function executeApiRequest(input: {
  environmentId: string;
  request: ApiRequestDefinition;
  inputs: Record<string, unknown>;
}): Promise<ExecutionResult> {
  const prepared = await prepareApiRequest(input);
  return executePreparedRequest(prepared);
}
