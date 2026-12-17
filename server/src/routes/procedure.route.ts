import { Router } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { badRequest, notFound } from "../lib/httpError";
import { createProcedureSchema, updateProcedureSchema } from "../schemas/procedure.schema";
import { nomDeCopie } from "../lib/copyName";
import { duplicateSchema } from "../schemas/duplicate.schema";

export const procedureRouter = Router();

type ProcedureRow = {
  id: string;
  solutionId: string;
  name: string;
  content: string;
  tags: string;
  createdAt: Date;
  updatedAt: Date;
};

/** Les tags sont stockés en JSON (convention SQLite du projet) et exposés en tableau. */
export function parseTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === "string") : [];
  } catch {
    // Une ligne corrompue ne doit pas rendre toute la liste illisible : on la montre sans tags.
    return [];
  }
}

function toApi(row: ProcedureRow & { solution?: { name: string } | null }) {
  const { tags, ...rest } = row;
  return { ...rest, tags: parseTags(tags) };
}

/** Le couple (solution, nom) est unique : le signaler explicitement plutôt qu'en 500. */
function conflitNom(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    throw badRequest("A procedure with this name already exists for this solution");
  }
  throw err;
}

procedureRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { solutionId, tag } = req.query;
    const rows = await prisma.procedure.findMany({
      where: typeof solutionId === "string" && solutionId ? { solutionId } : undefined,
      orderBy: [{ name: "asc" }],
      include: { solution: { select: { name: true } } },
    });

    // Le filtrage par tag se fait en mémoire : SQLite ne sait pas interroger un JSON
    // stocké en TEXT, et le volume (des procédures rédigées à la main) le permet.
    const filtrees = typeof tag === "string" && tag ? rows.filter((r) => parseTags(r.tags).includes(tag)) : rows;

    res.json(filtrees.map(toApi));
  })
);

/** Vocabulaire de tags réellement utilisé — alimente l'autocomplétion à la saisie. */
procedureRouter.get(
  "/tags",
  asyncHandler(async (_req, res) => {
    const rows = await prisma.procedure.findMany({ select: { tags: true } });
    const compte = new Map<string, { tag: string; count: number }>();
    for (const row of rows) {
      for (const tag of parseTags(row.tags)) {
        // Regroupement insensible à la casse, en gardant la première graphie rencontrée.
        const key = tag.toLocaleLowerCase();
        const existant = compte.get(key);
        if (existant) existant.count++;
        else compte.set(key, { tag, count: 1 });
      }
    }
    res.json([...compte.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)));
  })
);

procedureRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const row = await prisma.procedure.findUnique({
      where: { id: req.params.id },
      include: { solution: { select: { name: true } } },
    });
    if (!row) throw notFound("Procedure");
    res.json(toApi(row));
  })
);

procedureRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const data = createProcedureSchema.parse(req.body);
    const solution = await prisma.solution.findUnique({ where: { id: data.solutionId } });
    if (!solution) throw badRequest("Solution not found");

    try {
      const row = await prisma.procedure.create({
        data: { ...data, tags: JSON.stringify(data.tags) },
        include: { solution: { select: { name: true } } },
      });
      res.status(201).json(toApi(row));
    } catch (err) {
      conflitNom(err);
    }
  })
);

procedureRouter.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const data = updateProcedureSchema.parse(req.body);
    const existant = await prisma.procedure.findUnique({ where: { id: req.params.id } });
    if (!existant) throw notFound("Procedure");

    if (data.solutionId) {
      const solution = await prisma.solution.findUnique({ where: { id: data.solutionId } });
      if (!solution) throw badRequest("Solution not found");
    }

    try {
      const row = await prisma.procedure.update({
        where: { id: req.params.id },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.content !== undefined ? { content: data.content } : {}),
          ...(data.solutionId !== undefined ? { solutionId: data.solutionId } : {}),
          ...(data.tags !== undefined ? { tags: JSON.stringify(data.tags) } : {}),
        },
        include: { solution: { select: { name: true } } },
      });
      res.json(toApi(row));
    } catch (err) {
      conflitNom(err);
    }
  })
);

procedureRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const existant = await prisma.procedure.findUnique({ where: { id: req.params.id } });
    if (!existant) throw notFound("Procedure");
    await prisma.procedure.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);

/** Duplication d'une procédure : même solution, même corps Markdown, mêmes tags. */
procedureRouter.post(
  "/:id/duplicate",
  asyncHandler(async (req, res) => {
    const { suffix } = duplicateSchema.parse(req.body ?? {});
    const source = await prisma.procedure.findUnique({ where: { id: req.params.id } });
    if (!source) throw notFound("Procedure");

    const name = await nomDeCopie(source.name, suffix, async (candidat) =>
      Boolean(await prisma.procedure.findFirst({ where: { solutionId: source.solutionId, name: candidat } }))
    );
    const copie = await prisma.procedure.create({
      data: { solutionId: source.solutionId, name, content: source.content, tags: source.tags },
      include: { solution: { select: { name: true } } },
    });
    res.status(201).json(toApi(copie));
  })
);
