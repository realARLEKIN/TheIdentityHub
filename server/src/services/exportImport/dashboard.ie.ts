import { z } from "zod";
import { badRequest } from "../../lib/httpError";
import { widgetSchema, type Widget } from "../../schemas/dashboard.schema";
import { resolveWidgetIds, type DashboardWidgetRow } from "../dashboard/dashboard.service";
import { makeUniqueName } from "./uniqueName";
import {
  Db,
  emptyApplyResult,
  ExportedDashboard,
  ImportApplyResult,
  ImportDecisions,
  ImportPreviewItem,
} from "./types";

/**
 * Dashboards — appariés par (solution, nom), comme les séquences.
 *
 * Secret-free par construction : un dashboard ne porte aucun template ni credential, il ne
 * référence que sa Solution et, dans ses widgets, des **clés de capability**. Ces clés étant
 * des identifiants stables et lisibles (`connectors.detailed`), elles n'ont pas besoin d'être
 * remappées à l'import — contrairement aux ids, elles désignent la même chose d'une base à
 * l'autre. C'est ce qui rend un package de dashboards transportable tel quel.
 */

export async function exportDashboards(db: Db, dashboardIds: string[]): Promise<ExportedDashboard[]> {
  if (dashboardIds.length === 0) return [];
  const rows = await db.dashboard.findMany({ where: { id: { in: dashboardIds } } });
  const solutionIds = [...new Set(rows.map((r) => r.solutionId))];
  // Les widgets sont désormais des entités : on les résout et on les transporte EN LIGNE dans
  // le dashboard. Le package reste ainsi autoportant et compatible avec le format v6, sans
  // dépendre d'un ordre d'import entre entités.
  const widgetRows = (await db.dashboardWidget.findMany({
    where: { solutionId: { in: solutionIds } },
  })) as DashboardWidgetRow[];
  return rows.map((r) => ({
    ref: r.id,
    solutionRef: r.solutionId,
    name: r.name,
    description: r.description,
    widgets: resolveWidgetIds(JSON.parse(r.widgetIds) as string[], widgetRows),
  }));
}

/** Clés de capability citées par les widgets — dépendances à embarquer dans le package. */
export function capabilityKeysOfDashboards(dashboards: ExportedDashboard[]): string[] {
  return Array.from(new Set(dashboards.flatMap((d) => d.widgets.map((w) => w.capabilityKey))));
}

export async function previewDashboards(
  db: Db,
  items: ExportedDashboard[],
  solutions: { ref: string; name: string }[]
): Promise<ImportPreviewItem[]> {
  const preview: ImportPreviewItem[] = [];
  const solutionNomByRef = new Map(solutions.map((s) => [s.ref, s.name]));

  for (const item of items) {
    const solutionName = solutionNomByRef.get(item.solutionRef);
    const solution = solutionName ? await db.solution.findFirst({ where: { name: solutionName } }) : null;
    const existing = solution
      ? await db.dashboard.findFirst({ where: { solutionId: solution.id, name: item.name } })
      : null;
    preview.push({
      type: "dashboard",
      ref: item.ref,
      name: item.name,
      status: existing ? "conflict" : "new",
      existingId: existing?.id,
    });
  }
  return preview;
}

/**
 * Matérialise les widgets EN LIGNE d'un dashboard importé en entités de catalogue, et renvoie
 * leurs ids (l'ordre du package devient l'ordre de la sélection). On crée de nouvelles lignes
 * plutôt que de réutiliser les ids du package, pour ne jamais entrer en collision avec un
 * widget déjà présent dans la base cible.
 */
async function materializeWidgets(db: Db, solutionId: string, widgets: Widget[]): Promise<string[]> {
  const ids: string[] = [];
  for (const [index, w] of widgets.entries()) {
    const row = await db.dashboardWidget.create({
      data: {
        solutionId,
        position: index,
        title: w.title,
        type: w.type,
        capabilityKey: w.capabilityKey,
        aggregation: JSON.stringify(w.aggregation),
        filter: w.filter != null ? JSON.stringify(w.filter) : null,
        valueMappings: JSON.stringify(w.valueMappings),
        severityField: w.severityField ?? null,
        layout: JSON.stringify(w.layout),
      },
    });
    ids.push(row.id);
  }
  return ids;
}

export async function applyDashboards(
  db: Db,
  items: ExportedDashboard[],
  decisions: ImportDecisions,
  solutionRefMap: Map<string, string>
): Promise<ImportApplyResult> {
  const result = emptyApplyResult();

  for (const item of items) {
    const solutionId = solutionRefMap.get(item.solutionRef);
    if (!solutionId) {
      throw badRequest(
        `Dépendance manquante : la solution du tableau de bord "${item.name}" n'est pas incluse dans le package`
      );
    }

    // Revalidé plutôt que recopié : un package forgé ne doit pas pouvoir injecter une
    // configuration de widgets arbitraire en base. `widgets` est transporté en ligne (v6+).
    const widgets = z.array(widgetSchema).safeParse(item.widgets ?? []);
    if (!widgets.success) {
      throw badRequest(`Configuration de widgets invalide pour le tableau de bord "${item.name}"`);
    }

    const existing = await db.dashboard.findFirst({ where: { solutionId, name: item.name } });

    if (!existing) {
      const widgetIds = await materializeWidgets(db, solutionId, widgets.data);
      await db.dashboard.create({
        data: { solutionId, name: item.name, description: item.description, widgetIds: JSON.stringify(widgetIds) },
      });
      result.created++;
      continue;
    }

    const decision = decisions[`dashboard:${item.ref}`] ?? "skip";
    if (decision === "skip") {
      result.skipped++;
    } else if (decision === "overwrite") {
      const widgetIds = await materializeWidgets(db, solutionId, widgets.data);
      await db.dashboard.update({
        where: { id: existing.id },
        data: { description: item.description, widgetIds: JSON.stringify(widgetIds) },
      });
      result.updated++;
    } else {
      const name = await makeUniqueName(item.name, async (candidate) =>
        !!(await db.dashboard.findFirst({ where: { solutionId, name: candidate } }))
      );
      const widgetIds = await materializeWidgets(db, solutionId, widgets.data);
      await db.dashboard.create({
        data: { solutionId, name, description: item.description, widgetIds: JSON.stringify(widgetIds) },
      });
      result.duplicated++;
    }
  }

  return result;
}
