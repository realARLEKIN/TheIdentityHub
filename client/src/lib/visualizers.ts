import { ApiError } from "./api";
import type { I18nMessage } from "./types";

/** Visualiseur SailPoint ISC — types et appels d'API. */

export type IscEnvironment = {
  id: string;
  clientName: string;
  classification: string;
  tenantName: string;
  solutionId: string;
  solutionName: string;
  readiness?: { ready: number; required: number; requiredReady: number; total: number };
};

export type IscReadinessItem = {
  key: string;
  label: string;
  scope: "tenant" | "perSource" | "job" | "onDemand";
  required: boolean;
  usage: { fr: string; en: string };
  expected: { method: string; path: string };
  status: "ready" | "missing";
  implementedBy: { kind: "request" | "sequence"; id: string; name: string; method?: string; path?: string } | null;
};
export type IscReadiness = { solution: { id: string; name: string }; items: IscReadinessItem[] };

export type IscInstallItem = { key: string; outcome: "created" | "already" | "error"; requestName?: string; capabilityCreated?: boolean; message?: string };

export type IscCapabilityStatus = {
  key: string;
  status: "ok" | "partial" | "missing" | "error" | "confirmation" | "notRun";
  count: number;
  calls: number;
  durationMs: number;
  implementedBy?: string;
  message?: I18nMessage | string;
  failures?: { sourceId: string; sourceName: string; message: I18nMessage | string; httpStatus?: number }[];
  truncated?: boolean;
};
/* Modèle de lignage — miroir des types du serveur (server/src/services/visualizers/isc/model.ts). */
export type IscMechanism = "C" | "U" | "E" | "D" | "X" | "P" | "K" | "O" | "S";
export type IscModelRow = {
  name: string;
  type?: string;
  displayName?: string;
  mechanisms?: IscMechanism[];
  usageTypes?: string[];
  roundTrip?: string;
  staticValue?: string;
  syncDisabled?: boolean;
  system?: boolean;
  unknown?: boolean;
};
export type IscModelNode = {
  id: string;
  kind: "source" | "identity" | "target" | "transform" | "rule";
  lane: "sources" | "identityLogic" | "identity" | "provisioningLogic" | "targets";
  title: string;
  subtitle?: string;
  authoritative?: boolean;
  sourceId?: string;
  rows?: IscModelRow[];
  logic?: {
    type: string;
    /** Une phrase, en clé i18n + paramètres (traduite côté client). */
    explain: { key: string; params: Record<string, string | number> };
    definition: unknown;
    nested: string[];
    named: boolean;
    ruleSource?: string | null;
    ruleType?: string;
    ruleOrigin?: "cloud" | "connector" | "unavailable" | "notLoaded";
    ruleInputs?: { call: string; port: string | null; span: [number, number] }[];
    ruleDynamicCalls?: { call: string; span: [number, number] }[];
    ruleReturnedValues?: string[];
  };
};
export type IscModelEdge = { from: string; to: string; profileIds?: string[]; mechanisms?: IscMechanism[]; usageTypes?: string[]; inferred?: boolean };
export type IscCheckCode =
  | "UNMAPPED_ATTRIBUTE"
  | "NEVER_PROVISIONED"
  | "ROUND_TRIP"
  | "UNRESOLVED_TRANSFORM"
  | "UNKNOWN_SOURCE"
  | "UNKNOWN_SOURCE_ATTRIBUTE"
  | "UNKNOWN_IDENTITY_ATTRIBUTE"
  | "RULE_DYNAMIC_INPUTS"
  | "RULE_SOURCE_UNAVAILABLE";
export type IscIdentityModel = {
  nodes: IscModelNode[];
  edges: IscModelEdge[];
  profiles: { id: string; name: string; priority: number | null; authoritativeSourceId: string | null; authoritativeSourceName: string | null }[];
  checks: { code: IscCheckCode; ports: string[]; detail: Record<string, string> }[];
  stats: { sources: number; targets: number; identityAttributes: number; profiles: number; transforms: number; rules: number; edges: number };
};

export type IscLoadSummary = {
  environment: { id: string; clientName: string; classification: string; tenantName: string; solutionId: string; solutionName: string };
  fetchedAt: string;
  durationMs: number;
  statuses: IscCapabilityStatus[];
  model: IscIdentityModel | null;
  modelError?: string;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/visualizers${path}`, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? "Erreur inattendue", { i18n: body.i18n });
  }
  return res.json() as Promise<T>;
}

export type VisualizerAvailability = { solutionId: string; visualizer: string; ready: boolean; missing: number };
export const getVisualizerAvailability = () => request<VisualizerAvailability[]>("/availability");

export const listIscEnvironments = () => request<IscEnvironment[]>("/isc/environments");
export const getIscReadiness = (solutionId: string) => request<IscReadiness>(`/isc/readiness?solutionId=${encodeURIComponent(solutionId)}`);
export const installIscPack = (solutionId: string) =>
  request<{ items: IscInstallItem[]; readiness: IscReadiness }>("/isc/install", { method: "POST", body: JSON.stringify({ solutionId }) });
export const loadIscModel = (environmentId: string) =>
  request<IscLoadSummary>("/isc/load", { method: "POST", body: JSON.stringify({ environmentId }) });
export const getLastIscLoad = (environmentId: string) =>
  request<IscLoadSummary | null>(`/isc/load?environnementId=${encodeURIComponent(environmentId)}`);

/* ─── Onglet « Identités » : données réelles (jamais stockées) ─── */

export type IscDataStatus = "ok" | "bad" | "drift" | "calc" | "none";
export type IscReason = { code: string; params?: Record<string, string> };
/** Étape d'un recalcul de transform (analyse d'une identité seulement). */
export type IscTraceNode = { type: string; label?: string; value?: unknown; error?: IscReason; children?: IscTraceNode[] };
export type IscValueCell = { value: unknown; status: IscDataStatus; expected?: unknown; reason?: IscReason; trace?: IscTraceNode[] };
export type IscTargetCell = IscValueCell & { sourceId: string; sourceName: string; attribute: string; mechanisms: IscMechanism[]; port: string };
export type IscAnalysisRow = {
  attr: string;
  displayName?: string;
  origin: { sourceId: string | null; sourceName: string; attribute: string; value: unknown; port: string | null } | null;
  transform: { name?: string; type: string } | null;
  identity: IscValueCell & { port: string };
  targets: IscTargetCell[];
};
export type IscIdentityAnalysis = {
  /** Appels faits au tenant pour cette réponse (journalisés dans la console). */
  trace?: IscCapabilityStatus[];
  identity: { id: string; name: string; email?: string; employeeNumber?: string; lifecycleState?: string; profileId?: string; profileName?: string; modified?: string };
  rows: IscAnalysisRow[];
  accounts: { id: string; name: string; sourceId: string; sourceName: string; disabled: boolean; attributes: Record<string, unknown>; used: string[] }[];
  counts: Record<IscDataStatus, number>;
};
export type IscIdentitySummary = { id: string; name: string; email?: string; employeeNumber?: string; lifecycleState?: string; accounts: number; issues: number | null };
export type IscScanCell = {
  attr: string;
  column: string;
  label: string;
  /** Source cible de la colonne (null : identité comparée à son origine). */
  sourceId: string | null;
  sourceName: string | null;
  mechanisms: IscMechanism[];
  counts: Record<IscDataStatus, number>;
  issues: { id: string; name: string; status: "bad" | "drift" }[];
};
export type IscProfileScan = {
  trace?: IscCapabilityStatus[];
  scanned: number;
  accounts: number;
  durationMs: number;
  truncated: boolean;
  rows: { attr: string; displayName?: string; cells: IscScanCell[] }[];
};

export const searchIscIdentities = (p: { environmentId: string; profileId: string; q: string; offset: number; limit?: number }) =>
  request<{ items: IscIdentitySummary[]; hasMore: boolean; trace?: IscCapabilityStatus[] }>(
    `/isc/identities?${new URLSearchParams({ environmentId: p.environmentId, profileId: p.profileId, q: p.q, offset: String(p.offset), limit: String(p.limit ?? 25) })}`
  );
export const getIscIdentityAnalysis = (environmentId: string, identityId: string, profileId?: string) =>
  request<IscIdentityAnalysis>(
    `/isc/identities/${encodeURIComponent(identityId)}?${new URLSearchParams({ environmentId, ...(profileId ? { profileId } : {}) })}`
  );
export const scanIscProfile = (p: { environmentId: string; profileId: string; sample: number }) =>
  request<IscProfileScan>("/isc/identities/scan", { method: "POST", body: JSON.stringify(p) });

/** « Vérifier avec ISC » : ISC calcule lui-même les attributs (aperçu non enregistré). */
export type IscPreviewVerdict = "agree" | "disagree" | "iscOnly" | "iscError" | "notPreviewable" | "missing";
export type IscAttributePreview = { attr: string; verdict: IscPreviewVerdict; iscValue?: unknown; errors?: string[]; identityMatches?: boolean };
export const previewIscIdentity = (p: { environmentId: string; identityId: string; profileId?: string }) =>
  request<{ attributes: IscAttributePreview[]; trace?: IscCapabilityStatus[] }>(`/isc/identities/${encodeURIComponent(p.identityId)}/preview`, {
    method: "POST",
    body: JSON.stringify({ environmentId: p.environmentId, ...(p.profileId ? { profileId: p.profileId } : {}) }),
  });

/** Synchronisation des attributs : écrit dans le tenant, après confirmation de l'utilisateur. */
export type IscSyncResult = { identityId: string; ok: boolean; jobId?: string; status?: string; error?: { message: string; i18n?: I18nMessage } };
export const syncIscIdentities = (p: { environmentId: string; identityIds: string[] }) =>
  request<{ results: IscSyncResult[]; durationMs: number; trace?: IscCapabilityStatus[] }>("/isc/identities/sync", { method: "POST", body: JSON.stringify({ ...p, confirmed: true }) });

/* ─── Export des écarts (issue #2) ─── */

export type IscDriftFilter = {
  scope: "drifts" | "all";
  includeValues: boolean;
  includeIdentity: boolean;
  /** Sources cibles retenues ; null = toutes. */
  sources: string[] | null;
  cell?: { attr: string; column: string } | null;
};
export type IscDriftRow = {
  identityId: string;
  identityName: string;
  employeeNumber?: string;
  email?: string;
  lifecycleState?: string;
  profileName?: string;
  attr: string;
  displayName?: string;
  originSource?: string;
  originAttribute?: string;
  originValue?: unknown;
  transform?: string;
  identityValue?: unknown;
  target: { sourceId: string; sourceName: string; attribute: string } | null;
  mechanisms: IscMechanism[];
  account?: string;
  targetValue?: unknown;
  expected?: unknown;
  status: IscDataStatus;
  reason?: IscReason;
};
export type IscDriftExport = {
  trace?: IscCapabilityStatus[];
  meta: { identities: number; accounts: number; sampleTruncated: boolean; rowsTruncated: boolean; rowsMax: number; durationMs: number; generatedAt: string; profileName: string | null };
  rows: IscDriftRow[];
  summary: (Omit<IscScanCell, "issues"> & { displayName?: string })[];
};
export const exportIscDrifts = (p: { environmentId: string; profileId?: string; identityId?: string; sample?: number } & IscDriftFilter) =>
  request<IscDriftExport>("/isc/identities/export", { method: "POST", body: JSON.stringify(p) });
