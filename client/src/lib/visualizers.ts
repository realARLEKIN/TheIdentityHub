import { ApiError } from "./api";
import type { I18nMessage } from "./types";

/** Visualiseur SailPoint ISC — types et appels d'API. */

export type IscEnvironment = {
  id: string;
  clientNom: string;
  classification: string;
  nomTenant: string;
  solutionId: string;
  solutionNom: string;
  readiness?: { ready: number; required: number; requiredReady: number; total: number };
};

export type IscReadinessItem = {
  cle: string;
  label: string;
  scope: "tenant" | "perSource" | "job";
  required: boolean;
  usage: { fr: string; en: string };
  expected: { method: string; path: string };
  status: "ready" | "missing";
  implementedBy: { kind: "request" | "sequence"; id: string; nom: string; method?: string; path?: string } | null;
};
export type IscReadiness = { solution: { id: string; nom: string }; items: IscReadinessItem[] };

export type IscInstallItem = { cle: string; outcome: "created" | "already" | "error"; requestNom?: string; capabilityCreated?: boolean; message?: string };

export type IscCapabilityStatus = {
  cle: string;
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
  environnement: { id: string; clientNom: string; classification: string; nomTenant: string; solutionId: string; solutionNom: string };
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
export const loadIscModel = (environnementId: string) =>
  request<IscLoadSummary>("/isc/load", { method: "POST", body: JSON.stringify({ environnementId }) });
export const getLastIscLoad = (environnementId: string) =>
  request<IscLoadSummary | null>(`/isc/load?environnementId=${encodeURIComponent(environnementId)}`);
