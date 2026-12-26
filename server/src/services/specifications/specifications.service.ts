import type { z } from "zod";
import { prisma } from "../../lib/prisma";
import { HttpError, badRequest, notFound } from "../../lib/httpError";
import { msg } from "../../lib/i18nMessage";
import { specificationContentSchema, type createSpecificationSchema, type updateSpecificationSchema } from "../../schemas/specification.schema";
import { mapBounded } from "../../lib/concurrency";
import { apiLevelError, truncatedTotal } from "../comparator/failure";
import { detectPlatform } from "../comparator/types.service";
import { getSupervisionConcurrency } from "../appSettings.service";
import { runCapability } from "../apiCatalog/capabilityResolver.service";
import { appliquerContenu } from "../flowMatrix/content.service";
import { envUrlContext, resolveTemplate } from "../template";
import { loadIscModel } from "../visualizers/isc/load.service";
import { loadSchedules, scheduleWeek } from "../visualizers/schedules/load.service";
import { sharedFlows } from "./appliances";
import type { ContractReads } from "./contractFacts";
import { roleCount, type AccessReads } from "./accessFacts";
import { brandsAreRead, downloadLogo } from "./brandFacts";
import { ACCESS_KEYS, CONTRACT_KEYS, LIFECYCLE_KEYS, NOTIFICATION_KEYS, PROCESS_KEYS, REVIEW_KEYS, MANAGED_CLIENT_STATUS_KEY, MANAGED_CLIENTS_KEY, SAVIYNT_KEYS } from "./pack";
import { saviyntFacts } from "./saviyntFacts";
import type { ReviewReads } from "./reviewFacts";
import { tenantFacts, type TenantFacts } from "./tenantFacts";

const include = { client: { select: { id: true, name: true, logo: true } }, matrix: { select: { id: true, classification: true } } } as const;

type Stored = { content: string };
// Un contenu illisible doit se voir : le remplacer par un vide le ferait effacer au premier enregistrement.
const read = <T extends Stored>(row: T) => ({ ...row, content: specificationContentSchema.parse(JSON.parse(row.content)) });

export const listSpecifications = async () => (await prisma.specification.findMany({ include, orderBy: { client: { name: "asc" } } })).map(({ content: _c, ...row }) => row);

export async function getSpecification(id: string) {
  const row = await prisma.specification.findUnique({ where: { id }, include });
  if (!row) throw notFound("Specification");
  return read(row);
}

const flowKey = (source: string, destination: string, protocol: string, port: string) => JSON.stringify([source, destination, protocol, port]);

/**
 * Crée la spécification et, si la matrice du client pour cette classification est vide ou absente,
 * la remplit avec la proposition. Une matrice déjà renseignée n'est jamais réécrite : elle est
 * liée telle quelle (`matrixKept`), ses flux restent à confirmer.
 */
export async function createSpecification(input: z.infer<typeof createSpecificationSchema>) {
  if (!(await prisma.client.findUnique({ where: { id: input.clientId }, select: { id: true } }))) throw notFound("Client");
  if (await prisma.specification.findUnique({ where: { clientId: input.clientId }, select: { id: true } })) {
    throw new HttpError(409, "This client already has a specification", msg("specifications.errors.exists"));
  }
  return prisma.$transaction(async (tx) => {
    const key = { clientId: input.clientId, classification: input.classification };
    const existing = await tx.flowMatrix.findUnique({ where: { clientId_classification: key }, include: { _count: { select: { zones: true, systems: true } } } });
    const matrixKept = Boolean(existing && existing._count.zones + existing._count.systems > 0);
    const matrixId = existing?.id ?? (await tx.flowMatrix.create({ data: key })).id;
    const flows: typeof input.content.architecture.flows = {};
    if (!matrixKept) {
      await appliquerContenu(matrixId, input.matrix, tx);
      const points = new Map(input.matrix.connections.map((c, i) => [flowKey(c.source, c.destination, c.protocol, c.port), input.flowPoints[i]]));
      for (const c of await tx.connection.findMany({ where: { source: { matrixId } }, include: { source: true, destination: true } })) {
        const point = points.get(flowKey(c.source.name, c.destination.name, c.protocol, c.port));
        if (point) flows[c.id] = point;
      }
    }
    const content = { ...input.content, architecture: { ...input.content.architecture, flows } };
    const row = await tx.specification.create({ data: { clientId: input.clientId, matrixId, platform: input.platform, language: input.language, content: JSON.stringify(content) }, include });
    return { ...read(row), matrixKept };
  });
}

export async function updateSpecification(id: string, input: z.infer<typeof updateSpecificationSchema>) {
  const row = await prisma.specification.findUnique({ where: { id }, select: { clientId: true } });
  if (!row) throw notFound("Specification");
  if (input.matrixId && !(await prisma.flowMatrix.findFirst({ where: { id: input.matrixId, clientId: row.clientId }, select: { id: true } }))) {
    throw badRequest("This flow matrix belongs to another client");
  }
  return read(await prisma.specification.update({ where: { id }, data: { matrixId: input.matrixId, content: input.content && JSON.stringify(input.content) }, include }));
}

/**
 * Ajoute des appliances à un cluster : chacune est un système de la zone du cluster, avec les flux
 * que les autres ont en commun. Un cluster encore dessiné comme UN système (anciennes
 * spécifications) est remplacé par sa zone : ses flux, et leur état, passent à ses appliances.
 */
export async function addAppliances(id: string, clusterId: string, appliances: { name: string; ip: string }[]) {
  return prisma.$transaction(async (tx) => {
    const row = await tx.specification.findUnique({ where: { id }, include });
    if (!row) throw notFound("Specification");
    const content = specificationContentSchema.parse(JSON.parse(row.content));
    const cluster = content.architecture.clusters.find((c) => c.id === clusterId);
    if (!cluster) throw notFound("Cluster");
    if (!row.matrixId) throw badRequest("No flow matrix linked");
    const matrixId = row.matrixId;
    const systems = await tx.system.findMany({ where: { matrixId } });
    const existing = await tx.zone.findFirst({ where: { matrixId, name: cluster.name } });
    const box = existing ? undefined : systems.find((s) => s.name === cluster.name);
    const zone = existing ?? (await tx.zone.create({ data: { matrixId, name: cluster.name, color: "#7c3aed", parentId: box?.zoneId } }));
    const members = box ? [box.id] : systems.filter((s) => s.zoneId === zone.id).map((s) => s.id);
    const shared = sharedFlows(await tx.connection.findMany({ where: { source: { matrixId } }, orderBy: { createdAt: "asc" } }), members);
    const flows = { ...content.architecture.flows };
    const names = new Set(systems.map((s) => s.name));
    for (const a of appliances) {
      let name = a.name;
      // Une matrice se désigne par nom (Excel, modèles) : deux systèmes ne portent pas le même.
      for (let n = 2; names.has(name); n++) name = `${a.name} (${n})`;
      names.add(name);
      const system = await tx.system.create({ data: { matrixId, zoneId: zone.id, name, ip: a.ip || null } });
      for (const f of shared) {
        const [sourceId, destinationId] = f.outbound ? [system.id, f.systemId] : [f.systemId, system.id];
        const created = await tx.connection.create({ data: { sourceId, destinationId, protocol: f.protocol, port: f.port } });
        if (flows[f.from]) flows[created.id] = flows[f.from];
      }
    }
    if (box) {
      for (const f of shared) delete flows[f.from];
      await tx.system.delete({ where: { id: box.id } });
    }
    return read(await tx.specification.update({ where: { id }, data: { content: JSON.stringify({ ...content, architecture: { ...content.architecture, flows } }) }, include }));
  });
}

type Env = NonNullable<Awaited<ReturnType<typeof environmentOf>>>;
const environmentOf = (id: string) => prisma.environment.findUnique({ where: { id }, include: { solution: true } });

/** Origine du tenant ; vide si le format d'URL est libre : l'adresse reste à saisir. */
function tenantUrl(env: Env): { host: string; origin: string } {
  try {
    const { host, origin } = new URL(resolveTemplate(env.solution.formatUrlTenant, envUrlContext(env)));
    return { host, origin };
  } catch {
    return { host: "", origin: "" };
  }
}
/** Même lecture que l'agenda des planifications : ce qui y manque manque ici aussi, et se dit. */
async function readSchedules(environmentId: string, failed: Set<string>, key: string) {
  const agenda = await loadSchedules(environmentId).catch(() => null);
  if (!agenda) failed.add(key);
  for (const s of agenda?.statuses ?? []) if ((s.status !== "ok" && s.status !== "notRun") || s.failures?.length) failed.add(s.key);
  return agenda ? (scheduleWeek(environmentId, new Date().toISOString().slice(0, 10))?.items ?? []) : [];
}

/** Lecture seule d'un tenant Saviynt, par son API et par l'agenda des planifications. */
async function readSaviynt(env: Env): Promise<TenantFacts> {
  const failed = new Set<string>();
  const run = async (key: string, inputs: Record<string, unknown> = {}) => {
    const o = await runCapability(env.id, key, inputs).catch(() => null);
    // Saviynt répond aussi 200 pour une erreur, qu'il dit dans le corps.
    return o?.covered && !o.confirmationRequired && o.result.status === "ok" && !apiLevelError(o.result.rawBody) ? o.result : null;
  };
  const list = async (key: string) => {
    const result = await run(key);
    // Sans aucun champ de formulaire, Saviynt rend une réponse sans la liste.
    if (key === SAVIYNT_KEYS.dynamicAttributes && result?.rawBody && typeof result.rawBody === "object" && !("dynamicattributes" in result.rawBody)) return [];
    if (!result || !Array.isArray(result.extracted)) {
      failed.add(key);
      return null;
    }
    if (result.truncated || truncatedTotal(result.rawBody, result.extracted.length)) failed.add(key);
    return result.extracted as Record<string, unknown>[];
  };
  const [connections, systems, endpoints, technical, userUpdate, dynamicAttributes] = await Promise.all([list(SAVIYNT_KEYS.connections), list(SAVIYNT_KEYS.systems), list(SAVIYNT_KEYS.endpoints), list(SAVIYNT_KEYS.technical), list(SAVIYNT_KEYS.userUpdate), list(SAVIYNT_KEYS.dynamicAttributes)]);
  if (![connections, systems, endpoints, technical, userUpdate].some(Boolean)) throw new HttpError(502, "The tenant could not be read", msg("specifications.start.readFailed"));
  await mapBounded(connections ?? [], await getSupervisionConcurrency(), async (c) => {
    const detail = (await run(SAVIYNT_KEYS.connection, { name: c.connectionname }))?.extracted;
    if (detail && !Array.isArray(detail) && typeof detail === "object") c.raw = { ...(c.raw as object), ...((detail as Record<string, unknown>).raw as object) };
    else failed.add(SAVIYNT_KEYS.connection);
  });
  const schedules = await readSchedules(env.id, failed, "sav.jobSchedules.list");
  return saviyntFacts({ connections, systems, endpoints, technical, userUpdate, dynamicAttributes }, { classification: env.classification, tenantName: env.tenantName, host: tenantUrl(env).host, failed: [...failed] }, schedules);
}

/** Lecture seule d'un tenant : rien n'est écrit, ni sur le tenant ni en base. */
export async function readTenant(environmentId: string): Promise<TenantFacts> {
  const env = await environmentOf(environmentId);
  if (!env) throw notFound("Environment");
  if ((await detectPlatform(env.solutionId)) === "saviynt") return readSaviynt(env);
  if (env.solution.visualizer !== "isc-identity") throw badRequest("Not a SailPoint ISC environment", msg("specifications.errors.notIsc"));
  const failed = new Set<string>();
  // D'appoint : un client d'API n'a pas toujours ces droits, le brouillon se fait quand même et dit ce qui manque.
  const list = async (key: string, inputs: Record<string, unknown> = {}): Promise<Record<string, unknown>[]> => {
    const o = await runCapability(environmentId, key, inputs).catch(() => null);
    if (o?.covered && !o.confirmationRequired && o.result.status === "ok" && Array.isArray(o.result.extracted)) return o.result.extracted as Record<string, unknown>[];
    failed.add(key);
    return [];
  };
  const orNull = async (key: string) => {
    const rows = await list(key);
    return failed.has(key) ? null : rows;
  };
  const itemOrNull = async (key: string, inputs: Record<string, unknown> = {}) => {
    const o = await runCapability(environmentId, key, inputs).catch(() => null);
    if (o?.covered && !o.confirmationRequired && o.result.status === "ok" && o.result.extracted && !Array.isArray(o.result.extracted)) return o.result.extracted as Record<string, unknown>;
    failed.add(key);
    return null;
  };
  const readAccess = async (): Promise<AccessReads> => {
    const [sso, session, lockout, network, ids, levels] = await Promise.all([itemOrNull(ACCESS_KEYS.sso), itemOrNull(ACCESS_KEYS.session), itemOrNull(ACCESS_KEYS.lockout), itemOrNull(ACCESS_KEYS.network), orNull(ACCESS_KEYS.profiles), orNull(ACCESS_KEYS.levels)]);
    await mapBounded(ids ?? [], await getSupervisionConcurrency(), async (p) => {
      Object.assign(p, await itemOrNull(ACCESS_KEYS.profile, { id: p.id }));
    });
    // La liste ne donne pas toujours le nombre de personnes : ce qui manque se demande à part, par 50.
    const uncounted = (levels ?? []).filter((r) => r.id && roleCount(r) === null);
    for (let i = 0; i < uncounted.length; i += 50) {
      const counts = new Map((await list(ACCESS_KEYS.counts, { ids: JSON.stringify(uncounted.slice(i, i + 50).map((r) => r.id)) })).map((c) => [c.id, c.count]));
      for (const r of uncounted.slice(i, i + 50)) r.identityCount = counts.get(r.id) ?? null;
    }
    return { sso, session, lockout, network, profiles: ids, levels };
  };
  const readReviews = async (): Promise<ReviewReads> => {
    const [campaigns, subscriptions, searches, policies] = await Promise.all([orNull(REVIEW_KEYS.campaigns), orNull(REVIEW_KEYS.subscriptions), orNull(REVIEW_KEYS.searches), orNull(REVIEW_KEYS.policies)]);
    await mapBounded((policies ?? []).filter((p) => p.id && p.scheduled === true), await getSupervisionConcurrency(), async (p) => {
      p.plan = await itemOrNull(REVIEW_KEYS.policySchedule, { id: p.id });
    });
    return { campaigns, subscriptions, searches, policies };
  };
  const [reviews, access, raw, appliances, roles, workflows, templates, defaults, preferences, brandings, launchers, forms, requestable, groups, config, settings] = await Promise.all([readReviews(), readAccess(), loadIscModel(environmentId), list(MANAGED_CLIENTS_KEY), list(LIFECYCLE_KEYS.roles), list(LIFECYCLE_KEYS.workflows), orNull(NOTIFICATION_KEYS.templates), orNull(NOTIFICATION_KEYS.defaults), orNull(NOTIFICATION_KEYS.preferences), orNull(NOTIFICATION_KEYS.brandings), orNull(PROCESS_KEYS.launchers), orNull(PROCESS_KEYS.forms), orNull(PROCESS_KEYS.accessProfiles), orNull(PROCESS_KEYS.groups), itemOrNull(PROCESS_KEYS.config), itemOrNull(PROCESS_KEYS.settings)]);
  // L'adresse interne d'une appliance n'est que dans son état ; à défaut, celle de la liste reste.
  await mapBounded(appliances, await getSupervisionConcurrency(), async (a) => {
    const o = a.id ? await runCapability(environmentId, MANAGED_CLIENT_STATUS_KEY, { id: String(a.id), type: String(a.type || "VA") }).catch(() => null) : null;
    if (o?.covered && !o.confirmationRequired && o.result.status === "ok" && o.result.extracted && !Array.isArray(o.result.extracted)) Object.assign(a, o.result.extracted);
    else if (!a.ipAddress) failed.add(MANAGED_CLIENT_STATUS_KEY);
  });
  const reads: ContractReads = { correlation: {}, nativeChange: {}, accessProfiles: null };
  const profiles = await runCapability(environmentId, CONTRACT_KEYS.accessProfiles, {}).catch(() => null);
  if (profiles?.covered && !profiles.confirmationRequired && profiles.result.status === "ok" && Array.isArray(profiles.result.extracted)) {
    reads.accessProfiles = profiles.result.extracted as Record<string, unknown>[];
    if (profiles.result.truncated) failed.add(CONTRACT_KEYS.accessProfiles);
  } else failed.add(CONTRACT_KEYS.accessProfiles);
  await mapBounded(
    raw.data.sources.flatMap((s) => (s.id ? (["correlation", "nativeChange"] as const).map((part) => ({ part, id: String(s.id) })) : [])),
    await getSupervisionConcurrency(),
    async ({ part, id }) => {
      const o = await runCapability(environmentId, CONTRACT_KEYS[part], { sourceId: id }).catch(() => null);
      if (o?.covered && !o.confirmationRequired && o.result.status === "ok" && o.result.extracted && !Array.isArray(o.result.extracted)) reads[part][id] = o.result.extracted as Record<string, unknown>;
      else failed.add(CONTRACT_KEYS[part]);
    }
  );
  const states: Record<string, Record<string, unknown>[]> = {};
  await mapBounded(raw.data.identityProfiles, await getSupervisionConcurrency(), async (p) => {
    const id = String(p.id ?? "");
    if (id) states[id] = await list(LIFECYCLE_KEYS.states, { identityProfileId: id });
  });
  const NEEDED = ["isc.sources.list", "isc.identityProfiles.list", "isc.identityAttributes.list", "isc.transforms.list", "isc.sources.schemas", "isc.provisioningPolicies.list", "isc.attributeSync.get"];
  for (const s of raw.statuses) if (NEEDED.includes(s.key) && s.status !== "ok") failed.add(s.key);
  const schedules = await readSchedules(environmentId, failed, "isc.sources.schedules");
  const { host, origin: tenant } = tenantUrl(env);
  if (!brandsAreRead(brandings)) failed.add(NOTIFICATION_KEYS.brandings);
  const logos: Record<string, string> = {};
  const addresses = [...new Set((brandings ?? []).flatMap((b) => [b.standardLogoURL, b.darkStandardLogoURL]))].filter((a): a is string => typeof a === "string" && Boolean(a.trim())).map((a) => a.trim());
  await mapBounded(addresses, await getSupervisionConcurrency(), async (a) => {
    logos[a] = await downloadLogo(a, tenant);
  });
  return tenantFacts(
    raw.data,
    { classification: env.classification, tenantName: env.tenantName, host, failed: [...failed] },
    appliances,
    { states, roles, workflows },
    schedules,
    reads,
    { templates, defaults, preferences, brandings },
    { launchers, forms, accessProfiles: requestable, groups, config, settings },
    access,
    logos,
    reviews
  );
}
