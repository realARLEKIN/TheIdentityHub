import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { badRequest, notFound } from "../lib/httpError";
import {
  createDashboardSchema,
  reorderDashboardsSchema,
  runDashboardSchema,
  runSupervisionSchema,
  updateDashboardSchema,
} from "../schemas/dashboard.schema";
import { resolveWidgetIds, runDashboards, type DashboardWidgetRow } from "../services/dashboard/dashboard.service";
import { loadEnvironnementExecutionContext } from "../services/apiCatalog/executor.service";
import { nomDeCopie } from "../lib/copyName";
import { duplicateSchema } from "../schemas/duplicate.schema";

export const dashboardRouter = Router();

type DashboardRow = {
  id: string;
  solutionId: string;
  name: string;
  description: string | null;
  widgetIds: string;
  position: number;
  createdAt: Date;
  updatedAt: Date;
};

/** `widgetIds` est stocké en JSON (SQLite sans type Json) mais exposé en tableau ordonné. */
function toApi(dashboard: DashboardRow) {
  const { widgetIds, ...rest } = dashboard;
  return { ...rest, widgetIds: JSON.parse(widgetIds) as string[] };
}

/** Charge, dans l'ordre, les widgets runtime attachés à un ensemble de dashboards. */
async function loadWidgetsForDashboards(
  dashboards: DashboardRow[]
): Promise<{ id: string; name: string; widgets: ReturnType<typeof resolveWidgetIds> }[]> {
  const solutionIds = [...new Set(dashboards.map((d) => d.solutionId))];
  const rows = (await prisma.dashboardWidget.findMany({
    where: { solutionId: { in: solutionIds } },
  })) as DashboardWidgetRow[];
  return dashboards.map((d) => ({
    id: d.id,
    name: d.name,
    widgets: resolveWidgetIds(JSON.parse(d.widgetIds) as string[], rows),
  }));
}

dashboardRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { solutionId } = req.query;
    const dashboards = await prisma.dashboard.findMany({
      where: typeof solutionId === "string" ? { solutionId } : undefined,
      orderBy: [{ position: "asc" }, { name: "asc" }],
    });
    res.json(dashboards.map(toApi));
  })
);

// Réordonnancement (glisser-déposer). Déclaré avant `/:id`.
dashboardRouter.put(
  "/reorder",
  asyncHandler(async (req, res) => {
    const { items } = reorderDashboardsSchema.parse(req.body);
    await prisma.$transaction(
      items.map((item, index) => prisma.dashboard.update({ where: { id: item.id }, data: { position: index } }))
    );
    res.status(204).send();
  })
);

dashboardRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const dashboard = await prisma.dashboard.findUnique({ where: { id: req.params.id } });
    if (!dashboard) throw notFound("Dashboard");
    res.json(toApi(dashboard));
  })
);

dashboardRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const data = createDashboardSchema.parse(req.body);
    const solution = await prisma.solution.findUnique({ where: { id: data.solutionId } });
    if (!solution) throw badRequest("Solution inconnue");

    const dashboard = await prisma.dashboard.create({
      data: {
        solutionId: data.solutionId,
        name: data.name,
        description: data.description ?? null,
        widgetIds: JSON.stringify(data.widgetIds),
      },
    });
    res.status(201).json(toApi(dashboard));
  })
);

dashboardRouter.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const data = updateDashboardSchema.parse(req.body);
    const existing = await prisma.dashboard.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound("Dashboard");

    const dashboard = await prisma.dashboard.update({
      where: { id: existing.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.widgetIds !== undefined ? { widgetIds: JSON.stringify(data.widgetIds) } : {}),
      },
    });
    res.json(toApi(dashboard));
  })
);

dashboardRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.dashboard.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);

/**
 * Duplication d'un tableau de bord : nom, description et sélection ORDONNÉE de widgets.
 *
 * Les widgets eux-mêmes ne sont pas recopiés : ce sont des objets de catalogue partagés, et
 * le dashboard n'en retient que des références. La copie affiche donc exactement les mêmes
 * widgets ; modifier l'un d'eux se voit dans les deux tableaux de bord, comme pour n'importe
 * quel widget déjà attaché à plusieurs dashboards.
 */
dashboardRouter.post(
  "/:id/duplicate",
  asyncHandler(async (req, res) => {
    const { suffix } = duplicateSchema.parse(req.body ?? {});
    const source = await prisma.dashboard.findUnique({ where: { id: req.params.id } });
    if (!source) throw notFound("Dashboard");

    const name = await nomDeCopie(source.name, suffix, async (candidat) =>
      Boolean(await prisma.dashboard.findFirst({ where: { solutionId: source.solutionId, name: candidat } }))
    );
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...colonnes } = source;
    const copie = await prisma.dashboard.create({ data: { ...colonnes, name } });
    res.status(201).json(toApi(copie));
  })
);

/**
 * Charge 428 : un dashboard agrège plusieurs sources, il n'y a donc pas d'URL unique à
 * montrer. On nomme les capabilities concernées, qui sont l'information utile pour décider.
 */
async function confirmationPayload(environmentId: string, capabilityKeys: string[]) {
  const context = await loadEnvironnementExecutionContext(environmentId);
  return {
    error: "Confirmation requise avant d'exécuter les sources de ce dashboard",
    confirmationRequired: true,
    method: "",
    url: capabilityKeys.join(", "),
    environment: {
      id: context.environmentId,
      name: context.environnementNom,
      classification: context.classification,
      tenant: context.envContext.tenant,
    },
  };
}

/**
 * Exécution d'UN dashboard (aperçu du configurateur). Chaque capability utilisée par les
 * widgets n'est appelée qu'une fois. Les données renvoyées sont déjà agrégées — la réponse
 * brute de l'API cible ne transite jamais jusqu'au frontend.
 */
dashboardRouter.post(
  "/:id/run",
  asyncHandler(async (req, res) => {
    const data = runDashboardSchema.parse(req.body);
    const dashboard = await prisma.dashboard.findUnique({ where: { id: req.params.id } });
    if (!dashboard) throw notFound("Dashboard");

    const outcome = await runDashboards({
      dashboards: await loadWidgetsForDashboards([dashboard]),
      solutionId: dashboard.solutionId,
      environmentId: data.environmentId,
      confirmed: data.confirmed,
    });

    if (outcome.confirmationRequired) {
      return res.status(428).json(await confirmationPayload(data.environmentId, outcome.capabilityKeys));
    }

    // Forme aplatie pour l'aperçu : un seul dashboard.
    res.json({
      dashboardId: dashboard.id,
      name: dashboard.name,
      sources: outcome.sources,
      widgets: outcome.dashboards[0]?.widgets ?? [],
    });
  })
);

/**
 * Supervision : exécute TOUS les dashboards de la solution de l'environnement ciblé, en
 * mutualisant les appels **à travers les dashboards** — c'est tout l'intérêt de lancer le
 * lot d'un coup plutôt qu'un dashboard après l'autre.
 *
 * Avec `capabilityKey`, l'exécution est RESTREINTE aux widgets de cette source (rafraîchir un
 * widget) : la réponse garde exactement la même forme, dashboards compris, mais ne contient
 * que les widgets concernés — l'écran les remplace un par un dans ce qu'il affiche déjà. Le
 * portillon de confirmation s'applique tel quel : rafraîchir n'est pas une porte dérobée.
 */
dashboardRouter.post(
  "/run",
  asyncHandler(async (req, res) => {
    const data = runSupervisionSchema.parse(req.body);
    const context = await loadEnvironnementExecutionContext(data.environmentId);

    const rows = await prisma.dashboard.findMany({
      where: { solutionId: context.solutionId },
      orderBy: [{ position: "asc" }, { name: "asc" }],
    });
    if (rows.length === 0) {
      return res.json({ sources: [], dashboards: [] });
    }

    const tous = await loadWidgetsForDashboards(rows);
    const cibles = data.capabilityKey
      ? tous
          .map((d) => ({ ...d, widgets: d.widgets.filter((w) => w.capabilityKey === data.capabilityKey) }))
          .filter((d) => d.widgets.length > 0)
      : tous;
    // Une clé qui ne nourrit plus aucun widget (configuration modifiée entre-temps) : l'écran
    // doit le savoir, plutôt que de recevoir un succès vide et d'afficher l'ancienne valeur.
    if (data.capabilityKey && cibles.length === 0) {
      throw notFound("Widget alimenté par cette source");
    }

    const outcome = await runDashboards({
      dashboards: cibles,
      solutionId: context.solutionId,
      environmentId: data.environmentId,
      confirmed: data.confirmed,
    });

    if (outcome.confirmationRequired) {
      return res.status(428).json(await confirmationPayload(data.environmentId, outcome.capabilityKeys));
    }

    res.json({ sources: outcome.sources, dashboards: outcome.dashboards });
  })
);
