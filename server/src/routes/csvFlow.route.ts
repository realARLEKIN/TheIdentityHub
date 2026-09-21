import { Router } from "express";

import { toCsv } from "../lib/csv";
import { nomDeCopie } from "../lib/copyName";
import { badRequest, notFound } from "../lib/httpError";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { duplicateSchema } from "../schemas/duplicate.schema";
import {
  createCsvFlowSchema,
  csvFlowStepSchema,
  reorderCsvFlowsSchema,
  runCsvFlowSchema,
  updateCsvFlowSchema,
  validateCsvFlowSchema,
  type CsvFlowStep,
} from "../schemas/csvFlow.schema";
import { planFlow } from "../services/csvFlow/plan.service";
import { cancelRun, getRun, runRows, startCsvFlowRun, subscribe } from "../services/csvFlow/runner.service";
import { z } from "zod";

export const csvFlowRouter = Router();

function parseSteps(raw: string): CsvFlowStep[] {
  return z.array(csvFlowStepSchema).parse(JSON.parse(raw));
}

function toApi(flow: { steps: string; [k: string]: unknown }) {
  return { ...flow, steps: parseSteps(flow.steps) };
}

async function chargerFlux(id: string) {
  const flow = await prisma.csvFlow.findUnique({ where: { id } });
  if (!flow) throw notFound("Flux CSV");
  return flow;
}

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------

csvFlowRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { solutionId } = req.query;
    const flows = await prisma.csvFlow.findMany({
      where: typeof solutionId === "string" ? { solutionId } : undefined,
      orderBy: [{ ordre: "asc" }, { nom: "asc" }],
    });
    res.json(flows.map(toApi));
  })
);

csvFlowRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    res.json(toApi(await chargerFlux(req.params.id)));
  })
);

csvFlowRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const data = createCsvFlowSchema.parse(req.body);
    const solution = await prisma.solution.findUnique({ where: { id: data.solutionId } });
    if (!solution) throw badRequest("Solution inconnue");

    const flow = await prisma.csvFlow.create({
      data: {
        solutionId: data.solutionId,
        nom: data.nom,
        description: data.description ?? null,
        steps: JSON.stringify(data.steps),
      },
    });
    res.status(201).json(toApi(flow));
  })
);

csvFlowRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const data = updateCsvFlowSchema.parse(req.body);
    const flow = await prisma.csvFlow.update({
      where: { id: req.params.id },
      data: {
        ...(data.nom !== undefined ? { nom: data.nom } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.steps !== undefined ? { steps: JSON.stringify(data.steps) } : {}),
      },
    });
    res.json(toApi(flow));
  })
);

csvFlowRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.csvFlow.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);

csvFlowRouter.post(
  "/:id/duplicate",
  asyncHandler(async (req, res) => {
    const { suffixe } = duplicateSchema.parse(req.body ?? {});
    const source = await chargerFlux(req.params.id);
    const nom = await nomDeCopie(
      source.nom,
      suffixe,
      async (candidat) =>
        (await prisma.csvFlow.count({ where: { solutionId: source.solutionId, nom: candidat } })) > 0
    );
    const copie = await prisma.csvFlow.create({
      data: {
        solutionId: source.solutionId,
        nom,
        description: source.description,
        steps: source.steps,
        ordre: source.ordre,
      },
    });
    res.status(201).json(toApi(copie));
  })
);

csvFlowRouter.post(
  "/reorder",
  asyncHandler(async (req, res) => {
    const { items } = reorderCsvFlowsSchema.parse(req.body);
    await prisma.$transaction(
      items.map((item, index) => prisma.csvFlow.update({ where: { id: item.id }, data: { ordre: index } }))
    );
    res.status(204).send();
  })
);

// ---------------------------------------------------------------------------
// Validation : ce flux peut-il tourner avec ces colonnes ?
// ---------------------------------------------------------------------------

csvFlowRouter.post(
  "/validate",
  asyncHandler(async (req, res) => {
    const data = validateCsvFlowSchema.parse(req.body);
    const flow = await chargerFlux(data.flowId);
    res.json(await planFlow({ solutionId: flow.solutionId, steps: parseSteps(flow.steps) }, data.columns));
  })
);

// ---------------------------------------------------------------------------
// Exécution
// ---------------------------------------------------------------------------

csvFlowRouter.post(
  "/run",
  asyncHandler(async (req, res) => {
    const data = runCsvFlowSchema.parse(req.body);
    const flow = await chargerFlux(data.flowId);
    const steps = parseSteps(flow.steps);

    const lignes = data.pilotRows ? data.rows.slice(0, data.pilotRows) : data.rows;
    const colonnes = [...new Set(lignes.flatMap((r) => Object.keys(r)))];
    const plan = await planFlow({ solutionId: flow.solutionId, steps }, colonnes);

    // Un paramètre obligatoire non alimenté, ou une cible introuvable : rien ne part.
    if (!plan.runnable) {
      return res.status(400).json({
        error: "Le fichier ne couvre pas les paramètres obligatoires de ce flux",
        plan,
      });
    }

    // Portillon de confirmation : UNE validation pour tout le lot, annonçant les méthodes
    // engagées et le nombre de lignes. La simulation n'envoie rien : elle n'en demande pas.
    if (!data.simulate && plan.confirmationRequired && !data.confirmed) {
      return res.status(428).json({
        confirmationRequired: true,
        methods: plan.methods,
        rows: lignes.length,
        environnements: data.environnementIds.length,
      });
    }

    for (const environnementId of data.environnementIds) {
      const environnement = await prisma.environnement.findUnique({ where: { id: environnementId } });
      if (!environnement || environnement.solutionId !== flow.solutionId) {
        throw badRequest("Environnement inconnu pour la solution de ce flux");
      }
    }

    const runId = await startCsvFlowRun({
      flow: { solutionId: flow.solutionId, nom: flow.nom, steps },
      plan,
      rows: lignes,
      environnementIds: data.environnementIds,
      simulate: data.simulate,
      stopAfterConsecutiveErrors: data.stopAfterConsecutiveErrors ?? null,
    });

    res.status(202).json({ runId });
  })
);

csvFlowRouter.get(
  "/runs/:runId",
  asyncHandler(async (req, res) => {
    const run = getRun(req.params.runId);
    if (!run) throw notFound("Exécution");
    res.json(run.progress);
  })
);

/**
 * Progression en direct (flux d'événements serveur).
 *
 * Un run peut durer plusieurs minutes : le client s'abonne et reçoit chaque avancée, au lieu
 * d'interroger le serveur en boucle. Le battement régulier évite qu'un intermédiaire ferme une
 * connexion jugée inactive.
 */
csvFlowRouter.get("/runs/:runId/events", (req, res) => {
  const run = getRun(req.params.runId);
  if (!run) {
    res.status(404).json({ error: "Exécution introuvable" });
    return;
  }

  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
    "x-accel-buffering": "no",
  });

  const envoyer = (progress: unknown) => res.write(`data: ${JSON.stringify(progress)}\n\n`);
  const desabonner = subscribe(req.params.runId, envoyer);
  const battement = setInterval(() => res.write(": ping\n\n"), 20000);

  req.on("close", () => {
    clearInterval(battement);
    desabonner();
    res.end();
  });
});

csvFlowRouter.post(
  "/runs/:runId/cancel",
  asyncHandler(async (req, res) => {
    if (!cancelRun(req.params.runId)) throw badRequest("Exécution déjà terminée");
    res.status(204).send();
  })
);

/**
 * Lignes d'un run, en JSON — ce que l'écran affiche.
 *
 * Plafonné : un lot de 5 000 lignes n'a pas à traverser le réseau pour un aperçu, et le
 * téléchargement CSV reste, lui, exhaustif.
 */
const MAX_LIGNES_JSON = 200;

csvFlowRouter.get(
  "/runs/:runId/rows",
  asyncHandler(async (req, res) => {
    const seulementEchecs = req.query.failuresOnly === "true";
    const rows = runRows(req.params.runId, seulementEchecs);
    if (!rows) throw notFound("Exécution");
    res.json({ total: rows.length, rows: rows.slice(0, MAX_LIGNES_JSON) });
  })
);

/** Résultat complet ou lignes en échec, au format CSV — la reprise passe par ce fichier. */
csvFlowRouter.get(
  "/runs/:runId/:fichier(results|failures).csv",
  asyncHandler(async (req, res) => {
    const seulementEchecs = req.params.fichier === "failures";
    const rows = runRows(req.params.runId, seulementEchecs);
    if (!rows) throw notFound("Exécution");

    const colonnesSource = [...new Set(rows.flatMap((r) => Object.keys(r.source)))];
    const colonnesSortie = seulementEchecs ? [] : [...new Set(rows.flatMap((r) => Object.keys(r.outputs)))];
    const colonnes = [
      "__ligne",
      "__environnement",
      "__statut",
      ...colonnesSource,
      ...colonnesSortie,
      ...(seulementEchecs ? ["__etape", "__erreur"] : []),
    ];

    const lignes = rows.map((r) => ({
      __ligne: r.row,
      __environnement: r.environnementId,
      __statut: r.ok ? "ok" : "erreur",
      ...r.source,
      ...r.outputs,
      __etape: r.failure?.stepLabel ?? "",
      __erreur: r.failure?.message ?? "",
    }));

    res.setHeader("content-type", "text/csv; charset=utf-8");
    res.setHeader("content-disposition", `attachment; filename="${req.params.fichier}.csv"`);
    res.send(toCsv(lignes, colonnes));
  })
);
