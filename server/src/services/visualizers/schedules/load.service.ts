import { platformReason } from "../../comparator/failure";
import { prisma } from "../../../lib/prisma";
import { mapBounded } from "../../../lib/concurrency";
import { badRequest } from "../../../lib/httpError";
import { msg, type I18nMessage } from "../../../lib/i18nMessage";
import { runCapability } from "../../apiCatalog/capabilityResolver.service";
import { loadEnvironnementExecutionContext, type EnvironnementExecutionContext } from "../../apiCatalog/executor.service";
import { getSupervisionConcurrency } from "../../appSettings.service";
import { detectPlatform, implementedCapabilities, installCall } from "../../comparator/types.service";
import { SAVIYNT_ANALYTICS_NAME, SAVIYNT_JOB_SCHEDULES_SQL, SCHEDULE_PACKS, SCHEDULES_FOLDER } from "./pack";
import { planWeek, type ScheduleItem, type WeekPlan } from "./plan";
import type { IscSchedule, WorkflowSchedule } from "./rule";
import { normalizeZone } from "./zone";
import { ESTIMATED_MINUTES, field, rawOf, saviyntItem, str } from "./items";
import { SHARED_FOLDER, usedElsewhere } from "../../kits/definitions";

/**
 * Lecture des planifications d'un environnement (SailPoint ISC ou Saviynt) par les appels du
 * catalogue, ramenées à une même forme (ScheduleItem). Rien n'est écrit en base : la dernière
 * lecture est gardée en mémoire par environnement le temps que l'application tourne ; chaque
 * semaine affichée est calculée à la demande à partir d'elle.
 */

type Row = Record<string, unknown>;
type Platform = keyof typeof SCHEDULE_PACKS;

export type CallStatus = {
  key: string;
  status: "ok" | "missing" | "error" | "confirmation" | "notRun";
  count: number;
  calls: number;
  message?: I18nMessage | string;
  httpStatus?: number;
  /** Appels « par objet » en échec (source, modèle de campagne). */
  /** `detail` : connecteur de la source, pour voir si les échecs touchent un type de source précis. */
  failures?: { name: string; detail?: string; message: I18nMessage | string; httpStatus?: number }[];
};

export type ScheduleLoad = {
  environment: { id: string; clientName: string; classification: string; tenantName: string; solutionId: string; solutionName: string };
  platform: Platform;
  displayTimeZone: string;
  timeZoneSource: "tenant" | "utc" | "fallback";
  fetchedAt: string;
  durationMs: number;
  statuses: CallStatus[];
  items: ScheduleItem[];
};

const cache = new Map<string, ScheduleLoad>();
export const lastScheduleLoad = (envId: string) => cache.get(envId) ?? null;

const asRows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : v && typeof v === "object" ? [v as Row] : []);
type Outcome = { rows: Row[]; status: CallStatus };

async function run(envId: string, key: string, ctx: EnvironnementExecutionContext, inputs: Row = {}): Promise<Outcome & { httpStatus?: number }> {
  try {
    const outcome = await runCapability(envId, key, inputs, ctx);
    if (!outcome.covered) return { rows: [], status: { key, status: "missing", count: 0, calls: 0 } };
    if (outcome.confirmationRequired) return { rows: [], status: { key, status: "confirmation", count: 0, calls: 0 } };
    const r = outcome.result;
    if (r.status !== "ok") return { rows: [], httpStatus: r.httpStatus, status: { key, status: "error", count: 0, calls: 1, message: platformReason(r.rawBody) ?? r.message, httpStatus: r.httpStatus } };
    const rows = asRows(r.extracted);
    return { rows, status: { key, status: "ok", count: rows.length, calls: 1 } };
  } catch (err) {
    return { rows: [], status: { key, status: "error", count: 0, calls: 0, message: err instanceof Error ? err.message : String(err) } };
  }
}

/** Un appel rejoué objet par objet : statut cumulé, échecs listés ; `skip404` : un 404 veut dire « rien ». */
async function perObject<T extends { id: string; name: string; detail?: string }>(envId: string, key: string, ctx: EnvironnementExecutionContext, objects: T[], param: string, concurrency: number, onRows: (o: T, rows: Row[]) => void, skip404 = false): Promise<CallStatus> {
  const status: CallStatus = { key, status: "ok", count: 0, calls: 0, failures: [] };
  if (!objects.length) return { ...status, status: "notRun", failures: undefined };
  let stop: CallStatus["status"] | null = null;
  await mapBounded(objects, concurrency, async (o) => {
    if (stop) return;
    let res = await run(envId, key, ctx, { [param]: o.id });
    // Un 5xx d'ISC est souvent passager (appels en parallèle) : un second essai, une seconde après.
    if ((res.httpStatus ?? 0) >= 500) {
      status.calls += res.status.calls;
      await new Promise((r) => setTimeout(r, 1000));
      res = await run(envId, key, ctx, { [param]: o.id });
    }
    status.calls += res.status.calls;
    if (res.status.status === "missing" || res.status.status === "confirmation") {
      stop = res.status.status;
      return;
    }
    if (res.status.status === "error") {
      if (skip404 && res.httpStatus === 404) return;
      status.failures!.push({ name: o.name, detail: o.detail || undefined, message: res.status.message ?? "", httpStatus: res.httpStatus });
      return;
    }
    status.count += res.rows.length;
    onRows(o, res.rows);
  });
  if (stop) return { key, status: stop, count: 0, calls: status.calls };
  if (status.failures!.length) status.status = status.failures!.length === objects.length ? "error" : "ok";
  if (!status.failures!.length) delete status.failures;
  return status;
}

/* ─── SailPoint ISC ───────────────────────────────────────────────────────── */

const ISC_CATEGORY: Record<string, string> = { ACCOUNT_AGGREGATION: "accountAggregation", GROUP_AGGREGATION: "groupAggregation" };

async function loadIsc(envId: string, ctx: EnvironnementExecutionContext, concurrency: number) {
  const statuses: CallStatus[] = [];
  const items: ScheduleItem[] = [];

  const [org, sources, workflows, searches, templates] = await Promise.all([
    run(envId, "isc.orgConfig.get", ctx),
    run(envId, "isc.sources.list", ctx),
    run(envId, "isc.workflows.list", ctx),
    run(envId, "isc.scheduledSearches.list", ctx),
    run(envId, "isc.campaignTemplates.list", ctx),
  ]);
  statuses.push(org.status, sources.status);
  const tenantZone = normalizeZone(str(field(org.rows[0] ?? {}, "timeZone")) || str(rawOf(org.rows[0] ?? {}).timeZone));
  const zone = (own: unknown): Pick<ScheduleItem, "timeZone" | "timeZoneSource"> => {
    const z = normalizeZone(str(own));
    if (z) return { timeZone: z, timeZoneSource: "item" };
    return tenantZone ? { timeZone: tenantZone, timeZoneSource: "tenant" } : { timeZone: "UTC", timeZoneSource: "fallback" };
  };

  // Sources → planifications de chaque source.
  const srcList = sources.rows
    .map((r) => ({ id: str(field(r, "id")), name: str(field(r, "name")) || str(field(r, "id")), detail: str(field(r, "connectorName")) || str(field(r, "type")) }))
    .filter((s) => s.id);
  statuses.push(
    await perObject(envId, "isc.sources.schedules", ctx, srcList, "sourceId", concurrency, (s, rows) => {
      for (const r of rows) {
        const raw = rawOf(r);
        const type = str(field(r, "type") ?? raw.type);
        const cron = str(field(r, "cronExpression") ?? raw.cronExpression);
        if (!cron) continue;
        items.push({
          id: `isc:source:${s.id}:${type}`,
          name: s.name,
          category: ISC_CATEGORY[type] ?? "otherAggregation",
          target: s.name,
          targetKey: `source:${s.id}`,
          status: "active",
          ...zone(null),
          source: { kind: "cron", expression: cron },
          durationMin: ESTIMATED_MINUTES[ISC_CATEGORY[type]] ?? 10,
          durationSource: "estimate",
          origin: "isc.sources.schedules",
          raw,
        });
      }
    })
  );

  // Workflows à déclencheur planifié.
  statuses.push(workflows.status);
  for (const r of workflows.rows) {
    const raw = rawOf(r);
    const trigger = (raw.trigger ?? {}) as Row;
    if (str(trigger.type).toUpperCase() !== "SCHEDULED") continue;
    const attributes = (trigger.attributes ?? {}) as WorkflowSchedule;
    items.push({
      id: `isc:workflow:${str(raw.id)}`,
      name: str(raw.name),
      category: "workflow",
      target: "Workflow",
      targetKey: `workflow:${str(raw.id)}`,
      status: raw.enabled === false ? "disabled" : "active",
      ...zone(attributes.timeZone),
      source: { kind: "workflow", attributes },
      durationMin: ESTIMATED_MINUTES.workflow,
      durationSource: "estimate",
      origin: "isc.workflows.list",
      raw: { id: raw.id, name: raw.name, enabled: raw.enabled, trigger },
    });
  }

  // Recherches planifiées.
  statuses.push(searches.status);
  for (const r of searches.rows) {
    const raw = rawOf(r);
    const schedule = raw.schedule as IscSchedule | undefined;
    if (!schedule) continue;
    items.push({
      id: `isc:search:${str(raw.id)}`,
      name: str(raw.name),
      category: "scheduledSearch",
      target: "Search",
      targetKey: null,
      status: raw.enabled === false ? "disabled" : "active",
      ...zone(schedule.timeZoneId),
      source: { kind: "isc", schedule },
      durationMin: ESTIMATED_MINUTES.scheduledSearch,
      durationSource: "estimate",
      origin: "isc.scheduledSearches.list",
      raw: { id: raw.id, name: raw.name, enabled: raw.enabled, schedule },
    });
  }

  // Campagnes de certification : planification des seuls modèles planifiés.
  statuses.push(templates.status);
  const scheduled = templates.rows
    .map((r) => ({ raw: rawOf(r), id: str(field(r, "id")), name: str(field(r, "name")), scheduled: field(r, "scheduled") ?? rawOf(r).scheduled }))
    .filter((t) => t.id && t.scheduled === true);
  statuses.push(
    await perObject(
      envId,
      "isc.campaignTemplates.schedule",
      ctx,
      scheduled,
      "id",
      concurrency,
      (t, rows) => {
        const schedule = rawOf(rows[0] ?? {}) as IscSchedule;
        if (!schedule.type) return;
        const campaign = (t.raw.campaign ?? {}) as Row;
        items.push({
          id: `isc:campaign:${t.id}`,
          name: t.name,
          category: "campaign",
          target: str(campaign.type) || "Campaign",
          targetKey: null,
          status: "active",
          ...zone(schedule.timeZoneId),
          source: { kind: "isc", schedule },
          durationMin: ESTIMATED_MINUTES.campaign,
          durationSource: "estimate",
          origin: "isc.campaignTemplates.schedule",
          raw: { template: { id: t.id, name: t.name, deadlineDuration: t.raw.deadlineDuration, campaignType: campaign.type }, schedule },
        });
      },
      true
    )
  );

  return {
    statuses,
    items,
    displayTimeZone: tenantZone ?? "UTC",
    timeZoneSource: (tenantZone ? "tenant" : "fallback") as ScheduleLoad["timeZoneSource"],
  };
}

/* ─── Saviynt ─────────────────────────────────────────────────────────────── */

async function loadSaviynt(envId: string, ctx: EnvironnementExecutionContext) {
  const res = await run(envId, "sav.jobSchedules.list", ctx);
  // Contrôle absent ou mal nommé : Saviynt répond par une erreur HTTP (hors authentification) ou un
  // message qui le dit. L'aide (créer le contrôle avec la requête SQL) est plus utile que le code brut.
  const http = res.status.httpStatus;
  const controlProblem = /analytic|control|not found|invalid/i.test(JSON.stringify(res.status.message ?? "")) || (http !== undefined && http >= 400 && http < 500 && http !== 401 && http !== 403);
  if (res.status.status === "error" && controlProblem) {
    res.status.message = msg("visualizer.schedules.errors.savControl", { name: SAVIYNT_ANALYTICS_NAME });
  }
  const items = res.rows.map(saviyntItem).filter((x): x is ScheduleItem => x !== null);
  return { statuses: [res.status], items, displayTimeZone: "UTC", timeZoneSource: "utc" as const };
}

/* ─── Entrées publiques ───────────────────────────────────────────────────── */

async function environment(envId: string) {
  const env = await prisma.environment.findUnique({ where: { id: envId }, include: { client: true, solution: true } });
  if (!env || !env.solution) throw badRequest("Environnement inconnu");
  const platform = await detectPlatform(env.solutionId);
  if (!platform) throw badRequest("Plateforme inconnue", msg("visualizer.schedules.errors.platform"));
  return { env, platform };
}

export async function loadSchedules(envId: string): Promise<ScheduleLoad> {
  const started = Date.now();
  const { env, platform } = await environment(envId);
  const ctx = await loadEnvironnementExecutionContext(envId);
  const concurrency = await getSupervisionConcurrency();
  const part = platform === "isc" ? await loadIsc(envId, ctx, concurrency) : await loadSaviynt(envId, ctx);
  const load: ScheduleLoad = {
    environment: { id: env.id, clientName: env.client.name, classification: env.classification, tenantName: env.tenantName, solutionId: env.solutionId, solutionName: env.solution!.name },
    platform,
    ...part,
    fetchedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
  };
  cache.set(envId, load);
  return load;
}

export function scheduleWeek(envId: string, weekStart: string, now = Date.now()): WeekPlan | null {
  const load = cache.get(envId);
  return load ? planWeek(load.items, load.displayTimeZone, weekStart, now) : null;
}

/* ─── Appels du catalogue : état et installation ──────────────────────────── */

export async function scheduleReadiness(solutionId: string) {
  const platform = await detectPlatform(solutionId);
  if (!platform) return { platform: null, items: [], setup: null };
  const implemented = await implementedCapabilities(solutionId);
  const items = SCHEDULE_PACKS[platform].map((e) => ({
    key: e.capability.key,
    label: e.capability.label,
    required: e.required,
    usage: e.usage,
    expected: { method: e.request.method, path: e.request.pathTemplate },
    status: implemented.has(e.capability.key) ? ("ready" as const) : ("missing" as const),
  }));
  return { platform, items, setup: platform === "saviynt" ? { analyticsName: SAVIYNT_ANALYTICS_NAME, sql: SAVIYNT_JOB_SCHEDULES_SQL } : null };
}

export async function installSchedulePack(solutionId: string) {
  const platform = await detectPlatform(solutionId);
  if (!platform) throw badRequest("Plateforme inconnue", msg("visualizer.schedules.errors.platform"));
  const implemented = await implementedCapabilities(solutionId);
  // Comme les packs des kits : un appel qu'une autre fonctionnalité utilise aussi (liste des sources,
  // des workflows) va dans « Shared calls », pour que le kit le reconnaisse et ne le double pas.
  const shared = usedElsewhere("schedules");
  const folders = new Map<string, string>();
  const folderFor = async (name: string) => {
    let id = folders.get(name) ?? (await prisma.apiRequestFolder.findFirst({ where: { solutionId, parentId: null, name } }))?.id;
    if (!id) {
      const last = await prisma.apiRequestFolder.findFirst({ where: { solutionId, parentId: null }, orderBy: { position: "desc" } });
      id = (await prisma.apiRequestFolder.create({ data: { solutionId, parentId: null, name, position: (last?.position ?? -1) + 1 } })).id;
    }
    folders.set(name, id);
    return id;
  };
  const calls: { key: string; outcome: "created" | "already" | "updated" | "error"; message?: string }[] = [];
  for (const [i, entry] of SCHEDULE_PACKS[platform].entries()) {
    try {
      const folderId = implemented.has(entry.capability.key) ? "" : await folderFor(shared.has(entry.capability.key) ? SHARED_FOLDER : SCHEDULES_FOLDER);
      calls.push({ key: entry.capability.key, outcome: await installCall(solutionId, folderId, entry, i, implemented) });
    } catch (err) {
      calls.push({ key: entry.capability.key, outcome: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }
  return { calls, readiness: await scheduleReadiness(solutionId) };
}

/** Environnements actifs d'une plateforme reconnue, avec l'état des appels de leur Solution. */
export async function scheduleEnvironments() {
  const envs = await prisma.environment.findMany({
    where: { active: true },
    include: { client: { select: { name: true } }, solution: { select: { id: true, name: true } } },
    orderBy: [{ client: { name: "asc" } }, { classification: "asc" }],
  });
  const bySolution = new Map<string, Awaited<ReturnType<typeof scheduleReadiness>>>();
  for (const id of new Set(envs.map((e) => e.solutionId))) bySolution.set(id, await scheduleReadiness(id));
  return envs
    .filter((e) => bySolution.get(e.solutionId)?.platform)
    .map((e) => {
      const r = bySolution.get(e.solutionId)!;
      return {
        id: e.id,
        clientName: e.client.name,
        classification: e.classification,
        tenantName: e.tenantName,
        solutionId: e.solutionId,
        solutionName: e.solution?.name ?? "",
        platform: r.platform,
        ready: r.items.filter((i) => i.required).every((i) => i.status === "ready"),
        missing: r.items.filter((i) => i.status === "missing").length,
      };
    });
}
