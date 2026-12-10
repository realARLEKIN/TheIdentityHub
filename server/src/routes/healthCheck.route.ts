import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { notFound } from "../lib/httpError";
import { decryptCredentials } from "../services/credential.service";
import { type HealthResult } from "../services/healthCheck.service";
import { runCheckForTarget } from "../services/healthCheckTarget.service";
import { msg } from "../lib/i18nMessage";

export const healthCheckRouter = Router();

const envInclude = { client: true, solution: { include: { authMethod: true } }, credential: true } as const;

type EnvWithRelations = {
  id: string;
  classification: string;
  tenantName: string;
  active: boolean;
  demoTenant: boolean;
  client: { id: string; name: string } | null;
  solution: { id: string; name: string; formatUrlApi: string; authMethod: { definition: string } } | null;
  credential: { values: string } | null;
};

export type HealthReport = {
  environmentId: string;
  clientId: string | null;
  clientName: string | null;
  solutionName: string | null;
  classification: string;
  tenantName: string;
  result: HealthResult;
};

/** `messageKey` est une clé i18n résolue côté client (cf. lib/i18nMessage.ts). */
function configError(environment: EnvWithRelations, messageKey: string): HealthReport {
  const message = msg(messageKey);
  return {
    environmentId: environment.id,
    clientId: environment.client?.id ?? null,
    clientName: environment.client?.name ?? null,
    solutionName: environment.solution?.name ?? null,
    classification: environment.classification,
    tenantName: environment.tenantName,
    result: { status: "error", durationMs: 0, message, steps: [{ label: message, ok: false }] },
  };
}

async function checkOne(environment: EnvWithRelations): Promise<HealthReport> {
  if (!environment.solution) return configError(environment, "healthCheck.configError.noSolution");
  if (!environment.active) return configError(environment, "healthCheck.configError.disabled");
  if (!environment.credential) return configError(environment, "healthCheck.configError.noCredential");
  let credentials: Record<string, string>;
  try {
    credentials = decryptCredentials(environment.credential.values);
  } catch {
    // MASTER_KEY changée ou donnée corrompue : cet environnement échoue, les autres sont vérifiés.
    return configError(environment, "healthCheck.configError.undecryptable");
  }

  // L'orchestration (URL, sonde, exécution) est partagée avec le test « Créer et tester »
  // du formulaire d'environnement — voir healthCheckTarget.service.ts.
  const result = await runCheckForTarget({
    solution: environment.solution,
    tenantName: environment.tenantName,
    demoTenant: environment.demoTenant,
    credentials,
    tokenCacheKey: environment.id,
  });

  return {
    environmentId: environment.id,
    clientId: environment.client?.id ?? null,
    clientName: environment.client?.name ?? null,
    solutionName: environment.solution.name,
    classification: environment.classification,
    tenantName: environment.tenantName,
    result,
  };
}

healthCheckRouter.post(
  "/environments/:id/healthcheck",
  asyncHandler(async (req, res) => {
    const environment = (await prisma.environment.findUnique({
      where: { id: req.params.id },
      include: envInclude,
    })) as EnvWithRelations | null;
    if (!environment) throw notFound("Environnement");
    res.json(await checkOne(environment));
  })
);

healthCheckRouter.post(
  "/healthcheck",
  asyncHandler(async (req, res) => {
    const { clientId } = req.query;
    const environments = (await prisma.environment.findMany({
      where: { active: true, ...(typeof clientId === "string" ? { clientId } : {}) },
      include: envInclude,
      orderBy: [{ client: { name: "asc" } }, { classification: "asc" }],
    })) as EnvWithRelations[];

    // Séquentiel : évite d'ouvrir une rafale de connexions et garde des logs ordonnés.
    const reports: HealthReport[] = [];
    for (const environment of environments) {
      reports.push(await checkOne(environment));
    }
    res.json(reports);
  })
);
