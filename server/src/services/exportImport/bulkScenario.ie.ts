import { z } from "zod";

import { badRequest } from "../../lib/httpError";
import { bulkStepSchema, type BulkStep } from "../../schemas/bulkScenario.schema";
import { makeUniqueName } from "./uniqueName";
import {
  Db,
  emptyApplyResult,
  ExportedBulkScenario,
  ExportedBulkStep,
  ImportApplyResult,
  ImportDecisions,
  ImportPreviewItem,
} from "./types";

/**
 * Scénarios d'opérations en masse — appariés par NOM, qui est global : un scénario
 * n'appartient à aucune solution, il en traverse potentiellement plusieurs.
 *
 * Ses étapes voyagent par RÉFÉRENCE (l'id source, remappé à l'import) pour les requêtes et
 * les séquences, mais par CLÉ pour les capabilities — une clé est stable d'une base à l'autre,
 * et c'est précisément ce qui rend une étape de capability portable. La solution éventuellement
 * épinglée sur une capability voyage, elle, par référence.
 *
 * Conséquence du détachement : un scénario se sélectionne EXPLICITEMENT à l'export (comme un
 * tableau de bord), et entraîne les solutions dont ses étapes ont besoin.
 */

function parseSteps(raw: string): BulkStep[] {
  try {
    return z.array(bulkStepSchema).parse(JSON.parse(raw));
  } catch {
    // Une ligne illisible ne doit pas faire échouer tout l'export : le scénario part sans
    // étapes, et l'import le signalera comme vide plutôt que de propager une base corrompue.
    return [];
  }
}

function exporterEtape(step: BulkStep): ExportedBulkStep {
  const t = step.target;
  const target: ExportedBulkStep["target"] =
    t.kind === "capability"
      ? { kind: "capability", key: t.key, solutionRef: t.solutionId ?? null }
      : t.kind === "request"
        ? { kind: "request", requestRef: t.id }
        : t.kind === "sequence"
          ? { kind: "sequence", sequenceRef: t.id }
          : t.kind === "condition"
            ? { ...t, then: t.then.map(exporterEtape), else: t.else.map(exporterEtape) }
            : t.kind === "forEach"
              ? { ...t, steps: t.steps.map(exporterEtape) }
              : t;
  return { name: step.name, target, mappings: step.mappings, outputs: step.outputs, onError: step.onError };
}

/** Toutes les étapes exportées, à plat (branches et corps de boucle compris). */
function aplatirExportees(steps: ExportedBulkStep[]): ExportedBulkStep[] {
  return steps.flatMap((s) => {
    const t = s.target;
    const enfants = t.kind === "condition" ? [...t.then, ...t.else] : t.kind === "forEach" ? t.steps : [];
    return [s, ...aplatirExportees(enfants)];
  });
}

export async function exportBulkScenarios(db: Db, scenarioIds: string[]): Promise<ExportedBulkScenario[]> {
  if (scenarioIds.length === 0) return [];
  const rows = await db.bulkScenario.findMany({ where: { id: { in: scenarioIds } } });
  return rows.map((r) => ({
    ref: r.id,
    name: r.name,
    description: r.description,
    position: r.position,
    steps: parseSteps(r.steps).map(exporterEtape),
  }));
}

/**
 * Solutions dont dépendent les scénarios retenus : elles doivent voyager avec eux, sinon les
 * étapes n'auraient rien à désigner à l'arrivée.
 */
export async function solutionsDesScenarios(db: Db, scenarioIds: string[]): Promise<string[]> {
  const scenarios = await exportBulkScenarios(db, scenarioIds);
  const requestIds: string[] = [];
  const sequenceIds: string[] = [];
  const solutionIds = new Set<string>();

  for (const scenario of scenarios) {
    for (const step of aplatirExportees(scenario.steps)) {
      if (step.target.kind === "request") requestIds.push(step.target.requestRef);
      else if (step.target.kind === "sequence") sequenceIds.push(step.target.sequenceRef);
      else if (step.target.kind === "capability" && step.target.solutionRef) solutionIds.add(step.target.solutionRef);
    }
  }

  const requests = await db.apiRequest.findMany({ where: { id: { in: requestIds } }, select: { solutionId: true } });
  const sequences = await db.apiSequence.findMany({ where: { id: { in: sequenceIds } }, select: { solutionId: true } });
  for (const r of [...requests, ...sequences]) solutionIds.add(r.solutionId);

  return [...solutionIds];
}

export async function previewBulkScenarios(
  db: Db,
  items: ExportedBulkScenario[]
): Promise<ImportPreviewItem[]> {
  const preview: ImportPreviewItem[] = [];
  for (const item of items) {
    const existing = await db.bulkScenario.findFirst({ where: { name: item.name } });
    preview.push({
      type: "bulkScenario",
      ref: item.ref,
      name: item.name,
      status: existing ? "conflict" : "new",
      existingId: existing?.id,
    });
  }
  return preview;
}

/** Remappe une cible d'étape vers les objets réellement importés. */
function cibleImportee(
  step: ExportedBulkStep,
  nomScenario: string,
  requestRefMap: Map<string, string>,
  sequenceRefMap: Map<string, string>,
  solutionRefMap: Map<string, string>
): BulkStep["target"] {
  const t = step.target;
  const importer = (s: ExportedBulkStep): BulkStep => ({
    name: s.name,
    target: cibleImportee(s, nomScenario, requestRefMap, sequenceRefMap, solutionRefMap),
    mappings: s.mappings,
    outputs: s.outputs,
    onError: s.onError,
  });
  if (t.kind === "condition") return { ...t, then: t.then.map(importer), else: t.else.map(importer) };
  if (t.kind === "forEach") return { ...t, steps: t.steps.map(importer) };
  if (t.kind === "wait" || t.kind === "set" || t.kind === "stop") return t;
  if (t.kind === "capability") {
    // Une épingle de solution non importée est retirée plutôt que de pointer dans le vide :
    // le scénario redevient simplement « servi par la solution qui implémente la clé ».
    const solutionId = t.solutionRef ? (solutionRefMap.get(t.solutionRef) ?? null) : null;
    return { kind: "capability", key: t.key, solutionId };
  }

  const id =
    t.kind === "request"
      ? requestRefMap.get(t.requestRef)
      : sequenceRefMap.get(t.sequenceRef);

  if (!id) {
    throw badRequest(
      `Missing dependency: a step of scenario "${nomScenario}" targets a call that is not in the package`
    );
  }
  return t.kind === "request" ? { kind: "request", id } : { kind: "sequence", id };
}

export async function applyBulkScenarios(
  db: Db,
  items: ExportedBulkScenario[],
  decisions: ImportDecisions,
  requestRefMap: Map<string, string>,
  sequenceRefMap: Map<string, string>,
  solutionRefMap: Map<string, string>
): Promise<ImportApplyResult> {
  const result = emptyApplyResult();

  for (const item of items) {
    const steps: BulkStep[] = item.steps.map((step) => ({
      name: step.name,
      target: cibleImportee(step, item.name, requestRefMap, sequenceRefMap, solutionRefMap),
      mappings: step.mappings,
      outputs: step.outputs,
      onError: step.onError,
    }));

    const data = { description: item.description, position: item.position, steps: JSON.stringify(steps) };
    const existing = await db.bulkScenario.findFirst({ where: { name: item.name } });

    if (!existing) {
      await db.bulkScenario.create({ data: { name: item.name, ...data } });
      result.created++;
      continue;
    }

    const decision = decisions[`bulkScenario:${item.ref}`] ?? "skip";
    if (decision === "skip") {
      result.skipped++;
    } else if (decision === "overwrite") {
      await db.bulkScenario.update({ where: { id: existing.id }, data });
      result.updated++;
    } else {
      const name = await makeUniqueName(item.name, async (candidate) =>
        !!(await db.bulkScenario.findFirst({ where: { name: candidate } }))
      );
      await db.bulkScenario.create({ data: { name, ...data } });
      result.duplicated++;
    }
  }

  return result;
}
