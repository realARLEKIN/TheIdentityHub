import { clearAllCachedTokens } from "../services/tokenCache";
import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { createSolutionSchema, duplicateSolutionSchema, updateSolutionSchema } from "../schemas/solution.schema";
import { badRequest, notFound } from "../lib/httpError";
import { dupliquerSolution } from "../services/solutionDuplicate.service";
import { aDesDependants, compterDependantsSolutions } from "../services/solutionDependents";

export const solutionsRouter = Router();

function toApi(solution: { authMethod?: { definition: string; [k: string]: unknown } | null; [k: string]: unknown }) {
  const { authMethod, ...rest } = solution;
  return {
    ...rest,
    authMethod: authMethod ? { ...authMethod, definition: JSON.parse(authMethod.definition) } : undefined,
  };
}

solutionsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const solutions = await prisma.solution.findMany({ orderBy: { name: "asc" }, include: { authMethod: true } });
    res.json(solutions.map(toApi));
  })
);

solutionsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const solution = await prisma.solution.findUnique({
      where: { id: req.params.id },
      include: { authMethod: true },
    });
    if (!solution) throw notFound("Solution");
    res.json(toApi(solution));
  })
);

solutionsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const data = createSolutionSchema.parse(req.body);

    const authMethod = await prisma.authMethod.findUnique({ where: { id: data.authMethodId } });
    if (!authMethod) throw badRequest("Méthode d'authentification inconnue");

    const solution = await prisma.solution.create({ data, include: { authMethod: true } });
    res.status(201).json(toApi(solution));
  })
);

/** Copie d'une Solution et de tout ce qui la décrit — jamais ses environnements (voir le service). */
solutionsRouter.post(
  "/:id/duplicate",
  asyncHandler(async (req, res) => {
    const { suffix, authMethod } = duplicateSolutionSchema.parse(req.body ?? {});
    const issue = await dupliquerSolution({ sourceId: req.params.id, suffix, methodeAuth: authMethod });
    const solution = await prisma.solution.findUnique({ where: { id: issue.solutionId }, include: { authMethod: true } });
    res.status(201).json({ solution: toApi(solution!), authMethodDuplicated: issue.authMethodDuplicated, copied: issue.copied });
  })
);

solutionsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const data = updateSolutionSchema.parse(req.body);

    if (data.authMethodId !== undefined) {
      const authMethod = await prisma.authMethod.findUnique({ where: { id: data.authMethodId } });
      if (!authMethod) throw badRequest("Méthode d'authentification inconnue");
    }

    const solution = await prisma.solution.update({
      where: { id: req.params.id },
      data,
      include: { authMethod: true },
    });
    // URL d'API ou méthode d'authentification changée : les jetons de ses environnements ne valent plus.
    clearAllCachedTokens();
    res.json(toApi(solution));
  })
);

// Suppression avec dépendants explicites (même contrat que DELETE /api/clients/:id) :
// 409 + détail sans ?cascade=true, suppression transactionnelle avec.
solutionsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const solution = await prisma.solution.findUnique({ where: { id: req.params.id } });
    if (!solution) throw notFound("Solution");

    const dependents = await compterDependantsSolutions([solution.id]);

    if (aDesDependants(dependents) && req.query.cascade !== "true") {
      return res.status(409).json({
        error: "Des environnements ou un catalogue dépendent de cette solution",
        dependents,
      });
    }

    await prisma.$transaction(async (tx) => {
      await tx.environment.deleteMany({ where: { solutionId: solution.id } });
      await tx.solution.delete({ where: { id: solution.id } });
    });
    res.status(204).send();
  })
);
