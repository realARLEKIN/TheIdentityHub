import { VISUALIZER_KEYS } from "../visualizers/keys";
import { badRequest } from "../../lib/httpError";
import { makeUniqueName } from "./uniqueName";
import { Db, emptyApplyResult, ExportedSolution, ImportApplyResult, ImportDecisions, ImportPreviewItem } from "./types";

export async function exportSolutions(db: Db, ids: string[]): Promise<ExportedSolution[]> {
  if (ids.length === 0) return [];
  const rows = await db.solution.findMany({ where: { id: { in: ids } } });
  return rows.map((r) => ({
    ref: r.id,
    name: r.name,
    logo: r.logo,
    formatUrlTenant: r.formatUrlTenant,
    formatUrlApi: r.formatUrlApi,
    visualizer: r.visualizer,
    authMethodRef: r.authMethodId,
  }));
}

export async function previewSolutions(db: Db, items: ExportedSolution[]): Promise<ImportPreviewItem[]> {
  const preview: ImportPreviewItem[] = [];
  for (const item of items) {
    const existing = await db.solution.findFirst({ where: { name: item.name } });
    preview.push({
      type: "solution",
      ref: item.ref,
      name: item.name,
      status: existing ? "conflict" : "new",
      existingId: existing?.id,
    });
  }
  return preview;
}

export async function applySolutions(
  db: Db,
  items: ExportedSolution[],
  decisions: ImportDecisions,
  authMethodRefMap: Map<string, string>
): Promise<{ refMap: Map<string, string>; result: ImportApplyResult }> {
  const refMap = new Map<string, string>();
  const result = emptyApplyResult();

  for (const item of items) {
    const authMethodId = authMethodRefMap.get(item.authMethodRef);
    if (!authMethodId) {
      throw badRequest(
        `Dépendance manquante : la méthode d'authentification de la solution "${item.name}" n'est pas incluse dans le package`
      );
    }

    const existing = await db.solution.findFirst({ where: { name: item.name } });
    // Un visualiseur inconnu de cette version (package plus récent) est ignoré plutôt que refusé.
    const visualizer = item.visualizer && (VISUALIZER_KEYS as readonly string[]).includes(item.visualizer) ? item.visualizer : null;
    const data = { formatUrlTenant: item.formatUrlTenant, formatUrlApi: item.formatUrlApi, authMethodId, logo: item.logo, visualizer };

    if (!existing) {
      const created = await db.solution.create({ data: { name: item.name, ...data } });
      refMap.set(item.ref, created.id);
      result.created++;
      continue;
    }

    const decision = decisions[`solution:${item.ref}`] ?? "skip";
    if (decision === "skip") {
      refMap.set(item.ref, existing.id);
      result.skipped++;
    } else if (decision === "overwrite") {
      const updated = await db.solution.update({ where: { id: existing.id }, data });
      refMap.set(item.ref, updated.id);
      result.updated++;
    } else {
      const name = await makeUniqueName(item.name, async (name) => !!(await db.solution.findFirst({ where: { name: name } })));
      const created = await db.solution.create({ data: { name, ...data } });
      refMap.set(item.ref, created.id);
      result.duplicated++;
    }
  }

  return { refMap, result };
}
