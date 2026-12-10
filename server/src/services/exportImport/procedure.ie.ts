import { badRequest } from "../../lib/httpError";
import { makeUniqueName } from "./uniqueName";
import {
  Db,
  emptyApplyResult,
  ExportedProcedure,
  ImportApplyResult,
  ImportDecisions,
  ImportPreviewItem,
} from "./types";

/**
 * Procédures — appariées par (solution, nom), comme les séquences et les dashboards.
 *
 * Secret-free par nature : du Markdown rédigé à la main, sans template ni référence à un
 * credential. Une procédure suit sa Solution (au même titre que le catalogue), ce qui permet
 * de livrer un prépackage avec sa documentation opératoire.
 */

export async function exportProcedures(db: Db, solutionIds: string[]): Promise<ExportedProcedure[]> {
  if (solutionIds.length === 0) return [];
  const rows = await db.procedure.findMany({ where: { solutionId: { in: solutionIds } } });
  return rows.map((r) => ({
    ref: r.id,
    solutionRef: r.solutionId,
    name: r.name,
    content: r.content,
    tags: parseTags(r.tags),
  }));
}

function parseTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === "string") : [];
  } catch {
    return [];
  }
}

export async function previewProcedures(
  db: Db,
  items: ExportedProcedure[],
  solutions: { ref: string; name: string }[]
): Promise<ImportPreviewItem[]> {
  const preview: ImportPreviewItem[] = [];
  const solutionNomByRef = new Map(solutions.map((s) => [s.ref, s.name]));

  for (const item of items) {
    const solutionName = solutionNomByRef.get(item.solutionRef);
    const solution = solutionName ? await db.solution.findFirst({ where: { name: solutionName } }) : null;
    const existing = solution
      ? await db.procedure.findFirst({ where: { solutionId: solution.id, name: item.name } })
      : null;
    preview.push({
      type: "procedure",
      ref: item.ref,
      name: item.name,
      status: existing ? "conflict" : "new",
      existingId: existing?.id,
    });
  }
  return preview;
}

export async function applyProcedures(
  db: Db,
  items: ExportedProcedure[],
  decisions: ImportDecisions,
  solutionRefMap: Map<string, string>
): Promise<ImportApplyResult> {
  const result = emptyApplyResult();

  for (const item of items) {
    const solutionId = solutionRefMap.get(item.solutionRef);
    if (!solutionId) {
      throw badRequest(`Dépendance manquante : la solution de la procédure "${item.name}" n'est pas incluse dans le package`);
    }

    const data = { solutionId, content: item.content, tags: JSON.stringify(item.tags) };
    const existing = await db.procedure.findFirst({ where: { solutionId, name: item.name } });

    if (!existing) {
      await db.procedure.create({ data: { name: item.name, ...data } });
      result.created++;
      continue;
    }

    const decision = decisions[`procedure:${item.ref}`] ?? "skip";
    if (decision === "skip") {
      result.skipped++;
    } else if (decision === "overwrite") {
      await db.procedure.update({ where: { id: existing.id }, data });
      result.updated++;
    } else {
      const name = await makeUniqueName(item.name, async (candidate) =>
        !!(await db.procedure.findFirst({ where: { solutionId, name: candidate } }))
      );
      await db.procedure.create({ data: { name, ...data } });
      result.duplicated++;
    }
  }

  return result;
}
