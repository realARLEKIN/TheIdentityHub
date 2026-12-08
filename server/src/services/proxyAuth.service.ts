import { AuthDefinition } from "../schemas/authDefinition.schema";
import { HttpError } from "../lib/httpError";
import { getByPath } from "../lib/objectPath";
import { fetchWithTimeout } from "./httpClient";
import { getCachedToken, setCachedToken } from "./tokenCache";
import { resolveFormUrlEncodedTemplate, resolveJsonTemplate, resolveTemplate } from "./template";

/** Issue d'une requête de jeton, sans mise en forme : chaque appelant la traduit à sa façon. */
export type TokenAttempt =
  | { kind: "network"; error: unknown }
  | { kind: "http"; status: number }
  | { kind: "invalidJson"; status: number }
  | { kind: "missingToken"; status: number }
  | { kind: "ok"; status: number; token: string };

/**
 * Échange credentials → jeton, partagé par le proxy (appels du catalogue) et le health check.
 * Le jeton est rangé en cache sous `cacheKey` quand une durée de vie est connue ; sans clé
 * (test avant création), il n'est pas gardé.
 */
export async function fetchToken(
  cacheKey: string | undefined,
  authDefinition: Extract<AuthDefinition, { mode: "token_request" }>,
  credentials: Record<string, string>,
  resolvedApiUrl: string,
  timeoutMs: number
): Promise<TokenAttempt> {
  const context = { ...credentials, format_url_api: resolvedApiUrl };
  const { token_request: tokenRequest, token_extraction: extraction } = authDefinition;

  // Même concaténation que `joinUrl` (executor), recopiée : l'importer créerait un cycle de modules.
  const path = resolveTemplate(tokenRequest.path, context);
  const url = `${resolvedApiUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;

  const headers: Record<string, string> = {};
  if (tokenRequest.body_type === "json") headers["content-type"] = "application/json";
  if (tokenRequest.body_type === "form_urlencoded") headers["content-type"] = "application/x-www-form-urlencoded";
  for (const h of tokenRequest.headers) {
    headers[h.nom] = resolveTemplate(h.value_template, context);
  }

  let body: string | undefined;
  if (tokenRequest.body_type === "json") {
    body = resolveJsonTemplate(tokenRequest.body_template ?? "", context);
  } else if (tokenRequest.body_type === "form_urlencoded") {
    body = resolveFormUrlEncodedTemplate(tokenRequest.body_template ?? "", context);
  }

  let response: Response;
  let json: unknown;
  try {
    response = await fetchWithTimeout(url, { method: tokenRequest.method, headers, body }, timeoutMs);
    if (!response.ok) return { kind: "http", status: response.status };
    // Dans le try : le délai couvre aussi la lecture du corps.
    const text = await response.text();
    try {
      json = JSON.parse(text);
    } catch {
      return { kind: "invalidJson", status: response.status };
    }
  } catch (error) {
    return { kind: "network", error };
  }

  const token = getByPath(json, extraction.token_path);
  if (typeof token !== "string" || !token) return { kind: "missingToken", status: response.status };

  const rawTtl = extraction.expires_in_path ? getByPath(json, extraction.expires_in_path) : undefined;
  const ttlSeconds =
    typeof rawTtl === "number" && rawTtl > 0
      ? rawTtl
      : typeof rawTtl === "string" && Number(rawTtl) > 0
        ? Number(rawTtl)
        : (extraction.default_ttl_seconds ?? 0);
  if (cacheKey && ttlSeconds > 0) setCachedToken(cacheKey, token, ttlSeconds);

  return { kind: "ok", status: response.status, token };
}

async function requestToken(
  environnementId: string,
  authDefinition: Extract<AuthDefinition, { mode: "token_request" }>,
  credentials: Record<string, string>,
  resolvedApiUrl: string,
  timeoutMs: number
): Promise<string> {
  const r = await fetchToken(environnementId, authDefinition, credentials, resolvedApiUrl, timeoutMs);
  switch (r.kind) {
    case "ok":
      return r.token;
    case "network":
      throw new HttpError(502, `Échec de connexion au serveur d'authentification : ${(r.error as Error).message}`);
    case "http":
      throw new HttpError(502, `Échec de la requête d'authentification (HTTP ${r.status})`);
    case "invalidJson":
      throw new HttpError(502, "Réponse d'authentification invalide (JSON attendu)");
    case "missingToken":
      throw new HttpError(502, `Champ "${authDefinition.token_extraction.token_path}" introuvable dans la réponse d'authentification`);
  }
}

/** Construit les headers d'authentification à injecter dans l'appel proxifié, selon le mode de la Solution. */
export async function buildAuthHeaders(
  environnementId: string,
  authDefinition: AuthDefinition,
  credentials: Record<string, string>,
  resolvedApiUrl: string,
  timeoutMs: number
): Promise<Record<string, string>> {
  if (authDefinition.mode === "basic") {
    const value = resolveTemplate(authDefinition.injection.value_template, credentials);
    return { [authDefinition.injection.header]: value };
  }

  if (authDefinition.mode === "custom") {
    const headers: Record<string, string> = {};
    for (const h of authDefinition.injection.headers) {
      headers[h.nom] = resolveTemplate(h.value_template, credentials);
    }
    return headers;
  }

  // token_request : requête d'échange générique (méthode/chemin/body libres) + extraction du token en cache
  let accessToken = getCachedToken(environnementId);
  if (!accessToken) {
    accessToken = await requestToken(environnementId, authDefinition, credentials, resolvedApiUrl, timeoutMs);
  }

  const value = resolveTemplate(authDefinition.injection.value_template, { ...credentials, access_token: accessToken });
  return { [authDefinition.injection.header]: value };
}
