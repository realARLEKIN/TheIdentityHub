import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler";
import { exportSelectionSchema, importApplySchema, importPreviewSchema } from "../schemas/exportImport.schema";
import { buildExportPackage, previewImportPackage, applyImportPackage } from "../services/exportImport/package.service";
import { recordInstalled } from "../services/packs/registry.service";
import { badRequest } from "../lib/httpError";

export const exportImportRouter = Router();

exportImportRouter.post(
  "/export",
  asyncHandler(async (req, res) => {
    const selection = exportSelectionSchema.parse(req.body);
    const pkg = await buildExportPackage(selection);
    res.json(pkg);
  })
);

exportImportRouter.post(
  "/import/preview",
  asyncHandler(async (req, res) => {
    const { package: pkg } = importPreviewSchema.parse(req.body);
    const preview = await previewImportPackage(pkg);
    res.json(preview);
  })
);

exportImportRouter.post(
  "/import/apply",
  asyncHandler(async (req, res) => {
    const { package: pkg, decisions, pack } = importApplySchema.parse(req.body);
    // Un pack ne porte jamais les données d'un client (voir pack.schema.ts).
    if (pack && (pkg.clients.length || pkg.environnements.length)) throw badRequest("Un pack ne contient ni client ni environnement");
    const result = await applyImportPackage(pkg, decisions);
    if (pack) await recordInstalled(pack);
    res.json(result);
  })
);
