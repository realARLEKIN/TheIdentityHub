import { authDefinitionSchema } from "../../schemas/authDefinition.schema";
import { makeUniqueName } from "./uniqueName";
import { Db, emptyApplyResult, ExportedAuthMethod, ImportApplyResult, ImportDecisions, ImportPreviewItem } from "./types";

export async function exportAuthMethods(db: Db, ids: string[]): Promise<ExportedAuthMethod[]> {
  if (ids.length === 0) return [];
  const rows = await db.authMethod.findMany({ where: { id: { in: ids } } });
  return rows.map((r) => ({ ref: r.id, name: r.name, definition: authDefinitionSchema.parse(JSON.parse(r.definition)) }));
}

export async function previewAuthMethods(db: Db, items: ExportedAuthMethod[]): Promise<ImportPreviewItem[]> {
  const preview: ImportPreviewItem[] = [];
  for (const item of items) {
    const existing = await db.authMethod.findFirst({ where: { name: item.name } });
    preview.push({
      type: "authMethod",
      ref: item.ref,
      name: item.name,
      status: existing ? "conflict" : "new",
      existingId: existing?.id,
    });
  }
  return preview;
}

export async function applyAuthMethods(
  db: Db,
  items: ExportedAuthMethod[],
  decisions: ImportDecisions
): Promise<{ refMap: Map<string, string>; result: ImportApplyResult }> {
  const refMap = new Map<string, string>();
  const result = emptyApplyResult();

  for (const item of items) {
    const existing = await db.authMethod.findFirst({ where: { name: item.name } });
    const definition = JSON.stringify(item.definition);

    if (!existing) {
      const created = await db.authMethod.create({ data: { name: item.name, definition } });
      refMap.set(item.ref, created.id);
      result.created++;
      continue;
    }

    const decision = decisions[`authMethod:${item.ref}`] ?? "skip";
    if (decision === "skip") {
      refMap.set(item.ref, existing.id);
      result.skipped++;
    } else if (decision === "overwrite") {
      const updated = await db.authMethod.update({ where: { id: existing.id }, data: { definition } });
      refMap.set(item.ref, updated.id);
      result.updated++;
    } else {
      const name = await makeUniqueName(item.name, async (name) => !!(await db.authMethod.findFirst({ where: { name: name } })));
      const created = await db.authMethod.create({ data: { name, definition } });
      refMap.set(item.ref, created.id);
      result.duplicated++;
    }
  }

  return { refMap, result };
}
