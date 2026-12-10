import { prisma } from "../../lib/prisma";
import type { Prisma } from "@prisma/client";
import { CONTENU_VIDE, templateContenuSchema, type TemplateContenu } from "../../schemas/flowMatrixTemplate.schema";

/**
 * Contenu d'une matrice de flux : lecture, écriture, sérialisation.
 *
 * Un SEUL écrivain (`appliquerContenu`) pour les trois portes d'entrée qui remplacent le
 * contenu d'une matrice : l'import Excel, l'application d'un modèle, et demain tout autre
 * générateur. Elles partagent donc exactement la même sémantique de remplacement intégral et
 * le même ordre d'insertion — ce qui évite qu'une correction faite d'un côté (l'ordre des
 * suppressions, le rattachement des zones) manque de l'autre.
 */

export type MatrixContenu = TemplateContenu;

/** Capture le contenu d'une matrice existante, en références par nom. */
export async function contenuDepuisMatrice(matrixId: string): Promise<MatrixContenu> {
  const [zones, systems, connections] = await Promise.all([
    prisma.zone.findMany({ where: { matrixId }, orderBy: { name: "asc" } }),
    prisma.system.findMany({ where: { matrixId }, include: { zone: true }, orderBy: { name: "asc" } }),
    prisma.connection.findMany({
      where: { source: { matrixId } },
      include: { source: true, destination: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  return {
    zones: zones.map((z) => ({
      name: z.name,
      color: z.color,
      // Par NOM, comme tout le reste du contenu : un identifiant n'aurait aucun sens dans un
      // modèle réappliqué à une autre matrice.
      parent: z.parentId ? (zones.find((p) => p.id === z.parentId)?.name ?? null) : null,
    })),
    systems: systems.map((s) => ({
      name: s.name,
      description: s.description,
      ip: s.ip,
      domain: s.domain,
      zone: s.zone?.name ?? null,
    })),
    connections: connections.map((c) => ({
      source: c.source.name,
      destination: c.destination.name,
      protocol: c.protocol,
      port: c.port,
    })),
  };
}

/**
 * Remplace INTÉGRALEMENT le contenu d'une matrice.
 *
 * L'ordre des suppressions n'est pas indifférent : les connexions d'abord (elles pointent vers
 * des systèmes), puis les systèmes, puis les zones. Le tout dans une transaction, sans quoi une
 * erreur à mi-chemin laisserait la matrice à moitié vidée.
 *
 * Le contenu est supposé DÉJÀ VALIDÉ (`templateContenuSchema`) : les noms référencés existent
 * bien, sans quoi la résolution nom -> identifiant ci-dessous échouerait en pleine écriture.
 */
export async function appliquerContenu(
  matrixId: string,
  content: MatrixContenu,
  tx?: Prisma.TransactionClient
): Promise<{ zones: number; systems: number; connections: number }> {
  const ecrire = async (db: Prisma.TransactionClient) => {
    await db.connection.deleteMany({ where: { source: { matrixId } } });
    await db.system.deleteMany({ where: { matrixId } });
    await db.zone.deleteMany({ where: { matrixId } });

    // Deux passes : toutes les zones sont créées d'abord, puis rattachées. Une zone peut
    // citer une parente déclarée APRÈS elle dans le document, et l'ordre du contenu n'a pas
    // à porter cette contrainte.
    const zoneIdByName = new Map<string, string>();
    for (const zone of content.zones) {
      const cree = await db.zone.create({ data: { matrixId, name: zone.name, color: zone.color } });
      zoneIdByName.set(zone.name, cree.id);
    }
    for (const zone of content.zones) {
      if (!zone.parent) continue;
      const parentId = zoneIdByName.get(zone.parent);
      if (parentId) await db.zone.update({ where: { id: zoneIdByName.get(zone.name)! }, data: { parentId } });
    }

    const systemeIdByName = new Map<string, string>();
    for (const system of content.systems) {
      const cree = await db.system.create({
        data: {
          matrixId,
          name: system.name,
          description: system.description,
          ip: system.ip,
          domain: system.domain,
          zoneId: system.zone ? zoneIdByName.get(system.zone) ?? null : null,
        },
      });
      systemeIdByName.set(system.name, cree.id);
    }

    for (const connection of content.connections) {
      await db.connection.create({
        data: {
          sourceId: systemeIdByName.get(connection.source)!,
          destinationId: systemeIdByName.get(connection.destination)!,
          protocol: connection.protocol,
          port: connection.port,
        },
      });
    }

    return {
      zones: content.zones.length,
      systems: content.systems.length,
      connections: content.connections.length,
    };
  };

  return tx ? ecrire(tx) : prisma.$transaction(ecrire);
}

/**
 * Relit un contenu stocké en base.
 *
 * Défensif comme les autres lecteurs de colonnes JSON de ce schéma : une ligne corrompue
 * dégrade vers un modèle vide plutôt que de faire échouer l'écran qui l'affiche.
 */
export function parseContenu(raw: string): MatrixContenu {
  try {
    const parsed = templateContenuSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : CONTENU_VIDE;
  } catch {
    return CONTENU_VIDE;
  }
}

export function serialiseContenu(content: MatrixContenu): string {
  return JSON.stringify(content);
}
