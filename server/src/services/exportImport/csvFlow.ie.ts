import { badRequest } from "../../lib/httpError";
import { csvFlowStepSchema, type CsvFlowStep } from "../../schemas/csvFlow.schema";
import { z } from "zod";
import { makeUniqueName } from "./uniqueName";
import {
  Db,
  emptyApplyResult,
  ExportedCsvFlow,
  ExportedCsvFlowStep,
  ImportApplyResult,
  ImportDecisions,
  ImportPreviewItem,
} from "./types";

/**
 * Flux CSV — appariés par (solution, nom), comme les séquences, les dashboards et les procédures.
 *
 * Un flux suit sa Solution : il enchaîne les requêtes et séquences de son catalogue, et n'aurait
 * aucun sens sans lui. Ses étapes voyagent par RÉFÉRENCE (l'id source, remappé à l'import) pour
 * les requêtes et séquences, mais par CLÉ pour les capabilities — une clé est stable d'une base à
 * l'autre, et c'est précisément ce qui rend une étape de capability portable.
 */

function parseSteps(raw: string): CsvFlowStep[] {
  try {
    return z.array(csvFlowStepSchema).parse(JSON.parse(raw));
  } catch {
    // Une ligne illisible ne doit pas faire échouer tout l'export : le flux part sans étapes,
    // et l'import le signalera comme vide plutôt que de propager une base corrompue.
    return [];
  }
}

export async function exportCsvFlows(db: Db, solutionIds: string[]): Promise<ExportedCsvFlow[]> {
  if (solutionIds.length === 0) return [];
  const rows = await db.csvFlow.findMany({ where: { solutionId: { in: solutionIds } } });
  return rows.map((r) => ({
    ref: r.id,
    solutionRef: r.solutionId,
    nom: r.nom,
    description: r.description,
    ordre: r.ordre,
    steps: parseSteps(r.steps).map((step) => ({
      nom: step.nom,
      target:
        step.target.kind === "capability"
          ? { kind: "capability" as const, key: step.target.key }
          : step.target.kind === "request"
            ? { kind: "request" as const, requestRef: step.target.id }
            : { kind: "sequence" as const, sequenceRef: step.target.id },
      mappings: step.mappings,
      outputs: step.outputs,
      onError: step.onError,
    })),
  }));
}

export async function previewCsvFlows(
  db: Db,
  items: ExportedCsvFlow[],
  solutions: { ref: string; nom: string }[]
): Promise<ImportPreviewItem[]> {
  const preview: ImportPreviewItem[] = [];
  const solutionNomByRef = new Map(solutions.map((s) => [s.ref, s.nom]));

  for (const item of items) {
    const solutionNom = solutionNomByRef.get(item.solutionRef);
    const solution = solutionNom ? await db.solution.findFirst({ where: { nom: solutionNom } }) : null;
    const existing = solution
      ? await db.csvFlow.findFirst({ where: { solutionId: solution.id, nom: item.nom } })
      : null;
    preview.push({
      type: "csvFlow",
      ref: item.ref,
      nom: item.nom,
      status: existing ? "conflict" : "new",
      existingId: existing?.id,
    });
  }
  return preview;
}

/** Remappe une cible d'étape vers les objets réellement importés. */
function cibleImportee(
  step: ExportedCsvFlowStep,
  nomFlux: string,
  requestRefMap: Map<string, string>,
  sequenceRefMap: Map<string, string>
): CsvFlowStep["target"] {
  if (step.target.kind === "capability") return { kind: "capability", key: step.target.key };

  const id =
    step.target.kind === "request"
      ? requestRefMap.get(step.target.requestRef)
      : sequenceRefMap.get(step.target.sequenceRef);

  if (!id) {
    throw badRequest(
      `Dépendance manquante : une étape du flux CSV "${nomFlux}" cible un appel absent du package`
    );
  }
  return step.target.kind === "request" ? { kind: "request", id } : { kind: "sequence", id };
}

export async function applyCsvFlows(
  db: Db,
  items: ExportedCsvFlow[],
  decisions: ImportDecisions,
  solutionRefMap: Map<string, string>,
  requestRefMap: Map<string, string>,
  sequenceRefMap: Map<string, string>
): Promise<ImportApplyResult> {
  const result = emptyApplyResult();

  for (const item of items) {
    const solutionId = solutionRefMap.get(item.solutionRef);
    if (!solutionId) {
      throw badRequest(`Dépendance manquante : la solution du flux CSV "${item.nom}" n'est pas incluse dans le package`);
    }

    const steps: CsvFlowStep[] = item.steps.map((step) => ({
      nom: step.nom,
      target: cibleImportee(step, item.nom, requestRefMap, sequenceRefMap),
      mappings: step.mappings,
      outputs: step.outputs,
      onError: step.onError,
    }));

    const data = {
      solutionId,
      description: item.description,
      ordre: item.ordre,
      steps: JSON.stringify(steps),
    };

    const existing = await db.csvFlow.findFirst({ where: { solutionId, nom: item.nom } });

    if (!existing) {
      await db.csvFlow.create({ data: { nom: item.nom, ...data } });
      result.created++;
      continue;
    }

    const decision = decisions[`csvFlow:${item.ref}`] ?? "skip";
    if (decision === "skip") {
      result.skipped++;
    } else if (decision === "overwrite") {
      await db.csvFlow.update({ where: { id: existing.id }, data });
      result.updated++;
    } else {
      const nom = await makeUniqueName(item.nom, async (candidate) =>
        !!(await db.csvFlow.findFirst({ where: { solutionId, nom: candidate } }))
      );
      await db.csvFlow.create({ data: { nom, ...data } });
      result.duplicated++;
    }
  }

  return result;
}
