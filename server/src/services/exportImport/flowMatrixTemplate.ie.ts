import { makeUniqueName } from "./uniqueName";
import { parseContenu, serialiseContenu } from "../flowMatrix/content.service";
import {
  Db,
  emptyApplyResult,
  ExportedFlowMatrixTemplate,
  ImportApplyResult,
  ImportDecisions,
  ImportPreviewItem,
} from "./types";

/**
 * Modèles de matrice de flux — appariés par NOM seul.
 *
 * C'est le seul objet du package sans parent : ni client, ni solution. Son contenu ne cite
 * que des noms qui lui sont internes (une zone, un système du modèle lui-même), il n'y a donc
 * aucune référence à remapper à l'import — contrairement à tous les autres objets. Un modèle
 * s'importe sur n'importe quelle base et s'y applique immédiatement.
 *
 * Secret-free par construction : une architecture type ne porte ni credential ni adresse
 * réelle — les IP et domaines qui s'y trouvent sont ceux que l'auteur du modèle a choisi d'y
 * écrire, au même titre que du texte de procédure.
 */

export async function exportFlowMatrixTemplates(db: Db, templateIds: string[]): Promise<ExportedFlowMatrixTemplate[]> {
  if (templateIds.length === 0) return [];
  const rows = await db.flowMatrixTemplate.findMany({ where: { id: { in: templateIds } } });
  return rows.map((r) => ({
    ref: r.id,
    nom: r.nom,
    description: r.description,
    contenu: parseContenu(r.contenu),
  }));
}

export async function previewFlowMatrixTemplates(
  db: Db,
  items: ExportedFlowMatrixTemplate[]
): Promise<ImportPreviewItem[]> {
  const preview: ImportPreviewItem[] = [];
  for (const item of items) {
    const existing = await db.flowMatrixTemplate.findUnique({ where: { nom: item.nom } });
    preview.push({
      type: "flowMatrixTemplate",
      ref: item.ref,
      nom: item.nom,
      status: existing ? "conflict" : "new",
      existingId: existing?.id,
    });
  }
  return preview;
}

export async function applyFlowMatrixTemplates(
  db: Db,
  items: ExportedFlowMatrixTemplate[],
  decisions: ImportDecisions
): Promise<ImportApplyResult> {
  const result = emptyApplyResult();

  for (const item of items) {
    // `parent` est absent des packages antérieurs à la version 13 : une zone sans parente
    // déclarée est une zone de premier niveau, ce qui est exactement ce qu'ils décrivaient.
    const contenu = {
      ...item.contenu,
      zones: item.contenu.zones.map((z) => ({ ...z, parent: z.parent ?? null })),
    };
    const data = { description: item.description, contenu: serialiseContenu(contenu) };
    const existing = await db.flowMatrixTemplate.findUnique({ where: { nom: item.nom } });

    if (!existing) {
      await db.flowMatrixTemplate.create({ data: { nom: item.nom, ...data } });
      result.created++;
      continue;
    }

    const decision = decisions[`flowMatrixTemplate:${item.ref}`] ?? "skip";
    if (decision === "skip") {
      result.skipped++;
    } else if (decision === "overwrite") {
      await db.flowMatrixTemplate.update({ where: { id: existing.id }, data });
      result.updated++;
    } else {
      const nom = await makeUniqueName(item.nom, async (candidate) =>
        !!(await db.flowMatrixTemplate.findUnique({ where: { nom: candidate } }))
      );
      await db.flowMatrixTemplate.create({ data: { nom, ...data } });
      result.duplicated++;
    }
  }

  return result;
}
