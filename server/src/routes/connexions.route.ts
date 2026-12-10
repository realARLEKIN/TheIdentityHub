import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { createConnexionSchema, updateConnexionSchema } from "../schemas/connexion.schema";
import { badRequest, notFound } from "../lib/httpError";

export const connexionsRouter = Router();

async function assertSameMatrix(sourceId: string, destinationId: string) {
  const [source, destination] = await Promise.all([
    prisma.system.findUnique({ where: { id: sourceId } }),
    prisma.system.findUnique({ where: { id: destinationId } }),
  ]);
  if (!source || !destination) throw badRequest("Système source ou destination inconnu");
  if (source.matrixId !== destination.matrixId) {
    throw badRequest("La source et la destination doivent appartenir à la même matrice");
  }
}

connexionsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { matrixId } = req.query;
    const connections = await prisma.connection.findMany({
      where: typeof matrixId === "string" ? { source: { matrixId } } : undefined,
      orderBy: { createdAt: "asc" },
      include: { source: true, destination: true },
    });
    res.json(connections);
  })
);

connexionsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const data = createConnexionSchema.parse(req.body);
    await assertSameMatrix(data.sourceId, data.destinationId);
    const connection = await prisma.connection.create({ data, include: { source: true, destination: true } });
    res.status(201).json(connection);
  })
);

connexionsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const data = updateConnexionSchema.parse(req.body);
    const existing = await prisma.connection.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound("Connexion");

    const sourceId = data.sourceId ?? existing.sourceId;
    const destinationId = data.destinationId ?? existing.destinationId;
    if (sourceId === destinationId) throw badRequest("La source et la destination doivent être différentes");
    if (data.sourceId !== undefined || data.destinationId !== undefined) {
      await assertSameMatrix(sourceId, destinationId);
    }

    const connection = await prisma.connection.update({
      where: { id: req.params.id },
      data,
      include: { source: true, destination: true },
    });
    res.json(connection);
  })
);

connexionsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.connection.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
