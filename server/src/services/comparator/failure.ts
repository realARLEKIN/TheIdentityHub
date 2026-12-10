/**
 * Raison lisible d'un appel en échec, pour le comparateur.
 *
 * Avant : « l'appel X a échoué (HTTP 400) », sans plus — or les plateformes disent pourquoi dans
 * le corps de la réponse (Saviynt `msg`, ISC `messages[].text`, OAuth `error_description`…).
 * On en tire une phrase courte, jamais le corps entier (qui peut être volumineux).
 */
type Result = { status: string; httpStatus?: number; rawBody: unknown; message?: { key?: string; params?: Record<string, unknown> } };

const MAX = 240;
const clip = (s: string) => (s.length > MAX ? `${s.slice(0, MAX - 1)}…` : s);

/** Message d'erreur porté par un corps de réponse, quelle que soit la plateforme. */
export function bodyMessage(body: unknown): string | null {
  if (body === null || body === undefined) return null;
  if (typeof body === "string") return body.trim() ? clip(body.trim().replace(/\s+/g, " ")) : null;
  if (typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  for (const k of ["msg", "message", "error_description", "errorMessage", "detail", "error", "displayMessage"]) {
    const v = b[k];
    if (typeof v === "string" && v.trim()) return clip(v.trim());
  }
  // ISC : { messages: [{ text }] }, { detailCode, messages }
  if (Array.isArray(b.messages)) {
    const texts = (b.messages as unknown[]).map((m) => (m && typeof m === "object" ? (m as Record<string, unknown>).text : m)).filter((x) => typeof x === "string") as string[];
    if (texts.length) return clip(texts.join(" · "));
  }
  if (Array.isArray(b.errors)) {
    const texts = (b.errors as unknown[]).map((e) => (typeof e === "string" ? e : e && typeof e === "object" ? (e as Record<string, unknown>).message : null)).filter((x) => typeof x === "string") as string[];
    if (texts.length) return clip(texts.join(" · "));
  }
  return null;
}

/**
 * Raison donnée par la plateforme dans le corps de l'erreur (ISC `messages[].text`, Saviynt `msg`…),
 * avec l'identifiant de suivi ISC que demande le support SailPoint : « HTTP 500 » seul ne dit rien.
 */
export function platformReason(body: unknown): string | null {
  const reason = bodyMessage(body);
  if (!reason) return null;
  const tracking = body && typeof body === "object" ? (body as Record<string, unknown>).trackingId : undefined;
  return typeof tracking === "string" && tracking ? `${reason} (trackingId ${tracking})` : reason;
}

/**
 * Erreur métier renvoyée en HTTP 2xx (Saviynt : `errorCode` / `errorcode` différent de "0").
 * Null quand la réponse ne porte pas ce champ ou qu'il vaut 0.
 */
export function apiLevelError(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const code = b.errorCode ?? b.errorcode;
  if (code === undefined || code === null || code === "" || String(code) === "0") return null;
  return bodyMessage(b) ?? `errorCode ${String(code)}`;
}

/** « HTTP 405 », « no response », … et le détail tiré de la réponse. */
export function describeFailure(r: Result): { status: string; detail: string } {
  if (r.status === "http_error") return { status: `HTTP ${r.httpStatus ?? "?"}`, detail: bodyMessage(r.rawBody) ?? "" };
  if (r.status === "unreachable") return { status: "no response", detail: "" };
  if (r.status === "ok") return { status: `HTTP ${r.httpStatus ?? 200}`, detail: apiLevelError(r.rawBody) ?? "" };
  const m = r.message?.params?.message;
  return { status: "error", detail: typeof m === "string" ? clip(m) : r.message?.key ?? "" };
}

/** Lu plus que listé : `totalCount` ou `page.total` (Saviynt) supérieur au nombre d'éléments reçus. */
export function truncatedTotal(body: unknown, received: number): number | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const page = b.page && typeof b.page === "object" && !Array.isArray(b.page) ? (b.page as Record<string, unknown>) : {};
  const total = Number(b.totalCount ?? b.totalcount ?? page.total);
  return Number.isFinite(total) && total > received ? total : null;
}
