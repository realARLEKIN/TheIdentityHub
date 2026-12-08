import { clearAllCachedTokens } from "../services/tokenCache";
import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { createAuthMethodSchema, updateAuthMethodSchema } from "../schemas/authMethod.schema";
import { notFound } from "../lib/httpError";
import { duplicateSchema } from "../schemas/duplicate.schema";
import { dupliquerAuthMethod } from "../services/authMethodDuplicate.service";

export const authMethodsRouter = Router();

function toApi(authMethod: { definition: string; [k: string]: unknown }) {
  return { ...authMethod, definition: JSON.parse(authMethod.definition) };
}

authMethodsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const authMethods = await prisma.authMethod.findMany({
      orderBy: { nom: "asc" },
      include: { _count: { select: { solutions: true } } },
    });
    res.json(authMethods.map(toApi));
  })
);

authMethodsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const authMethod = await prisma.authMethod.findUnique({ where: { id: req.params.id } });
    if (!authMethod) throw notFound("Méthode d'authentification");
    res.json(toApi(authMethod));
  })
);

authMethodsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const data = createAuthMethodSchema.parse(req.body);
    const authMethod = await prisma.authMethod.create({
      data: { nom: data.nom, definition: JSON.stringify(data.definition) },
    });
    res.status(201).json(toApi(authMethod));
  })
);

authMethodsRouter.post(
  "/:id/duplicate",
  asyncHandler(async (req, res) => {
    const { suffixe } = duplicateSchema.parse(req.body ?? {});
    const copie = await dupliquerAuthMethod(prisma, req.params.id, suffixe);
    res.status(201).json(toApi(copie));
  })
);

authMethodsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const data = updateAuthMethodSchema.parse(req.body);
    const authMethod = await prisma.authMethod.update({
      where: { id: req.params.id },
      data: {
        ...(data.nom !== undefined ? { nom: data.nom } : {}),
        ...(data.definition !== undefined ? { definition: JSON.stringify(data.definition) } : {}),
      },
    });
    // Requête de jeton ou injection changée : tout jeton obtenu avec l'ancienne définition est écarté.
    clearAllCachedTokens();
    res.json(toApi(authMethod));
  })
);

// Suppression avec dépendants explicites (même contrat que DELETE /api/clients/:id).
// La cascade est à deux niveaux : les Solutions qui utilisent la méthode, puis les
// Environnements de ces Solutions — le détail des deux est renvoyé pour décision éclairée.
authMethodsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const authMethod = await prisma.authMethod.findUnique({
      where: { id: req.params.id },
      include: { solutions: { select: { id: true } } },
    });
    if (!authMethod) throw notFound("Méthode d'authentification");

    const solutionIds = authMethod.solutions.map((s) => s.id);
    const environnements =
      solutionIds.length > 0
        ? await prisma.environnement.count({ where: { solutionId: { in: solutionIds } } })
        : 0;
    const dependents = { solutions: solutionIds.length, environnements };

    if ((dependents.solutions > 0 || dependents.environnements > 0) && req.query.cascade !== "true") {
      return res.status(409).json({
        error: "Des solutions utilisent cette méthode d'authentification",
        dependents,
      });
    }

    await prisma.$transaction(async (tx) => {
      if (solutionIds.length > 0) {
        await tx.environnement.deleteMany({ where: { solutionId: { in: solutionIds } } });
        await tx.solution.deleteMany({ where: { id: { in: solutionIds } } });
      }
      await tx.authMethod.delete({ where: { id: authMethod.id } });
    });
    res.status(204).send();
  })
);
