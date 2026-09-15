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
    nom: r.nom,
    contenu: r.contenu,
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
  solutions: { ref: string; nom: string }[]
): Promise<ImportPreviewItem[]> {
  const preview: ImportPreviewItem[] = [];
  const solutionNomByRef = new Map(solutions.map((s) => [s.ref, s.nom]));

  for (const item of items) {
    const solutionNom = solutionNomByRef.get(item.solutionRef);
    const solution = solutionNom ? await db.solution.findFirst({ where: { nom: solutionNom } }) : null;
    const existing = solution
      ? await db.procedure.findFirst({ where: { solutionId: solution.id, nom: item.nom } })
      : null;
    preview.push({
      type: "procedure",
      ref: item.ref,
      nom: item.nom,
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
      throw badRequest(`Dépendance manquante : la solution de la procédure "${item.nom}" n'est pas incluse dans le package`);
    }

    const data = { solutionId, contenu: item.contenu, tags: JSON.stringify(item.tags) };
    const existing = await db.procedure.findFirst({ where: { solutionId, nom: item.nom } });

    if (!existing) {
      await db.procedure.create({ data: { nom: item.nom, ...data } });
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
      const nom = await makeUniqueName(item.nom, async (candidate) =>
        !!(await db.procedure.findFirst({ where: { solutionId, nom: candidate } }))
      );
      await db.procedure.create({ data: { nom, ...data } });
      result.duplicated++;
    }
  }

  return result;
}
