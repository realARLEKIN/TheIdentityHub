import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { badRequest } from "../lib/httpError";
import { createZoneSchema, updateZoneSchema } from "../schemas/zone.schema";

export const zonesRouter = Router();

/**
 * Refuse un rattachement qui ferait boucler la hiérarchie : une zone ne peut pas être sa propre
 * ancêtre, directement ou par une chaîne de parents.
 *
 * Sans ce garde-fou, l'affichage (qui descend l'arbre) et la mise en page du diagramme
 * tourneraient indéfiniment — un cycle ne se voit pas dans les données, seulement à l'usage.
 * La remontée est bornée par le nombre de zones de la matrice : même une base déjà abîmée ne
 * peut pas bloquer la requête.
 */
async function refuserCycle(zoneId: string, parentId: string | null | undefined) {
  if (!parentId) return;
  if (parentId === zoneId) throw badRequest("Une zone ne peut pas être sa propre zone parente");

  const parent = await prisma.zone.findUnique({ where: { id: parentId }, select: { matrixId: true } });
  if (!parent) throw badRequest("Zone parente inconnue");

  const total = await prisma.zone.count({ where: { matrixId: parent.matrixId } });
  let courant: string | null = parentId;
  for (let pas = 0; courant && pas <= total; pas += 1) {
    if (courant === zoneId) throw badRequest("Ce rattachement créerait une boucle entre zones");
    const zone: { parentId: string | null } | null = await prisma.zone.findUnique({
      where: { id: courant },
      select: { parentId: true },
    });
    courant = zone?.parentId ?? null;
  }
}

zonesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { matrixId } = req.query;
    const zones = await prisma.zone.findMany({
      where: typeof matrixId === "string" ? { matrixId } : undefined,
      orderBy: { name: "asc" },
    });
    res.json(zones);
  })
);

zonesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const data = createZoneSchema.parse(req.body);
    // À la création, la zone n'existe pas encore : seule l'existence de la parente est à vérifier.
    if (data.parentId) {
      const parent = await prisma.zone.findUnique({ where: { id: data.parentId } });
      if (!parent || parent.matrixId !== data.matrixId) throw badRequest("Zone parente inconnue pour cette matrice");
    }
    const zone = await prisma.zone.create({ data: { ...data, parentId: data.parentId ?? null } });
    res.status(201).json(zone);
  })
);

zonesRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const data = updateZoneSchema.parse(req.body);
    if (data.parentId !== undefined) await refuserCycle(req.params.id, data.parentId);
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
