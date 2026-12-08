import { Router } from "express";
import multer from "multer";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { createFlowMatrixSchema, updateFlowMatrixSchema } from "../schemas/flowMatrix.schema";
import { badRequest, notFound } from "../lib/httpError";
import { applyTemplateSchema } from "../schemas/flowMatrixTemplate.schema";
import { buildFlowMatrixXlsx, importFlowMatrixFromBuffer } from "../services/flowMatrix/excel.service";
import { appliquerContenu, parseContenu } from "../services/flowMatrix/content.service";

export const flowMatricesRouter = Router();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

flowMatricesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { clientId } = req.query;
    const matrices = await prisma.flowMatrix.findMany({
      where: typeof clientId === "string" ? { clientId } : undefined,
      orderBy: { classification: "asc" },
      include: { _count: { select: { zones: true, systemes: true } } },
    });
    res.json(matrices);
  })
);

flowMatricesRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const matrix = await prisma.flowMatrix.findUnique({
      where: { id: req.params.id },
      include: { client: true },
    });
    if (!matrix) throw notFound("Matrice de flux");
    res.json(matrix);
  })
);

flowMatricesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const data = createFlowMatrixSchema.parse(req.body);
    const matrix = await prisma.flowMatrix.create({
      data,
      include: { _count: { select: { zones: true, systemes: true } } },
    });
    res.status(201).json(matrix);
  })
);

flowMatricesRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const data = updateFlowMatrixSchema.parse(req.body);
    const matrix = await prisma.flowMatrix.update({ where: { id: req.params.id }, data });
    res.json(matrix);
  })
);

// Suppression réelle : zones/systèmes (et leurs connexions) partent en cascade — même
// philosophie que les autres objets de matrice, librement ajoutés/retirés.
flowMatricesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.flowMatrix.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);

/**
 * Applique un modèle à une matrice : REMPLACEMENT INTÉGRAL de son contenu.
 *
 * Même sémantique que l'import Excel, et pour la même raison : un modèle décrit une
 * architecture complète, la fusionner avec l'existante produirait un mélange que personne
 * n'a décrit. L'écran prévient avant d'appeler quand la matrice n'est pas vide.
 */
flowMatricesRouter.post(
  "/:id/apply-template",
  asyncHandler(async (req, res) => {
    const { templateId } = applyTemplateSchema.parse(req.body);
    const matrix = await prisma.flowMatrix.findUnique({ where: { id: req.params.id } });
    if (!matrix) throw notFound("Matrice de flux");
    const template = await prisma.flowMatrixTemplate.findUnique({ where: { id: templateId } });
    if (!template) throw notFound("Modèle de matrice de flux");

    const result = await appliquerContenu(matrix.id, parseContenu(template.contenu));
    res.json(result);
  })
);

flowMatricesRouter.get(
  "/:id/export",
  asyncHandler(async (req, res) => {
    const matrix = await prisma.flowMatrix.findUnique({ where: { id: req.params.id }, include: { client: true } });
    if (!matrix) throw notFound("Matrice de flux");
    const xlsx = await buildFlowMatrixXlsx(matrix.id);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="flow-matrix-${encodeURIComponent(matrix.client.nom)}-${encodeURIComponent(matrix.classification)}.xlsx"`
    );
    res.end(xlsx);
  })
);

flowMatricesRouter.post(
  "/:id/import",
  upload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest("Fichier manquant");
    const matrix = await prisma.flowMatrix.findUnique({ where: { id: req.params.id } });
    if (!matrix) throw notFound("Matrice de flux");
    const result = await importFlowMatrixFromBuffer(matrix.id, req.file.buffer);
    res.json(result);
  })
);
