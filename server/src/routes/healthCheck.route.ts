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
  nomTenant: string;
  actif: boolean;
  demoTenant: boolean;
  client: { id: string; nom: string } | null;
  solution: { id: string; nom: string; formatUrlApi: string; authMethod: { definition: string } } | null;
  credential: { valeurs: string } | null;
};

export type HealthReport = {
  environnementId: string;
  clientId: string | null;
  clientNom: string | null;
  solutionNom: string | null;
  classification: string;
  nomTenant: string;
  result: HealthResult;
};

/** `messageKey` est une clé i18n résolue côté client (cf. lib/i18nMessage.ts). */
function configError(environnement: EnvWithRelations, messageKey: string): HealthReport {
  const message = msg(messageKey);
  return {
    environnementId: environnement.id,
    clientId: environnement.client?.id ?? null,
    clientNom: environnement.client?.nom ?? null,
    solutionNom: environnement.solution?.nom ?? null,
    classification: environnement.classification,
    nomTenant: environnement.nomTenant,
    result: { status: "error", durationMs: 0, message, steps: [{ label: message, ok: false }] },
  };
}

async function checkOne(environnement: EnvWithRelations): Promise<HealthReport> {
  if (!environnement.solution) return configError(environnement, "healthCheck.configError.noSolution");
  if (!environnement.actif) return configError(environnement, "healthCheck.configError.disabled");
  if (!environnement.credential) return configError(environnement, "healthCheck.configError.noCredential");
  let credentials: Record<string, string>;
  try {
    credentials = decryptCredentials(environnement.credential.valeurs);
  } catch {
    // MASTER_KEY changée ou donnée corrompue : cet environnement échoue, les autres sont vérifiés.
    return configError(environnement, "healthCheck.configError.undecryptable");
  }

  // L'orchestration (URL, sonde, exécution) est partagée avec le test « Créer et tester »
  // du formulaire d'environnement — voir healthCheckTarget.service.ts.
  const result = await runCheckForTarget({
    solution: environnement.solution,
    nomTenant: environnement.nomTenant,
    demoTenant: environnement.demoTenant,
    credentials,
    tokenCacheKey: environnement.id,
  });

  return {
    environnementId: environnement.id,
    clientId: environnement.client?.id ?? null,
    clientNom: environnement.client?.nom ?? null,
    solutionNom: environnement.solution.nom,
    classification: environnement.classification,
    nomTenant: environnement.nomTenant,
    result,
  };
}

healthCheckRouter.post(
  "/environnements/:id/healthcheck",
  asyncHandler(async (req, res) => {
    const environnement = (await prisma.environnement.findUnique({
      where: { id: req.params.id },
      include: envInclude,
    })) as EnvWithRelations | null;
    if (!environnement) throw notFound("Environnement");
    res.json(await checkOne(environnement));
  })
);

healthCheckRouter.post(
  "/healthcheck",
  asyncHandler(async (req, res) => {
    const { clientId } = req.query;
    const environnements = (await prisma.environnement.findMany({
      where: { actif: true, ...(typeof clientId === "string" ? { clientId } : {}) },
      include: envInclude,
      orderBy: [{ client: { nom: "asc" } }, { classification: "asc" }],
    })) as EnvWithRelations[];

    // Séquentiel : évite d'ouvrir une rafale de connexions et garde des logs ordonnés.
    const reports: HealthReport[] = [];
    for (const environnement of environnements) {
      reports.push(await checkOne(environnement));
    }
    res.json(reports);
  })
);
