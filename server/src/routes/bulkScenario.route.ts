import { Router } from "express";
import { z } from "zod";

import { toCsv } from "../lib/csv";
import { nomDeCopie } from "../lib/copyName";
import { badRequest, notFound } from "../lib/httpError";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { duplicateSchema } from "../schemas/duplicate.schema";
import {
  bulkStepSchema,
  createBulkScenarioSchema,
  planBulkScenarioSchema,
  reorderBulkScenariosSchema,
  runBulkScenarioSchema,
  updateBulkScenarioSchema,
  type BulkStep,
} from "../schemas/bulkScenario.schema";
import {
  disponibilitePourClient,
  planScenario,
  type EnvironnementDuLot,
} from "../services/bulk/plan.service";
import { cancelRun, getRun, runRows, startBulkRun, subscribe } from "../services/bulk/runner.service";

/**
 * Opérations en masse : les SCÉNARIOS (ce qui se conçoit et se conserve) et les RUNS (ce qui
 * ne vit qu'en mémoire, le temps d'un lot).
 */
export const bulkScenarioRouter = Router();

function parseSteps(raw: string): BulkStep[] {
  return z.array(bulkStepSchema).parse(JSON.parse(raw));
}

function toApi(scenario: { steps: string; [k: string]: unknown }) {
  return { ...scenario, steps: parseSteps(scenario.steps) };
}

async function chargerScenario(id: string) {
  const scenario = await prisma.bulkScenario.findUnique({ where: { id } });
  if (!scenario) throw notFound("Scénario");
  return scenario;
}

/** Environnements d'un lot, enrichis de la solution qu'ils apportent. */
async function environnementsDuLot(ids: string[]): Promise<EnvironnementDuLot[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.environment.findMany({
    where: { id: { in: ids } },
    include: { solution: { select: { name: true } }, client: { select: { name: true } } },
  });
  return rows.map((e) => ({
    id: e.id,
    solutionId: e.solutionId,
    solutionName: e.solution?.name ?? e.solutionId,
    clientName: e.client?.name ?? null,
    classification: e.classification,
    tenantName: e.tenantName,
  }));
}

/**
 * Un lot retient AU PLUS un environnement par solution : c'est lui qui décide quelle étape
 * s'exécute où. Deux tenants d'une même solution dans le même lot rendraient ce choix ambigu —
 * rejouer le même fichier sur un autre tenant est un second lancement, volontairement explicite.
 */
function refuserDoublonsDeSolution(environments: EnvironnementDuLot[]) {
  const vues = new Map<string, string>();
  for (const env of environments) {
    const precedent = vues.get(env.solutionId);
    if (precedent) {
      throw badRequest(
        `Deux environnements de la solution « ${env.solutionName} » sont sélectionnés : n'en gardez qu'un par lot.`
      );
    }
    vues.set(env.solutionId, env.id);
  }
}

// ---------------------------------------------------------------------------
// Scénarios — CRUD
// ---------------------------------------------------------------------------

/**
 * Liste des scénarios. Avec `clientId`, chacun est annoté de ce qui l'empêche de tourner chez
 * ce client : l'écran d'exécution ne propose alors que ce qui est réellement exécutable.
 */
bulkScenarioRouter.get(
  "/scenarios",
  asyncHandler(async (req, res) => {
    const scenarios = await prisma.bulkScenario.findMany({ orderBy: [{ position: "asc" }, { name: "asc" }] });
    const { clientId } = req.query;

    if (typeof clientId !== "string" || !clientId) {
      res.json(scenarios.map(toApi));
      return;
    }

    const environments = await prisma.environment.findMany({
      where: { clientId, active: true },
      include: { solution: { select: { id: true, name: true } } },
    });
    const solutionsDuClient = [
      ...new Map(environments.map((e) => [e.solutionId, { id: e.solutionId, name: e.solution?.name ?? e.solutionId }])).values(),
    ];

    const annotes = [];
    for (const scenario of scenarios) {
      const steps = parseSteps(scenario.steps);
      annotes.push({ ...toApi(scenario), availability: await disponibilitePourClient(steps, solutionsDuClient) });
    }
    res.json(annotes);
  })
);

bulkScenarioRouter.get(
  "/scenarios/:id",
  asyncHandler(async (req, res) => {
    res.json(toApi(await chargerScenario(req.params.id)));
  })
);

bulkScenarioRouter.post(
  "/scenarios",
  asyncHandler(async (req, res) => {
    const data = createBulkScenarioSchema.parse(req.body);
    const scenario = await prisma.bulkScenario.create({
      data: {
        name: data.name,
        description: data.description ?? null,
        steps: JSON.stringify(data.steps),
      },
    });
    res.status(201).json(toApi(scenario));
  })
);

bulkScenarioRouter.patch(
  "/scenarios/:id",
  asyncHandler(async (req, res) => {
    const data = updateBulkScenarioSchema.parse(req.body);
    const scenario = await prisma.bulkScenario.update({
      where: { id: req.params.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.steps !== undefined ? { steps: JSON.stringify(data.steps) } : {}),
      },
    });
    res.json(toApi(scenario));
  })
);

bulkScenarioRouter.delete(
  "/scenarios/:id",
  asyncHandler(async (req, res) => {
    await prisma.bulkScenario.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);

bulkScenarioRouter.post(
  "/scenarios/:id/duplicate",
  asyncHandler(async (req, res) => {
    const { suffix } = duplicateSchema.parse(req.body ?? {});
    const source = await chargerScenario(req.params.id);
    const name = await nomDeCopie(
      source.name,
      suffix,
      async (candidat) => (await prisma.bulkScenario.count({ where: { name: candidat } })) > 0
    );
    const copie = await prisma.bulkScenario.create({
      data: { name, description: source.description, steps: source.steps, position: source.position },
    });
    res.status(201).json(toApi(copie));
  })
);

bulkScenarioRouter.post(
  "/scenarios/reorder",
  asyncHandler(async (req, res) => {
    const { items } = reorderBulkScenariosSchema.parse(req.body);
    await prisma.$transaction(
      items.map((item, index) => prisma.bulkScenario.update({ where: { id: item.id }, data: { position: index } }))
    );
    res.status(204).send();
  })
);

// ---------------------------------------------------------------------------
// Plan : que va-t-il se passer, et qu'est-ce qui manque ?
// ---------------------------------------------------------------------------

/**
 * Sert deux moments de l'écran avec la même réponse : l'aperçu des étapes (environnements
 * choisis, pas encore de fichier) et la validation des en-têtes (fichier déposé).
 */
bulkScenarioRouter.post(
  "/plan",
  asyncHandler(async (req, res) => {
    const data = planBulkScenarioSchema.parse(req.body);
    const scenario = await chargerScenario(data.scenarioId);
    const environments = await environnementsDuLot(data.environmentIds);
    refuserDoublonsDeSolution(environments);
    res.json(await planScenario(parseSteps(scenario.steps), environments, data.columns));
  })
);

// ---------------------------------------------------------------------------
// Exécution
// ---------------------------------------------------------------------------

bulkScenarioRouter.post(
  "/run",
  asyncHandler(async (req, res) => {
    const data = runBulkScenarioSchema.parse(req.body);
    const scenario = await chargerScenario(data.scenarioId);
    const steps = parseSteps(scenario.steps);

    const environments = await environnementsDuLot(data.environmentIds);
    if (environments.length !== data.environmentIds.length) throw badRequest("Environnement inconnu");
    refuserDoublonsDeSolution(environments);

    /*
     * Sans fichier, le lot est UNE exécution sur une ligne vide : le moteur reste le même, une
     * ligne étant simplement l'unité d'exécution. Le passage pilote n'a alors pas d'objet. Un
     * scénario qui lit des colonnes est refusé par le plan juste en dessous (aucun en-tête).
     */
    const sansFichier = data.rows.length === 0;
    const lignes = sansFichier ? [{}] : data.pilotRows ? data.rows.slice(0, data.pilotRows) : data.rows;
    const colonnes = [...new Set(lignes.flatMap((r) => Object.keys(r)))];
    const plan = await planScenario(steps, environments, colonnes);

    // Une étape non résolue ou un paramètre obligatoire non alimenté : rien ne part.
    if (!plan.runnable) {
      return res.status(400).json({ error: "Ce lot ne peut pas être lancé en l'état", plan });
    }

    // Portillon de confirmation : UNE validation pour tout le lot, annonçant les méthodes
    // engagées et le nombre de lignes. La simulation n'envoie rien : elle n'en demande pas.
    if (!data.simulate && plan.confirmationRequired && !data.confirmed) {
      return res.status(428).json({
        confirmationRequired: true,
        methods: plan.methods,
        rows: lignes.length,
        environments: environments.map((e) => ({
          id: e.id,
          solutionName: e.solutionName,
          classification: e.classification,
          tenantName: e.tenantName,
        })),
      });
    }

    const runId = await startBulkRun({
      scenario: { name: scenario.name, steps },
      plan,
      rows: lignes,
      simulate: data.simulate,
      stopAfterConsecutiveErrors: data.stopAfterConsecutiveErrors ?? null,
      files: data.files,
    });

    res.status(202).json({ runId });
  })
);

bulkScenarioRouter.get(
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
 * Un lot peut durer plusieurs minutes : le client s'abonne et reçoit chaque avancée, au lieu
 * d'interroger le serveur en boucle. Le battement régulier évite qu'un intermédiaire ferme une
 * connexion jugée inactive.
 */
bulkScenarioRouter.get("/runs/:runId/events", (req, res) => {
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

bulkScenarioRouter.post(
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

bulkScenarioRouter.get(
  "/runs/:runId/rows",
  asyncHandler(async (req, res) => {
    const rows = runRows(req.params.runId, req.query.failuresOnly === "true");
    if (!rows) throw notFound("Exécution");
    res.json({ total: rows.length, rows: rows.slice(0, MAX_LIGNES_JSON) });
  })
);

/** Résultat complet ou lignes en échec, au format CSV — la reprise passe par ce fichier. */
bulkScenarioRouter.get(
  "/runs/:runId/:fichier(results|failures).csv",
  asyncHandler(async (req, res) => {
    const seulementEchecs = req.params.fichier === "failures";
    const rows = runRows(req.params.runId, seulementEchecs);
    if (!rows) throw notFound("Exécution");

    const colonnesSource = [...new Set(rows.flatMap((r) => Object.keys(r.source)))];
    const colonnesSortie = seulementEchecs ? [] : [...new Set(rows.flatMap((r) => Object.keys(r.outputs)))];
    const colonnes = [
      "__ligne",
      "__status",
      ...colonnesSource,
      ...colonnesSortie,
      ...(seulementEchecs ? ["__etape", "__solution", "__erreur"] : []),
    ];

    const lignes = rows.map((r) => ({
      __ligne: r.row,
      __statut: r.ok ? "ok" : "error",
      ...r.source,
      ...r.outputs,
      __etape: r.failure?.stepLabel ?? "",
      __solution: r.failure?.solutionName ?? "",
      __erreur: r.failure?.message ?? "",
    }));

    res.setHeader("content-type", "text/csv; charset=utf-8");
    res.setHeader("content-disposition", `attachment; filename="${req.params.fichier}.csv"`);
    res.send(toCsv(lignes, colonnes));
  })
);
