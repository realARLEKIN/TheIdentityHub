import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { createClientSchema, updateClientSchema } from "../schemas/client.schema";
import { notFound } from "../lib/httpError";

export const clientsRouter = Router();

clientsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const clients = await prisma.client.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { environments: true } } },
    });
    res.json(clients);
  })
);

clientsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const client = await prisma.client.findUnique({
      where: { id: req.params.id },
      include: { environments: { include: { solution: true } } },
    });
    if (!client) throw notFound("Client");
    res.json(client);
  })
);

clientsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const data = createClientSchema.parse(req.body);
    const client = await prisma.client.create({ data });
    res.status(201).json(client);
  })
);

clientsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const data = updateClientSchema.parse(req.body);
    const client = await prisma.client.update({ where: { id: req.params.id }, data });
    res.json(client);
  })
);

// Suppression avec dépendants explicites : sans ?cascade=true, la présence de dépendants
// renvoie 409 avec leur détail — l'appelant choisit alors, en connaissance de cause,
// de rappeler avec cascade. Rien n'est jamais détruit silencieusement.
clientsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const client = await prisma.client.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { environments: true, flowMatrices: true } }, specification: { select: { id: true } } },
    });
    if (!client) throw notFound("Client");

    const dependents = {
      environments: client._count.environments,
      flowMatrices: client._count.flowMatrices,
      specifications: client.specification ? 1 : 0,
    };
    const hasDependents = Object.values(dependents).some((n) => n > 0);

    if (hasDependents && req.query.cascade !== "true") {
      return res.status(409).json({
        error: "Objects depend on this client",
        dependents,
      });
    }

    await prisma.$transaction(async (tx) => {
      // Environnements : FK Restrict vers client — suppression explicite (les credentials suivent en cascade).
      await tx.environment.deleteMany({ where: { clientId: client.id } });
      // Matrices de flux et spécification : FK Cascade — zones/systèmes/connexions suivent automatiquement.
      await tx.client.delete({ where: { id: client.id } });
    });
    res.status(204).send();
  })
);
