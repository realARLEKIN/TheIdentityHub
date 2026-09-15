import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler";
import { exportSelectionSchema, importApplySchema, importPreviewSchema } from "../schemas/exportImport.schema";
import { buildExportPackage, previewImportPackage, applyImportPackage } from "../services/exportImport/package.service";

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
    const { package: pkg, decisions } = importApplySchema.parse(req.body);
    const result = await applyImportPackage(pkg, decisions);
    res.json(result);
  })
);
