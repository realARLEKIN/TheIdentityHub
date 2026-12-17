import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { badRequest, notFound } from "../lib/httpError";
import {
  createDashboardWidgetSchema,
  reorderDashboardWidgetsSchema,
  runDashboardSchema,
  updateDashboardWidgetSchema,
} from "../schemas/dashboard.schema";
import {
  runDashboards,
  widgetRowToApi,
  widgetRowToRuntime,
  type DashboardWidgetRow,
} from "../services/dashboard/dashboard.service";
import { loadEnvironnementExecutionContext } from "../services/apiCatalog/executor.service";
import { nomDeCopie } from "../lib/copyName";
import { duplicateSchema } from "../schemas/duplicate.schema";

/**
 * Widgets de tableau de bord — objets de CATALOGUE réutilisables, rattachés à une Solution
 * (comme les requêtes du catalogue d'API). Un dashboard n'en retient qu'une sélection ordonnée.
 */
export const dashboardWidgetRouter = Router();

/** Colonnes JSON sérialisées à l'écriture ; on ne persiste jamais de donnée d'exécution. */
function serialize(data: {
  type: string;
  title: string;
  capabilityKey: string;
  aggregation: unknown;
  filter?: unknown;
  valueMappings: unknown;
  severityField?: string | null;
  compliance?: unknown;
  layout: unknown;
}) {
  return {
    type: data.type,
    title: data.title,
    capabilityKey: data.capabilityKey,
    aggregation: JSON.stringify(data.aggregation),
    filter: data.filter != null ? JSON.stringify(data.filter) : null,
    valueMappings: JSON.stringify(data.valueMappings),
    severityField: data.severityField ?? null,
    compliance: data.compliance != null ? JSON.stringify(data.compliance) : null,
    layout: JSON.stringify(data.layout),
  };
}

dashboardWidgetRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { solutionId } = req.query;
    const rows = await prisma.dashboardWidget.findMany({
      where: typeof solutionId === "string" ? { solutionId } : undefined,
      orderBy: [{ position: "asc" }, { title: "asc" }],
    });
    res.json(rows.map(widgetRowToApi));
  })
);

// Réordonnancement (glisser-déposer). Déclaré avant `/:id`.
dashboardWidgetRouter.put(
  "/reorder",
  asyncHandler(async (req, res) => {
    const { items } = reorderDashboardWidgetsSchema.parse(req.body);
    await prisma.$transaction(
      items.map((item, index) =>
        prisma.dashboardWidget.update({ where: { id: item.id }, data: { position: index } })
      )
    );
    res.status(204).send();
  })
);

dashboardWidgetRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const row = await prisma.dashboardWidget.findUnique({ where: { id: req.params.id } });
    if (!row) throw notFound("Widget");
    res.json(widgetRowToApi(row));
  })
);

dashboardWidgetRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const data = createDashboardWidgetSchema.parse(req.body);
    const solution = await prisma.solution.findUnique({ where: { id: data.solutionId } });
    if (!solution) throw badRequest("Unknown solution");

    const row = await prisma.dashboardWidget.create({
      data: { solutionId: data.solutionId, position: data.position ?? 0, ...serialize(data) },
    });
    res.status(201).json(widgetRowToApi(row));
  })
);

dashboardWidgetRouter.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const data = updateDashboardWidgetSchema.parse(req.body);
    const existing = await prisma.dashboardWidget.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound("Widget");

    const row = await prisma.dashboardWidget.update({ where: { id: existing.id }, data: serialize(data) });
    res.json(widgetRowToApi(row));
  })
);

/**
 * Duplication d'un widget de catalogue : configuration recopiée telle qu'enregistrée (critères,
 * correspondances, conformité), même rang que l'original.
 *
 * La copie n'est rattachée à AUCUN tableau de bord : un dashboard retient une sélection de
 * widgets choisie, y glisser d'office un doublon changerait ce qu'il affiche sans qu'on l'ait
 * décidé. Le titre est rendu unique dans la solution pour que les deux se distinguent dans la liste.
 */
dashboardWidgetRouter.post(
  "/:id/duplicate",
  asyncHandler(async (req, res) => {
    const { suffix } = duplicateSchema.parse(req.body ?? {});
    const source = await prisma.dashboardWidget.findUnique({ where: { id: req.params.id } });
    if (!source) throw notFound("Widget");

    const title = await nomDeCopie(source.title, suffix, async (candidat) =>
      Boolean(await prisma.dashboardWidget.findFirst({ where: { solutionId: source.solutionId, title: candidat } }))
    );
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...colonnes } = source;
    const copie = await prisma.dashboardWidget.create({ data: { ...colonnes, title } });
    res.status(201).json(widgetRowToApi(copie));
  })
);

// Suppression : détache aussi le widget des dashboards qui le citaient (nettoyage des références).
dashboardWidgetRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const existing = await prisma.dashboardWidget.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound("Widget");

    const dashboards = await prisma.dashboard.findMany({ where: { solutionId: existing.solutionId } });
    await prisma.$transaction([
      prisma.dashboardWidget.delete({ where: { id: existing.id } }),
      ...dashboards
        .map((d) => ({ d, ids: (JSON.parse(d.widgetIds) as string[]).filter((wid) => wid !== existing.id) }))
        .filter(({ d, ids }) => ids.length !== (JSON.parse(d.widgetIds) as string[]).length)
        .map(({ d, ids }) => prisma.dashboard.update({ where: { id: d.id }, data: { widgetIds: JSON.stringify(ids) } })),
    ]);
    res.status(204).send();
  })
);

/**
 * Aperçu d'UN widget sur un environnement de référence. On réutilise le moteur de dashboard
 * avec un dashboard synthétique d'un seul widget : mêmes garde-fous (portillon de confirmation,
 * données déjà agrégées côté serveur — la réponse brute ne transite jamais).
 */
dashboardWidgetRouter.post(
  "/:id/run",
  asyncHandler(async (req, res) => {
    const data = runDashboardSchema.parse(req.body);
    const row = await prisma.dashboardWidget.findUnique({ where: { id: req.params.id } });
    if (!row) throw notFound("Widget");

    const outcome = await runDashboards({
      dashboards: [{ id: "preview", name: "", widgets: [widgetRowToRuntime(row as DashboardWidgetRow)] }],
      solutionId: row.solutionId,
      environmentId: data.environmentId,
      confirmed: data.confirmed,
    });

    if (outcome.confirmationRequired) {
      const context = await loadEnvironnementExecutionContext(data.environmentId);
      return res.status(428).json({
        error: "Confirmation required before running the source of this widget",
        confirmationRequired: true,
        method: "",
        url: outcome.capabilityKeys.join(", "),
        environment: {
          id: context.environmentId,
          name: context.environmentName,
          classification: context.classification,
          tenant: context.envContext.tenant,
        },
      });
    }

    res.json({ sources: outcome.sources, widget: outcome.dashboards[0]?.widgets[0] ?? null });
  })
);
