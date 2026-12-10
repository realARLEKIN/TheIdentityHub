import { ApiError } from "./api";

/** Assistant (chatbot) — types et appels d'API. Le modèle tourne via le CLI Claude du poste. */

export type AssistantSettings = {
  id: string;
  active: boolean;
  model: string;
  cliPath: string;
  includeConfiguration: boolean;
  activityLogEnabled: boolean;
  actionsEnabled: boolean;
  autoApply: boolean;
  deletionsEnabled: boolean;
  instructions: string;
  webAccess: boolean;
  webDomains: string;
  /** Fournisseur du modèle (issue #1). */
  provider: "claude" | "openai" | "codex";
  /** ChatGPT via le CLI Codex (connexion par compte ChatGPT). */
  codexModel: string;
  codexPath: string;
  openaiModel: string;
  openaiUrl: string;
  openaiApi: "responses" | "chat";
  /** La clé OpenAI n'est jamais renvoyée : seulement si elle est enregistrée. */
  openaiKeySet: boolean;
  updatedAt: string;
};

export type AssistantStatus = {
  provider?: "claude" | "openai" | "codex";
  /** OpenAI : clé enregistrée, modèles disponibles pour cette clé, modèle choisi disponible. */
  keySet?: boolean;
  modeles?: string[];
  modelAvailable?: boolean;
  installe: boolean;
  version: string | null;
  connected: boolean;
  method: string | null;
  error: string | null;
};

export type AssistantConversation = { id: string; title: string; createdAt: string; updatedAt: string; messageCount?: number };
export type AssistantMessage = { id: string; conversationId: string; role: "user" | "assistant"; content: string; actionsState?: string | null; createdAt: string };
export type AssistantConversationDetail = AssistantConversation & { messages: AssistantMessage[] };

export type AssistantKnowledge = {
  id: string;
  title: string;
  content: string;
  tags: string[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
};
export type AssistantKnowledgePayload = { title: string; content: string; tags: string[]; active?: boolean };

export type ActivityLogEntry = { id: string; method: string; route: string; label: string | null; status: number; createdAt: string };

export type AssistantErrorCode = "cli_not_found" | "not_logged_in" | "rate_limited" | "timeout" | "aborted" | "failed";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/assistant${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? "Erreur inattendue", { i18n: body.i18n });
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export const getAssistantSettings = () => request<AssistantSettings>("/settings");
export const updateAssistantSettings = (data: Partial<Omit<AssistantSettings, "id" | "updatedAt" | "openaiCleDefinie">> & { openaiKey?: string | null }) =>
  request<AssistantSettings>("/settings", { method: "PUT", body: JSON.stringify(data) });
export const getAssistantStatus = () => request<AssistantStatus>("/status");

export const listConversations = () => request<AssistantConversation[]>("/conversations");
export const getConversation = (id: string) => request<AssistantConversationDetail>(`/conversations/${id}`);
export const renameConversation = (id: string, title: string) =>
  request<AssistantConversation>(`/conversations/${id}`, { method: "PATCH", body: JSON.stringify({ title }) });
export const deleteConversation = (id: string) => request<void>(`/conversations/${id}`, { method: "DELETE" });

export const listKnowledge = () => request<AssistantKnowledge[]>("/knowledge");
export const createKnowledge = (data: AssistantKnowledgePayload) =>
  request<AssistantKnowledge>("/knowledge", { method: "POST", body: JSON.stringify(data) });
export const updateKnowledge = (id: string, data: Partial<AssistantKnowledgePayload>) =>
  request<AssistantKnowledge>(`/knowledge/${id}`, { method: "PUT", body: JSON.stringify(data) });
export const deleteKnowledge = (id: string) => request<void>(`/knowledge/${id}`, { method: "DELETE" });

export const listActivity = (limit = 200) => request<ActivityLogEntry[]>(`/activity?limit=${limit}`);
export const clearActivity = () => request<void>("/activity", { method: "DELETE" });

export type StreamEvent =
  | { type: "conversation"; conversation: AssistantConversation }
  | { type: "delta"; text: string }
  | { type: "tool"; name: string; detail: string }
  | { type: "reset" }
  | { type: "done"; message: AssistantMessage }
  | { type: "error"; code: AssistantErrorCode; error: string };

/**
 * Envoie un message et lit la réponse au fil de l'eau (NDJSON). `conversationId` null démarre
 * une nouvelle conversation. Interrompre via `signal` arrête aussi le CLI côté serveur.
 */
export async function sendAssistantMessage(
  conversationId: string | null,
  content: string,
  page: { path: string; title?: string },
  onEvent: (evt: StreamEvent) => void,
  signal?: AbortSignal,
  language?: "fr" | "en"
): Promise<void> {
  const res = await fetch(`/api/assistant/conversations/${conversationId ?? "new"}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content, page, language }),
    signal,
  });
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? "Erreur inattendue");
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let tampon = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    tampon += decoder.decode(value, { stream: true });
    let i: number;
    while ((i = tampon.indexOf("\n")) >= 0) {
      const ligne = tampon.slice(0, i).trim();
      tampon = tampon.slice(i + 1);
      if (ligne) onEvent(JSON.parse(ligne) as StreamEvent);
    }
  }
  if (tampon.trim()) onEvent(JSON.parse(tampon) as StreamEvent);
}

// ─── Actions proposées (« proposer → appliquer ») ────────────────────────────────────────

export type ActionOp = "create" | "update" | "discover" | "delete" | "duplicate";
export type ProposedAction = { op: ActionOp; type: string; ref?: string; id?: string; data: Record<string, unknown> };
export type ActionLot = { title?: string; actions: ProposedAction[] };

export type ActionPreview = {
  index: number;
  op: ActionOp;
  type: string;
  typeLabel: string;
  name: string | null;
  errors: string[];
  changes?: { field: string; before: unknown; after: unknown }[];
  credentials?: { key: string; label: string; secret: boolean }[];
  /** Découverte de champs : ce qui sera exécuté, et où. */
  discovery?: { implementer: string; call: string | null; environment: string; confirmation: boolean };
  /** Modification : ce qui s'appuie sur l'objet ; `critique` = une fonctionnalité clé en dépend. */
  impacts?: { kind: "visualizer" | "comparator" | "schedules" | "comparatorType" | "sequence" | "widget" | "bulkScenario"; names: string[] }[];
  critical?: boolean;
  warnings?: string[];
  /** Suppression : ce qui part avec l'objet, ce qui est détaché, ce qui pointera vers un objet disparu. */
  dependencies?: Dependency[];
};

export type Dependency = { type: string; effect: "deleted" | "detached" | "broken"; total: number; names: string[] };

export type DiscoveredField = { key: string; type: "string" | "number" | "boolean" | "object" | "array"; presentInAll: boolean };

export type DiscoveryResult = {
  implementerId: string;
  implementerType: "request" | "sequence";
  implementerName: string;
  environment: string;
  rootPathUsed: string;
  sampledItems: number;
  newFields: DiscoveredField[];
  missingFields: string[];
  addedFields?: string[];
};

export type ActionResult = {
  index: number;
  status: "ok" | "error" | "ignore";
  id?: string;
  name?: string | null;
  link?: string | null;
  error?: string;
  discovery?: DiscoveryResult;
  dependencies?: Dependency[];
};

export type ActionBloc = {
  index: number;
  lot?: ActionLot;
  error?: string;
  apercu?: ActionPreview[];
  etat: {
    appliedAt: string;
    results: ActionResult[];
    /** Appliqué par le mode automatique. */
    auto?: boolean;
    /** Mode automatique : bloc laissé à la validation de l'utilisateur, et pourquoi. */
    autoIgnore?: "errors" | "credentials" | "confirmation" | "delete" | "critical";
  } | null;
};

export const getMessageActions = (messageId: string) => request<{ blocs: ActionBloc[] }>(`/messages/${messageId}/actions`);
export const applyMessageActions = (messageId: string, bloc: number, credentials: Record<string, Record<string, string>>) =>
  request<{ results: ActionResult[] }>(`/messages/${messageId}/actions/${bloc}/apply`, {
    method: "POST",
    body: JSON.stringify({ credentials }),
  });

/** Ajoute au contrat les champs découverts cochés dans la carte (et au mapping de la requête). */
export const addDiscoveredFields = (messageId: string, bloc: number, action: number, fields: string[]) =>
  request<{ addedFields: string[] }>(`/messages/${messageId}/actions/${bloc}/discoveries/${action}/add`, {
    method: "POST",
    body: JSON.stringify({ fields }),
  });

export const BLOC_ACTIONS = "ih-actions";

export type Segment = { kind: "text"; text: string } | { kind: "actions"; index: number } | { kind: "pending" };

/**
 * Découpe une réponse en texte et blocs d'actions. Pendant le flux, un bloc ouvert mais pas
 * encore refermé devient `pending` : on n'affiche pas un JSON à moitié écrit.
 */
export function splitActions(content: string): Segment[] {
  const segments: Segment[] = [];
  const ouverture = "```" + BLOC_ACTIONS;
  let reste = content;
  let index = 0;
  for (;;) {
    const debut = reste.indexOf(ouverture);
    if (debut < 0) break;
    if (debut > 0) segments.push({ kind: "text", text: reste.slice(0, debut) });
    const finLigne = reste.indexOf("\n", debut);
    const fin = finLigne < 0 ? -1 : reste.indexOf("```", finLigne);
    if (fin < 0) {
      segments.push({ kind: "pending" });
      return segments;
    }
    segments.push({ kind: "actions", index: index++ });
    reste = reste.slice(fin + 3);
  }
  if (reste.trim()) segments.push({ kind: "text", text: reste });
  return segments;
}
