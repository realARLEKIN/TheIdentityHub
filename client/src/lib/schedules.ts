import { ApiError } from "./api";
import type { I18nMessage } from "./types";

/** Agenda des planifications de fond — types (miroir de server/src/services/visualizers/schedules) et appels d'API. */

export type SchedulePlatform = "isc" | "saviynt";

export type ScheduleEnvironment = {
  id: string;
  clientName: string;
  classification: string;
  tenantName: string;
  solutionId: string;
  solutionName: string;
  platform: SchedulePlatform;
  ready: boolean;
  missing: number;
};

export type ScheduleReadiness = {
  platform: SchedulePlatform | null;
  items: { key: string; label: string; required: boolean; usage: { fr: string; en: string }; expected: { method: string; path: string }; status: "ready" | "missing" }[];
  setup: { analyticsName: string; sql: string } | null;
};

export type ScheduleCallStatus = {
  key: string;
  status: "ok" | "missing" | "error" | "confirmation" | "notRun";
  count: number;
  calls: number;
  message?: I18nMessage | string;
  httpStatus?: number;
  failures?: { name: string; detail?: string; message: I18nMessage | string; httpStatus?: number }[];
};

export type ScheduleLoadSummary = {
  environment: { id: string; clientName: string; classification: string; tenantName: string; solutionId: string; solutionName: string };
  platform: SchedulePlatform;
  displayTimeZone: string;
  timeZoneSource: "tenant" | "utc" | "fallback";
  fetchedAt: string;
  durationMs: number;
  statuses: ScheduleCallStatus[];
  count: number;
};

export type RuleSummary = {
  days:
    | { kind: "everyDay" }
    | { kind: "weekdays"; values: number[] }
    | { kind: "monthDays"; values: string[] }
    | { kind: "dates"; values: string[] }
    | { kind: "monthDaysOrWeekdays"; monthDays: string[]; weekdays: number[] };
  months: number[] | null;
  time: { kind: "everyMinutes"; step: number; fromHour: number; toHour: number } | { kind: "everyHours"; step: number; minute: number } | { kind: "times"; times: string[] };
};

export type Severity = "high" | "medium" | "low";
export type ConflictKind = "overrun" | "sameTarget" | "sameCategory" | "concurrent";

export type Run = { day: number; start: number; end: number; cont?: boolean };

export type PlannedItem = {
  id: string;
  name: string;
  category: string;
  target: string;
  targetKey: string | null;
  status: "active" | "paused" | "disabled";
  timeZone: string;
  timeZoneSource: "item" | "tenant" | "utc" | "fallback";
  durationMin: number;
  durationSource: "history" | "estimate";
  maxDurationMin?: number;
  origin: string;
  raw: unknown;
  note?: string;
  schedule: { kind: "cron" | "isc" | "workflow"; text: string };
  summary: RuleSummary | null;
  error?: string;
  runs: Run[];
  runsCount: number;
  truncated?: boolean;
  frequent: boolean;
  next: { date: string; minute: number } | null;
  conflict: Severity | null;
};

export type Conflict = { kind: ConflictKind; severity: Severity; items: string[]; count: number; windows: { day: number; start: number; end: number }[] };

export type WeekPlan = {
  displayTimeZone: string;
  weekStart: string;
  days: string[];
  now: { day: number; minute: number } | null;
  items: PlannedItem[];
  conflicts: Conflict[];
  load: number[][];
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/visualizers/schedules${path}`, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? "Erreur inattendue", { i18n: body.i18n });
  }
  return res.json() as Promise<T>;
}

const q = encodeURIComponent;
export const listScheduleEnvironments = () => request<ScheduleEnvironment[]>("/environments");
export const getScheduleReadiness = (solutionId: string) => request<ScheduleReadiness>(`/readiness?solutionId=${q(solutionId)}`);
export const installSchedulePack = (solutionId: string) =>
  request<{ calls: { key: string; outcome: string; message?: string }[]; readiness: ScheduleReadiness }>("/install", { method: "POST", body: JSON.stringify({ solutionId }) });
export const loadSchedules = (environmentId: string) => request<ScheduleLoadSummary>("/load", { method: "POST", body: JSON.stringify({ environmentId }) });
export const getLastScheduleLoad = (environmentId: string) => request<ScheduleLoadSummary | null>(`/load?environnementId=${q(environmentId)}`);
export const getScheduleWeek = (environmentId: string, weekStart: string) => request<WeekPlan | null>(`/week?environnementId=${q(environmentId)}&weekStart=${q(weekStart)}`);
