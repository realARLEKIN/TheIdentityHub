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
    const systemes = await prisma.systeme.findMany({
      where: typeof matrixId === "string" ? { matrixId } : undefined,
      orderBy: { nom: "asc" },
      include: { zone: true },
    });
    res.json(systemes);
  })
);

systemesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const data = createSystemeSchema.parse(req.body);
    await assertZoneBelongsToMatrix(data.zoneId, data.matrixId);
    const systeme = await prisma.systeme.create({ data, include: { zone: true } });
    res.status(201).json(systeme);
  })
);

systemesRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const data = updateSystemeSchema.parse(req.body);
    const existing = await prisma.systeme.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound("Système");
    if (data.zoneId !== undefined) await assertZoneBelongsToMatrix(data.zoneId, existing.matrixId);
    const systeme = await prisma.systeme.update({ where: { id: req.params.id }, data, include: { zone: true } });
    res.json(systeme);
  })
);

systemesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.systeme.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
