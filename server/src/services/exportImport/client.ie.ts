import { makeUniqueName } from "./uniqueName";
import { Db, emptyApplyResult, ExportedClient, ImportApplyResult, ImportDecisions, ImportPreviewItem } from "./types";

export async function exportClients(db: Db, ids: string[]): Promise<ExportedClient[]> {
  if (ids.length === 0) return [];
  const rows = await db.client.findMany({ where: { id: { in: ids } } });
  return rows.map((r) => ({ ref: r.id, nom: r.nom, logo: r.logo, description: r.description }));
}

export async function previewClients(db: Db, items: ExportedClient[]): Promise<ImportPreviewItem[]> {
  const preview: ImportPreviewItem[] = [];
  for (const item of items) {
    const existing = await db.client.findFirst({ where: { nom: item.nom } });
    preview.push({
      type: "client",
      ref: item.ref,
      nom: item.nom,
      status: existing ? "conflict" : "new",
      existingId: existing?.id,
    });
  }
  return preview;
}

export async function applyClients(
  db: Db,
  items: ExportedClient[],
  decisions: ImportDecisions
): Promise<{ refMap: Map<string, string>; result: ImportApplyResult }> {
  const refMap = new Map<string, string>();
  const result = emptyApplyResult();

  for (const item of items) {
    const existing = await db.client.findFirst({ where: { nom: item.nom } });
    const data = { logo: item.logo, description: item.description };

    if (!existing) {
      const created = await db.client.create({ data: { nom: item.nom, ...data } });
      refMap.set(item.ref, created.id);
      result.created++;
      continue;
    }

    const decision = decisions[`client:${item.ref}`] ?? "skip";
    if (decision === "skip") {
      refMap.set(item.ref, existing.id);
      result.skipped++;
    } else if (decision === "overwrite") {
      const updated = await db.client.update({ where: { id: existing.id }, data });
      refMap.set(item.ref, updated.id);
      result.updated++;
    } else {
      const nom = await makeUniqueName(item.nom, async (name) => !!(await db.client.findFirst({ where: { nom: name } })));
      const created = await db.client.create({ data: { nom, ...data } });
      refMap.set(item.ref, created.id);
      result.duplicated++;
    }
  }

  return { refMap, result };
}
