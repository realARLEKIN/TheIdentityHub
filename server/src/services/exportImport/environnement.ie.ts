import { badRequest } from "../../lib/httpError";
import {
  Db,
  emptyApplyResult,
  ExportedEnvironnement,
  ExportPackage,
  ImportApplyResult,
  ImportDecisions,
  ImportPreviewItem,
} from "./types";

export async function exportEnvironnements(db: Db, ids: string[]): Promise<ExportedEnvironnement[]> {
  if (ids.length === 0) return [];
  const rows = await db.environment.findMany({ where: { id: { in: ids } } });
  return rows.map((r) => ({
    ref: r.id,
    clientRef: r.clientId,
    solutionRef: r.solutionId,
    classification: r.classification,
    tenantName: r.tenantName,
    active: r.active,
    demoTenant: r.demoTenant,
  }));
}

function label(item: ExportedEnvironnement, pkg: ExportPackage): string {
  const clientName = pkg.clients.find((c) => c.ref === item.clientRef)?.name ?? item.clientRef;
  const solutionName = pkg.solutions.find((s) => s.ref === item.solutionRef)?.name ?? item.solutionRef;
  return `${clientName} · ${solutionName} · ${item.classification} (${item.tenantName})`;
}

export async function previewEnvironnements(db: Db, pkg: ExportPackage): Promise<ImportPreviewItem[]> {
  const preview: ImportPreviewItem[] = [];
  for (const item of pkg.environments) {
    // La résolution définitive des refs se fait à l'application ; ici on ne fait qu'un premier
    // rapprochement best-effort par nom pour détecter un conflit probable avant que les ids réels existent.
    const clientName = pkg.clients.find((c) => c.ref === item.clientRef)?.name;
    const solutionName = pkg.solutions.find((s) => s.ref === item.solutionRef)?.name;
    let existing = null;
    if (clientName && solutionName) {
      const client = await db.client.findFirst({ where: { name: clientName } });
      const solution = await db.solution.findFirst({ where: { name: solutionName } });
      if (client && solution) {
        existing = await db.environment.findFirst({
          where: { clientId: client.id, solutionId: solution.id, tenantName: item.tenantName },
        });
      }
    }
    preview.push({
      type: "environment",
      ref: item.ref,
      name: label(item, pkg),
      status: existing ? "conflict" : "new",
      existingId: existing?.id,
    });
  }
  return preview;
}

export async function applyEnvironnements(
  db: Db,
  items: ExportedEnvironnement[],
  decisions: ImportDecisions,
  clientRefMap: Map<string, string>,
  solutionRefMap: Map<string, string>
): Promise<ImportApplyResult> {
  const result = emptyApplyResult();

  for (const item of items) {
    const clientId = clientRefMap.get(item.clientRef);
    const solutionId = solutionRefMap.get(item.solutionRef);
    if (!clientId || !solutionId) {
      throw badRequest(
        `Dépendance manquante : le client ou la solution de l'environnement "${item.tenantName}" n'est pas inclus dans le package`
      );
    }

    const existing = await db.environment.findFirst({ where: { clientId, solutionId, tenantName: item.tenantName } });
    const data = { classification: item.classification, active: item.active, demoTenant: item.demoTenant ?? false };

    if (!existing) {
      await db.environment.create({ data: { clientId, solutionId, tenantName: item.tenantName, ...data } });
      result.created++;
      continue;
    }

    const decision = decisions[`environnement:${item.ref}`] ?? "skip";
    if (decision === "skip") {
      result.skipped++;
    } else if (decision === "overwrite") {
      await db.environment.update({ where: { id: existing.id }, data });
      result.updated++;
    } else {
      await db.environment.create({ data: { clientId, solutionId, tenantName: item.tenantName, ...data } });
      result.duplicated++;
    }
  }

  return result;
}
