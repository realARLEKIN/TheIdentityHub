import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../middleware/asyncHandler";
import { installKit, kitStatus } from "../services/kits/kits.service";

/** Kits de plateforme : une Solution prête à l'emploi (authentification, appels, packs) en une action. */
export const kitsRouter = Router();

kitsRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    res.json(await kitStatus());
  })
);

kitsRouter.post(
  "/:key/install",
  asyncHandler(async (req, res) => {
    const body = z.object({ solutionId: z.string().trim().min(1).optional(), refresh: z.boolean().default(false) }).parse(req.body ?? {});
    res.json(await installKit(req.params.key, body));
  })
);
