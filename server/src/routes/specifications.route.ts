import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { addAppliancesSchema, createSpecificationSchema, updateSpecificationSchema } from "../schemas/specification.schema";
import { addAppliances, createSpecification, getSpecification, listSpecifications, readTenant, updateSpecification } from "../services/specifications/specifications.service";

export const specificationsRouter = Router();

specificationsRouter.get("/", asyncHandler(async (_req, res) => void res.json(await listSpecifications())));

specificationsRouter.post("/", asyncHandler(async (req, res) => void res.status(201).json(await createSpecification(createSpecificationSchema.parse(req.body)))));

specificationsRouter.post(
  "/read-tenant",
  asyncHandler(async (req, res) => {
    const { environmentId } = z.object({ environmentId: z.string().trim().min(1) }).parse(req.body);
    res.json(await readTenant(environmentId));
  })
);

specificationsRouter.get("/:id", asyncHandler(async (req, res) => void res.json(await getSpecification(req.params.id))));

specificationsRouter.patch("/:id", asyncHandler(async (req, res) => void res.json(await updateSpecification(req.params.id, updateSpecificationSchema.parse(req.body)))));

specificationsRouter.post(
  "/:id/clusters/:clusterId/appliances",
  asyncHandler(async (req, res) => void res.status(201).json(await addAppliances(req.params.id, req.params.clusterId, addAppliancesSchema.parse(req.body).appliances)))
);

// La matrice de flux reste au client : seule la spécification est supprimée.
specificationsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.specification.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
