import type { z } from "zod";
import { prisma } from "../../lib/prisma";
import { HttpError, badRequest, notFound } from "../../lib/httpError";
import { msg } from "../../lib/i18nMessage";
import { specificationContentSchema, type createSpecificationSchema, type updateSpecificationSchema } from "../../schemas/specification.schema";
import { runCapability } from "../apiCatalog/capabilityResolver.service";
import { appliquerContenu } from "../flowMatrix/content.service";
import { envUrlContext, resolveTemplate } from "../template";
import { loadIscModel } from "../visualizers/isc/load.service";
import { MANAGED_CLIENTS_KEY } from "./pack";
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

/** Lecture seule d'un tenant ISC : rien n'est écrit, ni sur le tenant ni en base. */
export async function readTenant(environmentId: string): Promise<TenantFacts> {
  const env = await prisma.environment.findUnique({ where: { id: environmentId }, include: { solution: true } });
  if (!env) throw notFound("Environment");
  if (env.solution.visualizer !== "isc-identity") throw badRequest("Not a SailPoint ISC environment", msg("specifications.errors.notIsc"));
  const [raw, appliances] = await Promise.all([
    loadIscModel(environmentId),
    // D'appoint : beaucoup de clients d'API n'ont pas ce droit, le brouillon se fait quand même.
    runCapability(environmentId, MANAGED_CLIENTS_KEY, {}).catch(() => null),
  ]);
  const read = appliances?.covered && !appliances.confirmationRequired && appliances.result.status === "ok" && Array.isArray(appliances.result.extracted);
  const NEEDED = ["isc.sources.list", "isc.identityProfiles.list", "isc.identityAttributes.list", "isc.transforms.list"];
  const failed = raw.statuses.filter((s) => NEEDED.includes(s.key) && s.status !== "ok").map((s) => s.key);
  let host = "";
  try {
    host = new URL(resolveTemplate(env.solution.formatUrlTenant, envUrlContext(env))).host;
  } catch {
    /* format d'URL libre : l'adresse reste à saisir */
  }
  return tenantFacts(
    raw.data,
    { classification: env.classification, tenantName: env.tenantName, host, failed: read ? failed : [...failed, MANAGED_CLIENTS_KEY] },
    read ? (appliances.result.extracted as Record<string, unknown>[]) : []
  );
}
