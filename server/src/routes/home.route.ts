import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";

/**
 * Page d'accueil : décomptes des objets, en UN appel.
 *
 * Une transaction de `count` plutôt que le chargement de chaque liste côté écran : l'accueil
 * n'a besoin que des nombres, et charger toutes les requêtes ou tous les widgets de la base
 * pour les compter coûterait autant de réseau que d'ouvrir chaque menu.
 */
export const homeRouter = Router();

homeRouter.get(
  "/summary",
  asyncHandler(async (_req, res) => {
    const [
      clients,
      environnements,
      environnementsActifs,
      solutions,
      authMethods,
      apiRequests,
      apiSequences,
      capabilities,
      dashboards,
      widgets,
      procedures,
      flowMatrices,
      flowMatrixTemplates,
      bulkScenarios,
    ] = await prisma.$transaction([
      prisma.client.count(),
      prisma.environnement.count(),
      prisma.environnement.count({ where: { actif: true } }),
      prisma.solution.count(),
      prisma.authMethod.count(),
      prisma.apiRequest.count(),
      prisma.apiSequence.count(),
      prisma.apiCapability.count(),
      prisma.dashboard.count(),
      prisma.dashboardWidget.count(),
      prisma.procedure.count(),
      prisma.flowMatrix.count(),
      prisma.flowMatrixTemplate.count(),
      prisma.bulkScenario.count(),
    ]);

    res.json({
      clients,
      environnements,
      environnementsActifs,
      solutions,
      authMethods,
      apiRequests,
      apiSequences,
      capabilities,
      dashboards,
      widgets,
      procedures,
      flowMatrices,
      flowMatrixTemplates,
      bulkScenarios,
    });
  })
);
