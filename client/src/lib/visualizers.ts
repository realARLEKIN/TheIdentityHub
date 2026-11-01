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
export type IscLoadSummary = {
  environnement: { id: string; clientNom: string; classification: string; nomTenant: string; solutionId: string; solutionNom: string };
  fetchedAt: string;
  durationMs: number;
  statuses: IscCapabilityStatus[];
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/visualizers${path}`, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? "Erreur inattendue", { i18n: body.i18n });
  }
  return res.json() as Promise<T>;
}

export const listIscEnvironments = () => request<IscEnvironment[]>("/isc/environments");
export const getIscReadiness = (solutionId: string) => request<IscReadiness>(`/isc/readiness?solutionId=${encodeURIComponent(solutionId)}`);
export const installIscPack = (solutionId: string) =>
  request<{ items: IscInstallItem[]; readiness: IscReadiness }>("/isc/install", { method: "POST", body: JSON.stringify({ solutionId }) });
export const loadIscModel = (environnementId: string) =>
  request<IscLoadSummary>("/isc/load", { method: "POST", body: JSON.stringify({ environnementId }) });
export const getLastIscLoad = (environnementId: string) =>
  request<IscLoadSummary | null>(`/isc/load?environnementId=${encodeURIComponent(environnementId)}`);
