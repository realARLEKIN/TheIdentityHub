import { ClaudeCliError, type ClaudeErrorCode, type ClaudeTurn } from "./providerTypes";

/**
 * Fournisseur OpenAI de l'assistant (issue #1) : API OpenAI, ou point d'accès compatible (Azure
 * OpenAI, passerelle d'entreprise…), avec une clé d'API. Même contrat que le pont vers le CLI
 * Claude : un prompt système, la conversation, une réponse relayée au fil de l'eau.
 *
 * Le modèle ne sert QUE de modèle de langage : aucun outil, sauf la recherche web d'OpenAI quand
 * l'accès web est activé (API Responses seulement), limitée aux domaines autorisés.
 * `store: false` : la conversation n'est pas conservée chez OpenAI au-delà de l'appel (l'app la
 * garde et la rejoue à chaque tour). La clé n'est jamais journalisée ni renvoyée au navigateur.
 */

export const OPENAI_DEFAULT_URL = "https://api.openai.com/v1";
const DELAI_MAX_MS = 5 * 60_000;

export class OpenAIError extends ClaudeCliError {
  constructor(code: ClaudeErrorCode, message: string) {
    super(code, message);
    this.name = "OpenAIError";
  }
}

export type OpenAIConfig = { url: string; cle: string; modele: string; api: "responses" | "chat" };

export function baseUrl(url: string): string {
  return (url.trim() || OPENAI_DEFAULT_URL).replace(/\/+$/, "");
}

/** En-têtes d'authentification : `Authorization: Bearer`, plus `api-key` pour Azure OpenAI. */
export function authHeaders(url: string, cle: string): Record<string, string> {
  const h: Record<string, string> = { Authorization: `Bearer ${cle}` };
  try {
    if (/\.azure\.com$/i.test(new URL(baseUrl(url)).hostname)) h["api-key"] = cle;
  } catch {
    /* URL invalide : refusée plus loin par fetch */
  }
  return h;
}

/** Code d'erreur commun à partir du statut HTTP et du corps renvoyé par l'API. */
export function classerErreurHttp(status: number, body: unknown): { code: ClaudeErrorCode; message: string } {
  const err = body && typeof body === "object" ? ((body as Record<string, unknown>).error as Record<string, unknown> | undefined) : undefined;
  const message = (typeof err?.message === "string" && err.message) || (typeof body === "string" && body.trim()) || `HTTP ${status}`;
  const type = `${err?.code ?? ""} ${err?.type ?? ""}`;
  if (status === 401 || status === 403) return { code: "not_logged_in", message };
  if (status === 429 || /insufficient_quota|rate_limit/.test(type)) return { code: "rate_limited", message };
  return { code: "failed", message };
}

/** Lit un flux SSE (`event:` / `data:`) et appelle `onEvent` pour chaque événement complet. */
export async function lireSse(body: ReadableStream<Uint8Array>, onEvent: (event: string | null, data: string) => void): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let event: string | null = null;
  let data: string[] = [];
  const flush = () => {
    if (data.length) onEvent(event, data.join("\n"));
    event = null;
    data = [];
  };
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).replace(/\r$/, "");
      buffer = buffer.slice(nl + 1);
      if (line === "") flush();
      else if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
    if (done) {
      if (buffer.trim().startsWith("data:")) data.push(buffer.trim().slice(5).trim());
      flush();
      return;
    }
  }
}

export type OpenAIStreamOptions = OpenAIConfig & {
  systemPrompt: string;
  tours: ClaudeTurn[];
  onDelta: (texte: string) => void;
  web?: { domains: string[] } | null;
  onTool?: (tool: { name: string; detail: string }) => void;
  signal?: AbortSignal;
  /** Injection pour les tests. */
  fetchImpl?: typeof fetch;
};

/** Corps de la requête (exporté pour les tests). */
export function requestBody(o: Pick<OpenAIStreamOptions, "api" | "modele" | "systemPrompt" | "tours" | "web">): Record<string, unknown> {
  if (o.api === "chat") {
    return {
      model: o.modele,
      stream: true,
      messages: [{ role: "system", content: o.systemPrompt }, ...o.tours.map((t) => ({ role: t.role, content: t.contenu }))],
    };
  }
  return {
    model: o.modele,
    stream: true,
    store: false,
    instructions: o.systemPrompt,
    input: o.tours.map((t) => ({ role: t.role, content: t.contenu })),
    ...(o.web ? { tools: [{ type: "web_search", ...(o.web.domains.length ? { filters: { allowed_domains: o.web.domains } } : {}) }] } : {}),
  };
}

/**
 * Envoie la conversation et relaie la réponse au fil de l'eau (`onDelta`).
 * Résout avec le texte complet de la réponse.
 */
export async function streamOpenAI(o: OpenAIStreamOptions): Promise<string> {
  if (!o.cle) throw new OpenAIError("not_logged_in", "Aucune clé d'API OpenAI n'est enregistrée");
  if (!o.modele) throw new OpenAIError("failed", "Aucun modèle OpenAI n'est choisi");
  const fetchImpl = o.fetchImpl ?? fetch;
  const timeout = AbortSignal.timeout(DELAI_MAX_MS);
  const signal = o.signal ? AbortSignal.any([o.signal, timeout]) : timeout;
  const url = `${baseUrl(o.url)}/${o.api === "chat" ? "chat/completions" : "responses"}`;

  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...authHeaders(o.url, o.cle) },
      body: JSON.stringify(requestBody(o)),
      signal,
    });
  } catch (err) {
    throw abortOr(err, o.signal, timeout);
  }
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      /* texte brut */
    }
    const { code, message } = classerErreurHttp(res.status, body);
    throw new OpenAIError(code, message);
  }

  let texte = "";
  let failure: { code: ClaudeErrorCode; message: string } | null = null;
  const searched = new Set<string>();
  try {
    await lireSse(res.body, (event, data) => {
      if (data === "[DONE]") return;
      let j: Record<string, unknown>;
      try {
        j = JSON.parse(data);
      } catch {
        return;
      }
      if (o.api === "chat") {
        const choice = (j.choices as Record<string, unknown>[] | undefined)?.[0];
        const delta = (choice?.delta as Record<string, unknown> | undefined)?.content;
        if (typeof delta === "string" && delta) {
          texte += delta;
          o.onDelta(delta);
        }
        if (j.error) failure = classerErreurHttp(500, j);
        return;
      }
      const type = (j.type as string | undefined) ?? event ?? "";
      if (type === "response.output_text.delta" && typeof j.delta === "string") {
        texte += j.delta;
        o.onDelta(j.delta);
      } else if (type === "response.output_item.done" || type === "response.output_item.added") {
        const item = j.item as Record<string, unknown> | undefined;
        if (item?.type === "web_search_call") {
          const action = item.action as Record<string, unknown> | undefined;
          const detail = typeof action?.query === "string" ? action.query : typeof action?.url === "string" ? action.url : "";
          const key = `${item.id ?? ""}:${detail}`;
          if (detail && !searched.has(key)) {
            searched.add(key);
            o.onTool?.({ name: action?.type === "open_page" ? "WebFetch" : "WebSearch", detail });
          }
        }
      } else if (type === "response.failed" || type === "error") {
        const r = (j.response as Record<string, unknown> | undefined) ?? j;
        failure = classerErreurHttp(500, { error: r.error ?? j.error ?? { message: j.message } });
      }
    });
  } catch (err) {
    throw abortOr(err, o.signal, timeout);
  }
  if (failure) throw new OpenAIError((failure as { code: ClaudeErrorCode }).code, (failure as { message: string }).message);
  return texte;
}

function abortOr(err: unknown, user: AbortSignal | undefined, timeout: AbortSignal): OpenAIError {
  if (user?.aborted) return new OpenAIError("aborted", "Réponse interrompue");
  if (timeout.aborted) return new OpenAIError("timeout", "Délai de réponse dépassé");
  return new OpenAIError("failed", err instanceof Error ? `${err.message}${err.cause instanceof Error ? ` (${err.cause.message})` : ""}` : String(err));
}

export type OpenAIStatus = { joignable: boolean; connecte: boolean; modeles: string[]; erreur: string | null; code: ClaudeErrorCode | null };

/** La clé est-elle acceptée, et quels modèles sont disponibles ? (`GET /models`) */
export async function statutOpenAI(url: string, cle: string, fetchImpl: typeof fetch = fetch): Promise<OpenAIStatus> {
  if (!cle) return { joignable: false, connecte: false, modeles: [], erreur: null, code: "not_logged_in" };
  try {
    const res = await fetchImpl(`${baseUrl(url)}/models`, { headers: authHeaders(url, cle), signal: AbortSignal.timeout(15_000) });
    const text = await res.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      /* texte brut */
    }
    if (!res.ok) {
      const { code, message } = classerErreurHttp(res.status, body);
      return { joignable: true, connecte: false, modeles: [], erreur: message, code };
    }
    const data = (body as { data?: { id?: unknown }[] })?.data ?? [];
    const modeles = data.map((m) => m.id).filter((x): x is string => typeof x === "string").sort();
    return { joignable: true, connecte: true, modeles, erreur: null, code: null };
  } catch (err) {
    return { joignable: false, connecte: false, modeles: [], erreur: err instanceof Error ? err.message : String(err), code: "failed" };
  }
}
