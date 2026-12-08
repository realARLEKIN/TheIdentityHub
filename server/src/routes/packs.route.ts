import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler";
import { getRegistryPack, listRegistry } from "../services/packs/registry.service";

/** Registre de packs (marché) : liste et pack vérifié. L'installation passe par l'import. */
export const packsRouter = Router();

packsRouter.get(
  "/registry",
  asyncHandler(async (_req, res) => {
    res.json(await listRegistry());
  })
);

packsRouter.get(
  "/registry/:key",
  asyncHandler(async (req, res) => {
    res.json(await getRegistryPack(req.params.key));
  })
);
