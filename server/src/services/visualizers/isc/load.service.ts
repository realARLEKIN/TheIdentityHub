import { prisma } from "../../../lib/prisma";
import { mapBounded } from "../../../lib/concurrency";
import { badRequest } from "../../../lib/httpError";
import type { I18nMessage } from "../../../lib/i18nMessage";
import { runCapability } from "../../apiCatalog/capabilityResolver.service";
import { loadEnvironnementExecutionContext, type EnvironnementExecutionContext } from "../../apiCatalog/executor.service";
import { getSupervisionConcurrency } from "../../appSettings.service";
import { ISC_STARTER_PACK } from "./starterPack";
import { buildIdentityModel, type IdentityModel } from "./model";
import { exportCloudRules } from "./rulesExport.service";

/**
 * Chargement des données brutes du modèle d'identité d'un tenant ISC.
 *
 * Exécute les capabilities du pack sur un Environnement : d'abord celles du tenant, puis les
 * appels « par source » rejoués pour chaque source (parallélisme borné par le réglage de
 * supervision). Chaque capability rend son propre statut : un modèle partiel s'affiche quand
 * même, avec ce qui a manqué et pourquoi.
 *
 * Rien n'est écrit en base : le dernier chargement est gardé en mémoire par Environnement le
 * temps que l'application tourne, comme la dernière supervision.
 */

export type CapabilityStatus = {
  key: string;
  status: "ok" | "partial" | "missing" | "error" | "confirmation" | "notRun";
  /** Éléments lus (somme sur les sources pour un appel par source). */
  count: number;
  calls: number;
  durationMs: number;
  implementedBy?: string;
  message?: I18nMessage | string;
  /** Appels par source en échec : quelle source, et pourquoi. */
  failures?: { sourceId: string; sourceName: string; message: I18nMessage | string; httpStatus?: number }[];
  truncated?: boolean;
};

type Row = Record<string, unknown>;

export type IscRawModel = {
  environment: { id: string; clientName: string; classification: string; tenantName: string; solutionId: string; solutionName: string };
  fetchedAt: string;
  durationMs: number;
  statuses: CapabilityStatus[];
  /** Graphe de lignage construit à partir de `data` (null si la construction a échoué). */
  model: IdentityModel | null;
  modelError?: string;
  data: {
    sources: Row[];
    identityProfiles: Row[];
    identityAttributes: Row[];
    transforms: Row[];
    connectorRules: Row[];
    schemasBySource: Record<string, Row[]>;
    provisioningPoliciesBySource: Record<string, Row[]>;
    attributeSyncBySource: Record<string, Row | null>;
    rules: { name: string; type?: string; script?: string | null; origin: "cloud" | "connector" }[];
    cloudRulesExported: boolean;
  };
};

const cache = new Map<string, IscRawModel>();
export const lastLoad = (environmentId: string) => cache.get(environmentId) ?? null;

const asRows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : v && typeof v === "object" ? [v as Row] : []);

async function runOne(environmentId: string, key: string, ctx: EnvironnementExecutionContext, inputs: Row = {}) {
  const started = Date.now();
  const outcome = await runCapability(environmentId, key, inputs, ctx);
  return { outcome, durationMs: Date.now() - started };
}

/** Capabilities chargées dès ce lot ; l'export SP-Config des règles arrive avec le lot « règles ». */
const TENANT_KEYS = {
  sources: "isc.sources.list",
  identityProfiles: "isc.identityProfiles.list",
  identityAttributes: "isc.identityAttributes.list",
  transforms: "isc.transforms.list",
  connectorRules: "isc.connectorRules.list",
} as const;
const PER_SOURCE_KEYS = {
  schemasBySource: "isc.sources.schemas",
  provisioningPoliciesBySource: "isc.provisioningPolicies.list",
  attributeSyncBySource: "isc.attributeSync.get",
} as const;

export async function loadIscModel(environmentId: string): Promise<IscRawModel> {
  const started = Date.now();
  const env = await prisma.environment.findUnique({ where: { id: environmentId }, include: { client: true, solution: true } });
  if (!env || !env.solution) throw badRequest("Environnement inconnu");
  const ctx = await loadEnvironnementExecutionContext(environmentId);
  const concurrency = await getSupervisionConcurrency();

  const statuses = new Map<string, CapabilityStatus>();
  const data: IscRawModel["data"] = {
    sources: [],
    identityProfiles: [],
    identityAttributes: [],
    transforms: [],
    connectorRules: [],
    schemasBySource: {},
    provisioningPoliciesBySource: {},
    attributeSyncBySource: {},
    rules: [],
    cloudRulesExported: false,
  };

  // 0. Export des règles cloud : job asynchrone lancé tout de suite, en parallèle du reste.
  const rulesExport = exportCloudRules(environmentId, ctx).catch((err) => ({
    rules: [],
    exported: false,
    statuses: [{ key: "isc.spConfig.exportStart", status: "error" as const, count: 0, calls: 0, durationMs: 0, message: err instanceof Error ? err.message : String(err) }],
  }));

  // 1. Appels du tenant, en parallèle borné.
  await mapBounded(Object.entries(TENANT_KEYS), concurrency, async ([field, key]) => {
    try {
      const { outcome, durationMs } = await runOne(environmentId, key, ctx);
      if (!outcome.covered) {
        statuses.set(key, { key, status: "missing", count: 0, calls: 0, durationMs });
        return;
      }
      if (outcome.confirmationRequired) {
        statuses.set(key, { key, status: "confirmation", count: 0, calls: 0, durationMs, implementedBy: outcome.request.name });
        return;
      }
      const r = outcome.result;
      if (r.status !== "ok") {
        statuses.set(key, { key, status: "error", count: 0, calls: 1, durationMs, implementedBy: outcome.request.name, message: r.message });
        return;
      }
      const rows = asRows(r.extracted);
      (data as unknown as Record<string, Row[]>)[field] = rows;
      statuses.set(key, { key, status: "ok", count: rows.length, calls: 1, durationMs, implementedBy: outcome.request.name, truncated: r.truncated });
    } catch (err) {
      statuses.set(key, { key, status: "error", count: 0, calls: 0, durationMs: 0, message: err instanceof Error ? err.message : String(err) });
    }
  });

  // 2. Appels par source — seulement si la liste des sources a été lue.
  const sources = data.sources
    .map((s) => ({ id: String(s.id ?? ""), name: String(s.name ?? s.id ?? "") }))
    .filter((s) => s.id);
  for (const [field, key] of Object.entries(PER_SOURCE_KEYS)) {
    const status: CapabilityStatus = { key, status: "ok", count: 0, calls: 0, durationMs: 0, failures: [] };
    statuses.set(key, status);
    if (!sources.length) {
      status.status = "notRun";
      status.message = { key: "visualizer.isc.load.noSources" };
      continue;
    }
    const t0 = Date.now();
    let missing = false;
    let confirmation = false;
    const cible = (data as unknown as Record<string, Record<string, unknown>>)[field];
    await mapBounded(sources, concurrency, async (source) => {
      if (missing || confirmation) return;
      try {
        const { outcome } = await runOne(environmentId, key, ctx, { sourceId: source.id });
        if (!outcome.covered) {
          missing = true;
          return;
        }
        if (outcome.confirmationRequired) {
          confirmation = true;
          status.implementedBy = outcome.request.name;
          return;
        }
        status.implementedBy = outcome.request.name;
        status.calls += 1;
        const r = outcome.result;
        if (r.status !== "ok") {
          status.failures!.push({ sourceId: source.id, sourceName: source.name, message: r.message, httpStatus: r.httpStatus });
          return;
        }
        if (key === PER_SOURCE_KEYS.attributeSyncBySource) {
          cible[source.id] = r.extracted && typeof r.extracted === "object" ? (r.extracted as Row) : null;
          status.count += asRows((r.extracted as Row | null)?.attributes).length;
        } else {
          const rows = asRows(r.extracted);
          cible[source.id] = rows;
          status.count += rows.length;
        }
      } catch (err) {
        status.failures!.push({ sourceId: source.id, sourceName: source.name, message: err instanceof Error ? err.message : String(err) });
      }
    });
    status.durationMs = Date.now() - t0;
    if (missing) Object.assign(status, { status: "missing", count: 0, calls: 0, failures: [] });
    else if (confirmation) Object.assign(status, { status: "confirmation", count: 0, calls: 0, failures: [] });
    else if (status.failures!.length === sources.length) status.status = "error";
    else if (status.failures!.length) status.status = "partial";
  }

  // 3. Règles : cloud (export) et de connecteur (déjà lues, code dans sourceCode.script).
  const exported = await rulesExport;
  for (const st of exported.statuses) statuses.set(st.key, st);
  for (const entry of ISC_STARTER_PACK.filter((e) => e.scope === "job" || e.scope === "onDemand")) {
    if (!statuses.has(entry.capability.key)) statuses.set(entry.capability.key, { key: entry.capability.key, status: "notRun", count: 0, calls: 0, durationMs: 0 });
  }
  const connectorRules = data.connectorRules.map((r) => {
    const raw = (r.raw && typeof r.raw === "object" ? r.raw : r) as Row;
    const code = raw.sourceCode && typeof raw.sourceCode === "object" ? (raw.sourceCode as Row).script : undefined;
    return { name: String(r.name ?? raw.name ?? ""), type: typeof (r.type ?? raw.type) === "string" ? String(r.type ?? raw.type) : undefined, script: typeof code === "string" ? code : null, origin: "connector" as const };
  });
  const cloudNames = new Set(exported.rules.map((r) => r.name));
  data.rules = [...exported.rules, ...connectorRules.filter((r) => r.name && !cloudNames.has(r.name))];
  data.cloudRulesExported = exported.exported;

  let graph: IdentityModel | null = null;
  let modelError: string | undefined;
  try {
    graph = buildIdentityModel(data);
  } catch (err) {
    // Un tenant inattendu ne doit pas faire perdre le chargement : les statuts restent lisibles.
    console.error("Modèle d'identité ISC :", err);
    modelError = err instanceof Error ? err.message : String(err);
  }

  const model: IscRawModel = {
    environment: {
      id: env.id,
      clientName: env.client?.name ?? "",
      classification: env.classification,
      tenantName: env.tenantName,
      solutionId: env.solution.id,
      solutionName: env.solution.name,
    },
    fetchedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    statuses: ISC_STARTER_PACK.map((e) => statuses.get(e.capability.key)!).filter(Boolean),
    model: graph,
    modelError,
    data,
  };
  cache.set(environmentId, model);
  return model;
}
