import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { createSystemeSchema, updateSystemeSchema } from "../schemas/systeme.schema";
import { badRequest, notFound } from "../lib/httpError";

export const systemesRouter = Router();

async function assertZoneBelongsToMatrix(zoneId: string | null | undefined, matrixId: string) {
  if (!zoneId) return;
  const zone = await prisma.zone.findUnique({ where: { id: zoneId } });
  if (!zone || zone.matrixId !== matrixId) throw badRequest("Zone inconnue pour cette matrice");
}

systemesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { matrixId } = req.query;
    const systems = await prisma.system.findMany({
      where: typeof matrixId === "string" ? { matrixId } : undefined,
      orderBy: { name: "asc" },
      include: { zone: true },
    });
    res.json(systems);
  })
);

systemesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const data = createSystemeSchema.parse(req.body);
    await assertZoneBelongsToMatrix(data.zoneId, data.matrixId);
    const system = await prisma.system.create({ data, include: { zone: true } });
    res.status(201).json(system);
  })
);

systemesRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const data = updateSystemeSchema.parse(req.body);
    const existing = await prisma.system.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound("Système");
    if (data.zoneId !== undefined) await assertZoneBelongsToMatrix(data.zoneId, existing.matrixId);
    const system = await prisma.system.update({ where: { id: req.params.id }, data, include: { zone: true } });
    res.json(system);
  })
);

systemesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.system.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
