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
  const rows = await db.environnement.findMany({ where: { id: { in: ids } } });
  return rows.map((r) => ({
    ref: r.id,
    clientRef: r.clientId,
    solutionRef: r.solutionId,
    classification: r.classification,
    nomTenant: r.nomTenant,
    actif: r.actif,
    demoTenant: r.demoTenant,
  }));
}

function label(item: ExportedEnvironnement, pkg: ExportPackage): string {
  const clientNom = pkg.clients.find((c) => c.ref === item.clientRef)?.nom ?? item.clientRef;
  const solutionNom = pkg.solutions.find((s) => s.ref === item.solutionRef)?.nom ?? item.solutionRef;
  return `${clientNom} · ${solutionNom} · ${item.classification} (${item.nomTenant})`;
}

export async function previewEnvironnements(db: Db, pkg: ExportPackage): Promise<ImportPreviewItem[]> {
  const preview: ImportPreviewItem[] = [];
  for (const item of pkg.environnements) {
    // La résolution définitive des refs se fait à l'application ; ici on ne fait qu'un premier
    // rapprochement best-effort par nom pour détecter un conflit probable avant que les ids réels existent.
    const clientNom = pkg.clients.find((c) => c.ref === item.clientRef)?.nom;
    const solutionNom = pkg.solutions.find((s) => s.ref === item.solutionRef)?.nom;
    let existing = null;
    if (clientNom && solutionNom) {
      const client = await db.client.findFirst({ where: { nom: clientNom } });
      const solution = await db.solution.findFirst({ where: { nom: solutionNom } });
      if (client && solution) {
        existing = await db.environnement.findFirst({
          where: { clientId: client.id, solutionId: solution.id, nomTenant: item.nomTenant },
        });
      }
    }
    preview.push({
      type: "environnement",
      ref: item.ref,
      nom: label(item, pkg),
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
        `Dépendance manquante : le client ou la solution de l'environnement "${item.nomTenant}" n'est pas inclus dans le package`
      );
    }

    const existing = await db.environnement.findFirst({ where: { clientId, solutionId, nomTenant: item.nomTenant } });
    const data = { classification: item.classification, actif: item.actif, demoTenant: item.demoTenant ?? false };

    if (!existing) {
      await db.environnement.create({ data: { clientId, solutionId, nomTenant: item.nomTenant, ...data } });
      result.created++;
      continue;
    }

    const decision = decisions[`environnement:${item.ref}`] ?? "skip";
    if (decision === "skip") {
      result.skipped++;
    } else if (decision === "overwrite") {
      await db.environnement.update({ where: { id: existing.id }, data });
      result.updated++;
    } else {
      await db.environnement.create({ data: { clientId, solutionId, nomTenant: item.nomTenant, ...data } });
      result.duplicated++;
    }
  }

  return result;
}
