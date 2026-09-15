import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { createZoneSchema, updateZoneSchema } from "../schemas/zone.schema";

export const zonesRouter = Router();

zonesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { matrixId } = req.query;
    const zones = await prisma.zone.findMany({
      where: typeof matrixId === "string" ? { matrixId } : undefined,
      orderBy: { nom: "asc" },
    });
    res.json(zones);
  })
);

zonesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const data = createZoneSchema.parse(req.body);
    const zone = await prisma.zone.create({ data });
    res.status(201).json(zone);
  })
);

zonesRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const data = updateZoneSchema.parse(req.body);
    const zone = await prisma.zone.update({ where: { id: req.params.id }, data });
    res.json(zone);
  })
);

zonesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.zone.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
