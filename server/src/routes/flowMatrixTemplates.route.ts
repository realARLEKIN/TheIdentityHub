import { Router } from "express";
import multer from "multer";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { badRequest, notFound } from "../lib/httpError";
import {
  CONTENU_VIDE,
  createFlowMatrixTemplateSchema,
  updateFlowMatrixTemplateSchema,
} from "../schemas/flowMatrixTemplate.schema";
import { contenuDepuisMatrice, parseContenu, serialiseContenu } from "../services/flowMatrix/content.service";
import { buildXlsxFromContenu, contenuDepuisXlsx } from "../services/flowMatrix/excel.service";
import { nomDeCopie } from "../lib/copyName";
import { duplicateSchema } from "../schemas/duplicate.schema";

export const flowMatrixTemplatesRouter = Router();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

/** Le contenu voyage en OBJET vers le client, jamais en chaîne JSON à reparser côté écran. */
function toDto(row: { id: string; name: string; description: string | null; content: string; createdAt: Date; updatedAt: Date }) {
  const content = parseContenu(row.content);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    content,
    // Décomptes servis par l'API : la liste les affiche sans avoir à parcourir le contenu.
    counts: {
      zones: content.zones.length,
      systems: content.systems.length,
      connections: content.connections.length,
    },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function conflitNom(name: string) {
  return badRequest(`Un modèle nommé « ${name} » existe déjà`);
}

flowMatrixTemplatesRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const rows = await prisma.flowMatrixTemplate.findMany({ orderBy: { name: "asc" } });
    res.json(rows.map(toDto));
  })
);

flowMatrixTemplatesRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const row = await prisma.flowMatrixTemplate.findUnique({ where: { id: req.params.id } });
    if (!row) throw notFound("Modèle de matrice de flux");
    res.json(toDto(row));
  })
);

flowMatrixTemplatesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { name, description, content, fromMatrixId } = createFlowMatrixTemplateSchema.parse(req.body);

    // « Définir comme modèle » depuis une matrice : on capture son contenu au moment du clic.
    // C'est un INSTANTANÉ, sans lien vivant — la matrice peut ensuite évoluer librement.
    let contenuFinal = content ?? CONTENU_VIDE;
    if (fromMatrixId) {
      const matrix = await prisma.flowMatrix.findUnique({ where: { id: fromMatrixId } });
      if (!matrix) throw notFound("Matrice de flux");
      contenuFinal = await contenuDepuisMatrice(fromMatrixId);
    }

    const existe = await prisma.flowMatrixTemplate.findUnique({ where: { name } });
    if (existe) throw conflitNom(name);

    const row = await prisma.flowMatrixTemplate.create({
      data: { name, description, content: serialiseContenu(contenuFinal) },
    });
    res.status(201).json(toDto(row));
  })
);

/**
 * Duplication d'un modèle : contenu (zones, systèmes, connexions) recopié à l'identique. Le nom
 * d'un modèle est unique dans toute l'application, d'où la recherche d'un nom libre.
 */
flowMatrixTemplatesRouter.post(
  "/:id/duplicate",
  asyncHandler(async (req, res) => {
    const { suffix } = duplicateSchema.parse(req.body ?? {});
    const source = await prisma.flowMatrixTemplate.findUnique({ where: { id: req.params.id } });
    if (!source) throw notFound("Modèle de matrice de flux");

    const name = await nomDeCopie(source.name, suffix, async (candidat) =>
      Boolean(await prisma.flowMatrixTemplate.findUnique({ where: { name: candidat } }))
    );
    const copie = await prisma.flowMatrixTemplate.create({
      data: { name, description: source.description, content: source.content },
    });
    res.status(201).json(toDto(copie));
  })
);

flowMatrixTemplatesRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const { name, description, content } = updateFlowMatrixTemplateSchema.parse(req.body);

    const existant = await prisma.flowMatrixTemplate.findUnique({ where: { id: req.params.id } });
    if (!existant) throw notFound("Modèle de matrice de flux");

    if (name && name !== existant.name) {
      const collision = await prisma.flowMatrixTemplate.findUnique({ where: { name } });
      if (collision) throw conflitNom(name);
    }

    const row = await prisma.flowMatrixTemplate.update({
      where: { id: req.params.id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(content !== undefined ? { content: serialiseContenu(content) } : {}),
      },
    });
    res.json(toDto(row));
  })
);

/*
 * Excel, exactement comme pour une matrice de client : même classeur à trois feuilles, mêmes
 * références par nom, même service. Un modèle EST un contenu de matrice — il n'y avait aucune
 * raison que le format ne serve que d'un côté, et l'aller-retour Excel est souvent le moyen le
 * plus rapide de saisir une architecture type un peu fournie.
 */
flowMatrixTemplatesRouter.get(
  "/:id/export",
  asyncHandler(async (req, res) => {
    const row = await prisma.flowMatrixTemplate.findUnique({ where: { id: req.params.id } });
    if (!row) throw notFound("Modèle de matrice de flux");
    const xlsx = await buildXlsxFromContenu(parseContenu(row.content));
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="flow-matrix-template-${encodeURIComponent(row.name)}.xlsx"`);
    res.end(xlsx);
  })
);

/** Remplacement INTÉGRAL du contenu, comme l'import d'une matrice : le fichier fait foi. */
flowMatrixTemplatesRouter.post(
  "/:id/import",
  upload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest("Fichier manquant");
    const existant = await prisma.flowMatrixTemplate.findUnique({ where: { id: req.params.id } });
    if (!existant) throw notFound("Modèle de matrice de flux");

    const content = await contenuDepuisXlsx(req.file.buffer);
    const row = await prisma.flowMatrixTemplate.update({
      where: { id: req.params.id },
      data: { content: serialiseContenu(content) },
    });
    res.json(toDto(row));
  })
);

flowMatrixTemplatesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const existant = await prisma.flowMatrixTemplate.findUnique({ where: { id: req.params.id } });
    if (!existant) throw notFound("Modèle de matrice de flux");
    // Suppression franche : un modèle n'est référencé par rien. Les matrices déjà créées à
    // partir de lui en sont des copies indépendantes, elles ne bougent pas.
    await prisma.flowMatrixTemplate.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
