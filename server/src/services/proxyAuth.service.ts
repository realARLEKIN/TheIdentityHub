import { AuthDefinition } from "../schemas/authDefinition.schema";
import { HttpError } from "../lib/httpError";
import { getByPath } from "../lib/objectPath";
import { fetchWithTimeout } from "./httpClient";
import { getCachedToken, setCachedToken } from "./tokenCache";
import { resolveFormUrlEncodedTemplate, resolveJsonTemplate, resolveTemplate } from "./template";

async function requestToken(
  environnementId: string,
  authDefinition: Extract<AuthDefinition, { mode: "token_request" }>,
  credentials: Record<string, string>,
  resolvedApiUrl: string,
  timeoutMs: number
): Promise<string> {
  const context = { ...credentials, format_url_api: resolvedApiUrl };
  const { token_request: tokenRequest, token_extraction: extraction } = authDefinition;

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
  try {
    response = await fetchWithTimeout(url, { method: tokenRequest.method, headers, body }, timeoutMs);
  } catch (err) {
    throw new HttpError(502, `Échec de connexion au serveur d'authentification : ${(err as Error).message}`);
  }

  if (!response.ok) {
    throw new HttpError(502, `Échec de la requête d'authentification (HTTP ${response.status})`);
  }

  const json = await response.json().catch(() => {
    throw new HttpError(502, "Réponse d'authentification invalide (JSON attendu)");
  });

  const token = getByPath(json, extraction.token_path);
  if (typeof token !== "string" || !token) {
    throw new HttpError(502, `Champ "${extraction.token_path}" introuvable dans la réponse d'authentification`);
  }

  const rawTtl = extraction.expires_in_path ? getByPath(json, extraction.expires_in_path) : undefined;
  const ttlSeconds =
    typeof rawTtl === "number" && rawTtl > 0
      ? rawTtl
      : typeof rawTtl === "string" && Number(rawTtl) > 0
        ? Number(rawTtl)
        : (extraction.default_ttl_seconds ?? 0);

  if (ttlSeconds > 0) {
    setCachedToken(environnementId, token, ttlSeconds);
  }

  return token;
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
