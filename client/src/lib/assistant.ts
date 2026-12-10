import { ApiError } from "./api";

/** Assistant (chatbot) — types et appels d'API. Le modèle tourne via le CLI Claude du poste. */

export type AssistantSettings = {
  id: string;
  actif: boolean;
  modele: string;
  cheminCli: string;
  inclureConfiguration: boolean;
  journalActif: boolean;
  actionsActives: boolean;
  actionsAuto: boolean;
  suppressionsActives: boolean;
  consignes: string;
  accesWeb: boolean;
  domainesWeb: string;
  /** Fournisseur du modèle (issue #1). */
  fournisseur: "claude" | "openai" | "codex";
  /** ChatGPT via le CLI Codex (connexion par compte ChatGPT). */
  codexModele: string;
  cheminCodex: string;
  openaiModele: string;
  openaiUrl: string;
  openaiApi: "responses" | "chat";
  /** La clé OpenAI n'est jamais renvoyée : seulement si elle est enregistrée. */
  openaiCleDefinie: boolean;
  updatedAt: string;
};

export type AssistantStatus = {
  provider?: "claude" | "openai" | "codex";
  /** OpenAI : clé enregistrée, modèles disponibles pour cette clé, modèle choisi disponible. */
  cleDefinie?: boolean;
  modeles?: string[];
  modeleDisponible?: boolean;
  installe: boolean;
  version: string | null;
  connecte: boolean;
  methode: string | null;
  erreur: string | null;
};

export type AssistantConversation = { id: string; titre: string; createdAt: string; updatedAt: string; nbMessages?: number };
export type AssistantMessage = { id: string; conversationId: string; role: "user" | "assistant"; contenu: string; actionsEtat?: string | null; createdAt: string };
export type AssistantConversationDetail = AssistantConversation & { messages: AssistantMessage[] };

export type AssistantKnowledge = {
  id: string;
  titre: string;
  contenu: string;
  tags: string[];
  actif: boolean;
  createdAt: string;
  updatedAt: string;
};
export type AssistantKnowledgePayload = { titre: string; contenu: string; tags: string[]; actif?: boolean };

export type ActivityLogEntry = { id: string; methode: string; route: string; libelle: string | null; statut: number; createdAt: string };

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
export const updateAssistantSettings = (data: Partial<Omit<AssistantSettings, "id" | "updatedAt" | "openaiCleDefinie">> & { openaiCle?: string | null }) =>
  request<AssistantSettings>("/settings", { method: "PUT", body: JSON.stringify(data) });
export const getAssistantStatus = () => request<AssistantStatus>("/status");

export const listConversations = () => request<AssistantConversation[]>("/conversations");
export const getConversation = (id: string) => request<AssistantConversationDetail>(`/conversations/${id}`);
export const renameConversation = (id: string, titre: string) =>
  request<AssistantConversation>(`/conversations/${id}`, { method: "PATCH", body: JSON.stringify({ titre }) });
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
  | { type: "done"; message: AssistantMessage }
  | { type: "error"; code: AssistantErrorCode; error: string };

/**
 * Envoie un message et lit la réponse au fil de l'eau (NDJSON). `conversationId` null démarre
 * une nouvelle conversation. Interrompre via `signal` arrête aussi le CLI côté serveur.
 */
export async function sendAssistantMessage(
  conversationId: string | null,
  contenu: string,
  page: { path: string; titre?: string },
  onEvent: (evt: StreamEvent) => void,
  signal?: AbortSignal,
  langue?: "fr" | "en"
): Promise<void> {
  const res = await fetch(`/api/assistant/conversations/${conversationId ?? "new"}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contenu, page, langue }),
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

export type ActionOp = "create" | "update" | "discover" | "delete";
export type ProposedAction = { op: ActionOp; type: string; ref?: string; id?: string; data: Record<string, unknown> };
export type ActionLot = { titre?: string; actions: ProposedAction[] };

export type ActionPreview = {
  index: number;
  op: ActionOp;
  type: string;
  typeLabel: string;
  nom: string | null;
  erreurs: string[];
  changements?: { champ: string; avant: unknown; apres: unknown }[];
  credentials?: { cle: string; label: string; secret: boolean }[];
  /** Découverte de champs : ce qui sera exécuté, et où. */
  decouverte?: { implementeur: string; appel: string | null; environnement: string; confirmation: boolean };
  /** Modification : ce qui s'appuie sur l'objet ; `critique` = une fonctionnalité clé en dépend. */
  impacts?: { kind: "visualizer" | "comparator" | "schedules" | "comparatorType" | "sequence" | "widget" | "bulkScenario"; noms: string[] }[];
  critique?: boolean;
  /** Suppression : ce qui part avec l'objet, ce qui est détaché, ce qui pointera vers un objet disparu. */
  dependances?: Dependency[];
};

export type Dependency = { type: string; effet: "supprime" | "detache" | "casse"; total: number; noms: string[] };

export type DiscoveredField = { cle: string; type: "string" | "number" | "boolean" | "object" | "array"; presentInAll: boolean };

export type DiscoveryResult = {
  implementeurId: string;
  implementeurType: "request" | "sequence";
  implementeurNom: string;
  environnement: string;
  rootPathUsed: string;
  sampledItems: number;
  nouveaux: DiscoveredField[];
  absents: string[];
  ajoutes?: string[];
};

export type ActionResult = {
  index: number;
  statut: "ok" | "erreur" | "ignore";
  id?: string;
  nom?: string | null;
  lien?: string | null;
  erreur?: string;
  decouverte?: DiscoveryResult;
  dependances?: Dependency[];
};

export type ActionBloc = {
  index: number;
  lot?: ActionLot;
  erreur?: string;
  apercu?: ActionPreview[];
  etat: {
    appliqueLe: string;
    resultats: ActionResult[];
    /** Appliqué par le mode automatique. */
    auto?: boolean;
    /** Mode automatique : bloc laissé à la validation de l'utilisateur, et pourquoi. */
    autoIgnore?: "errors" | "credentials" | "confirmation" | "delete" | "critical";
  } | null;
};

export const getMessageActions = (messageId: string) => request<{ blocs: ActionBloc[] }>(`/messages/${messageId}/actions`);
export const applyMessageActions = (messageId: string, bloc: number, credentials: Record<string, Record<string, string>>) =>
  request<{ resultats: ActionResult[] }>(`/messages/${messageId}/actions/${bloc}/apply`, {
    method: "POST",
    body: JSON.stringify({ credentials }),
  });

/** Ajoute au contrat les champs découverts cochés dans la carte (et au mapping de la requête). */
export const addDiscoveredFields = (messageId: string, bloc: number, action: number, champs: string[]) =>
  request<{ ajoutes: string[] }>(`/messages/${messageId}/actions/${bloc}/discoveries/${action}/add`, {
    method: "POST",
    body: JSON.stringify({ champs }),
  });

export const BLOC_ACTIONS = "ih-actions";

export type Segment = { kind: "text"; text: string } | { kind: "actions"; index: number } | { kind: "pending" };

/**
 * Découpe une réponse en texte et blocs d'actions. Pendant le flux, un bloc ouvert mais pas
 * encore refermé devient `pending` : on n'affiche pas un JSON à moitié écrit.
 */
export function splitActions(contenu: string): Segment[] {
  const segments: Segment[] = [];
  const ouverture = "```" + BLOC_ACTIONS;
  let reste = contenu;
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
