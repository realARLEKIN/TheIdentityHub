import { AuthDefinition } from "../schemas/authDefinition.schema";
import { getByPath } from "../lib/objectPath";
import { fetchWithTimeout, ProxyTimeoutError } from "./httpClient";
import { setCachedToken } from "./tokenCache";
import { resolveFormUrlEncodedTemplate, resolveJsonTemplate, resolveTemplate } from "./template";
import { joinUrl, maskedCredentialContext } from "./apiCatalog/executor.service";
import { msg, type I18nMessage } from "../lib/i18nMessage";

export type HealthStatus =
  | "ok" // authentification (et sonde si configurée) réussies
  | "auth_failed" // le serveur a répondu mais a rejeté les credentials
  | "unreachable" // erreur réseau / timeout : cible injoignable
  | "unverified" // credentials présents mais aucun endpoint à appeler pour confirmer
  | "error"; // erreur de configuration ou inattendue

// `label`/`detail`/`message` sont des clés i18n + paramètres, résolues côté client :
// le serveur ignore la langue de l'utilisateur (cf. lib/i18nMessage.ts).
export type HealthStep = {
  label: I18nMessage;
  ok: boolean;
  detail?: I18nMessage;
  durationMs?: number;
};

export type HealthResult = {
  status: HealthStatus;
  httpStatus?: number;
  durationMs: number;
  message: I18nMessage;
  steps: HealthStep[];
};

/**
 * Descripteur de sonde résolu : chemin relatif + méthode + statut attendu optionnel.
 * Historiquement porté par `AuthDefinition.health_check` ; désormais aussi dérivable d'une
 * requête `health.probe` de la Solution (cf. ordre de résolution du Lot 5.4).
 */
export type ProbeDescriptor = {
  path: string;
  method: string;
  expected_status?: number;
};

type HealthCheckInput = {
  authDefinition: AuthDefinition;
  credentials: Record<string, string>;
  resolvedApiUrl: string;
  /** Clé du cache de jetons ; absente, le jeton obtenu n'est pas gardé. */
  environnementId?: string;
  timeoutMs: number;
  /**
   * Sonde à utiliser en priorité (requête `health.probe` de la Solution). Si absente, on
   * retombe sur `authDefinition.health_check` ; si les deux sont absents, statut `unverified`.
   */
  probeOverride?: ProbeDescriptor;
};

// La sanitisation des URLs affichées (`maskedCredentialContext`) et la concaténation
// d'URL (`joinUrl`) sont partagées avec le noyau d'exécution du catalogue d'appels API :
// une seule implémentation, donc une seule garantie « aucun secret dans la réponse ».
const safeDisplayContext = maskedCredentialContext;

/** Étape token_request : échange de credentials contre un token. */
async function attemptTokenRequest(
  input: HealthCheckInput,
  def: Extract<AuthDefinition, { mode: "token_request" }>
): Promise<{ step: HealthStep; token?: string; networkError?: boolean }> {
  const realContext = { ...input.credentials, format_url_api: input.resolvedApiUrl };
  const displayContext = safeDisplayContext(input.credentials, input.resolvedApiUrl);
  const { token_request: tr, token_extraction: extraction } = def;

  const realUrl = joinUrl(input.resolvedApiUrl, resolveTemplate(tr.path, realContext));
  const displayUrl = joinUrl(input.resolvedApiUrl, resolveTemplate(tr.path, displayContext));
  const label = msg("console.step.tokenRequest", { method: tr.method, url: displayUrl });

  const headers: Record<string, string> = {};
  if (tr.body_type === "json") headers["content-type"] = "application/json";
  if (tr.body_type === "form_urlencoded") headers["content-type"] = "application/x-www-form-urlencoded";
  for (const h of tr.headers) headers[h.nom] = resolveTemplate(h.value_template, realContext);

  let body: string | undefined;
  if (tr.body_type === "json") body = resolveJsonTemplate(tr.body_template ?? "", realContext);
  else if (tr.body_type === "form_urlencoded") body = resolveFormUrlEncodedTemplate(tr.body_template ?? "", realContext);

  const start = Date.now();
  let response: Response;
  try {
    response = await fetchWithTimeout(realUrl, { method: tr.method, headers, body }, input.timeoutMs);
  } catch (err) {
    const durationMs = Date.now() - start;
    const detail = err instanceof ProxyTimeoutError
      ? msg("console.detail.timeout")
      : msg("console.detail.networkError", { message: (err as Error).message });
    return { step: { label, ok: false, detail, durationMs }, networkError: true };
  }
  const durationMs = Date.now() - start;

  if (!response.ok) {
    return { step: { label, ok: false, detail: msg("console.detail.http", { status: response.status }), durationMs } };
  }

  const json = await response.json().catch(() => null);
  if (json === null) {
    return {
      step: { label, ok: false, detail: msg("console.detail.invalidJson", { status: response.status }), durationMs },
    };
  }

  const token = getByPath(json, extraction.token_path);
  if (typeof token !== "string" || !token) {
    return {
      step: {
        label,
        ok: false,
        detail: msg("console.detail.tokenFieldMissing", { status: response.status, path: extraction.token_path }),
        durationMs,
      },
    };
  }

  // Bonus : alimente le cache de token pour qu'un appel proxifié suivant le réutilise.
  const rawTtl = extraction.expires_in_path ? getByPath(json, extraction.expires_in_path) : undefined;
  const ttl =
    typeof rawTtl === "number" && rawTtl > 0
      ? rawTtl
      : typeof rawTtl === "string" && Number(rawTtl) > 0
        ? Number(rawTtl)
        : (extraction.default_ttl_seconds ?? 0);
  if (ttl > 0 && input.environnementId) setCachedToken(input.environnementId, token, ttl);

  return {
    step: { label, ok: true, detail: msg("console.detail.tokenObtained", { status: response.status }), durationMs },
    token,
  };
}

/** Construit les headers d'auth pour la sonde (sans appel réseau côté basic/custom). */
function buildProbeAuthHeaders(
  def: AuthDefinition,
  credentials: Record<string, string>,
  accessToken?: string
): Record<string, string> {
  if (def.mode === "basic") {
    return { [def.injection.header]: resolveTemplate(def.injection.value_template, credentials) };
  }
  if (def.mode === "custom") {
    const headers: Record<string, string> = {};
    for (const h of def.injection.headers) headers[h.nom] = resolveTemplate(h.value_template, credentials);
    return headers;
  }
  return {
    [def.injection.header]: resolveTemplate(def.injection.value_template, {
      ...credentials,
      access_token: accessToken ?? "",
    }),
  };
}

/** Étape sonde : appel d'un endpoint de test réel avec les headers d'auth injectés. */
async function attemptProbe(
  input: HealthCheckInput,
  health: ProbeDescriptor,
  authHeaders: Record<string, string>
): Promise<{ step: HealthStep; httpStatus?: number; networkError?: boolean; authRejected?: boolean }> {
  const displayContext = safeDisplayContext(input.credentials, input.resolvedApiUrl);
  const realContext = { ...input.credentials, format_url_api: input.resolvedApiUrl };
  const realUrl = joinUrl(input.resolvedApiUrl, resolveTemplate(health.path, realContext));
  const displayUrl = joinUrl(input.resolvedApiUrl, resolveTemplate(health.path, displayContext));
  const label = msg("console.step.probe", { method: health.method, url: displayUrl });

  const start = Date.now();
  let response: Response;
  try {
    response = await fetchWithTimeout(
      realUrl,
      { method: health.method, headers: { accept: "application/json", ...authHeaders } },
      input.timeoutMs
    );
  } catch (err) {
    const durationMs = Date.now() - start;
    const detail = err instanceof ProxyTimeoutError
      ? msg("console.detail.timeout")
      : msg("console.detail.networkError", { message: (err as Error).message });
    return { step: { label, ok: false, detail, durationMs }, networkError: true };
  }
  const durationMs = Date.now() - start;

  const expected = health.expected_status;
  const ok = expected ? response.status === expected : response.status >= 200 && response.status < 300;
  const authRejected = response.status === 401 || response.status === 403;
  const detail = expected
    ? msg("console.detail.httpExpected", { status: response.status, expected })
    : msg("console.detail.http", { status: response.status });

  return { step: { label, ok, detail, durationMs }, httpStatus: response.status, authRejected };
}

/**
 * Exécute le health check d'un environnement : étape d'authentification (échange de token
 * pour token_request, construction des headers pour basic/custom) puis sonde optionnelle.
 * Ne lève jamais sur un échec attendu : le résultat porte le statut et les steps sanitisés.
 */
export async function runHealthCheck(input: HealthCheckInput): Promise<HealthResult> {
  const started = Date.now();
  const steps: HealthStep[] = [];
  const { authDefinition: def } = input;

  let accessToken: string | undefined;

  if (def.mode === "token_request") {
    const { step, token, networkError } = await attemptTokenRequest(input, def);
    steps.push(step);
    if (!step.ok) {
      return {
        status: networkError ? "unreachable" : "auth_failed",
        durationMs: Date.now() - started,
        message: networkError
          ? msg("healthCheck.message.authServerUnreachable")
          : msg("healthCheck.message.authFailed"),
        steps,
      };
    }
    accessToken = token;
  } else {
    steps.push({
      label: msg("console.step.buildHeaders", { mode: def.mode }),
      ok: true,
      detail: msg("console.detail.headersReady"),
    });
  }

  // Ordre de résolution (Lot 5.4) : requête `health.probe` de la Solution (probeOverride)
  // si elle existe → sinon `health_check` de l'AuthMethod → sinon `unverified`.
  const probe = input.probeOverride ?? def.health_check;

  if (probe) {
    const authHeaders = buildProbeAuthHeaders(def, input.credentials, accessToken);
    const { step, httpStatus, networkError, authRejected } = await attemptProbe(input, probe, authHeaders);
    steps.push(step);
    if (step.ok) {
      return {
        status: "ok",
        httpStatus,
        durationMs: Date.now() - started,
        message: msg("healthCheck.message.ok"),
        steps,
      };
    }
    if (networkError) {
      return {
        status: "unreachable",
        durationMs: Date.now() - started,
        message: msg("healthCheck.message.apiUnreachable"),
        steps,
      };
    }
    if (authRejected) {
      return {
        status: "auth_failed",
        httpStatus,
        durationMs: Date.now() - started,
        message: msg("healthCheck.message.apiRejectedAuth"),
        steps,
      };
    }
    return {
      status: "error",
      httpStatus,
      durationMs: Date.now() - started,
      message: msg("healthCheck.message.unexpectedProbe"),
      steps,
    };
  }

  // Pas de sonde configurée.
  if (def.mode === "token_request") {
    return { status: "ok", durationMs: Date.now() - started, message: msg("healthCheck.message.tokenOk"), steps };
  }
  return {
    status: "unverified",
    durationMs: Date.now() - started,
    message: msg("healthCheck.message.noProbe"),
    steps,
  };
}
