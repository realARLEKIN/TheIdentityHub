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
  const [zones, systemes, connexions] = await Promise.all([
    prisma.zone.findMany({ where: { matrixId }, orderBy: { nom: "asc" } }),
    prisma.systeme.findMany({ where: { matrixId }, include: { zone: true }, orderBy: { nom: "asc" } }),
    prisma.connexion.findMany({
      where: { source: { matrixId } },
      include: { source: true, destination: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  return {
    zones: zones.map((z) => ({
      nom: z.nom,
      couleur: z.couleur,
      // Par NOM, comme tout le reste du contenu : un identifiant n'aurait aucun sens dans un
      // modèle réappliqué à une autre matrice.
      parent: z.parentId ? (zones.find((p) => p.id === z.parentId)?.nom ?? null) : null,
    })),
    systemes: systemes.map((s) => ({
      nom: s.nom,
      description: s.description,
      ip: s.ip,
      domaine: s.domaine,
      zone: s.zone?.nom ?? null,
    })),
    connexions: connexions.map((c) => ({
      source: c.source.nom,
      destination: c.destination.nom,
      protocole: c.protocole,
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
  contenu: MatrixContenu,
  tx?: Prisma.TransactionClient
): Promise<{ zones: number; systemes: number; connexions: number }> {
  const ecrire = async (db: Prisma.TransactionClient) => {
    await db.connexion.deleteMany({ where: { source: { matrixId } } });
    await db.systeme.deleteMany({ where: { matrixId } });
    await db.zone.deleteMany({ where: { matrixId } });

    // Deux passes : toutes les zones sont créées d'abord, puis rattachées. Une zone peut
    // citer une parente déclarée APRÈS elle dans le document, et l'ordre du contenu n'a pas
    // à porter cette contrainte.
    const zoneIdByName = new Map<string, string>();
    for (const zone of contenu.zones) {
      const cree = await db.zone.create({ data: { matrixId, nom: zone.nom, couleur: zone.couleur } });
      zoneIdByName.set(zone.nom, cree.id);
    }
    for (const zone of contenu.zones) {
      if (!zone.parent) continue;
      const parentId = zoneIdByName.get(zone.parent);
      if (parentId) await db.zone.update({ where: { id: zoneIdByName.get(zone.nom)! }, data: { parentId } });
    }

    const systemeIdByName = new Map<string, string>();
    for (const systeme of contenu.systemes) {
      const cree = await db.systeme.create({
        data: {
          matrixId,
          nom: systeme.nom,
          description: systeme.description,
          ip: systeme.ip,
          domaine: systeme.domaine,
          zoneId: systeme.zone ? zoneIdByName.get(systeme.zone) ?? null : null,
        },
      });
      systemeIdByName.set(systeme.nom, cree.id);
    }

    for (const connexion of contenu.connexions) {
      await db.connexion.create({
        data: {
          sourceId: systemeIdByName.get(connexion.source)!,
          destinationId: systemeIdByName.get(connexion.destination)!,
          protocole: connexion.protocole,
          port: connexion.port,
        },
      });
    }

    return {
      zones: contenu.zones.length,
      systemes: contenu.systemes.length,
      connexions: contenu.connexions.length,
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

export function serialiseContenu(contenu: MatrixContenu): string {
  return JSON.stringify(contenu);
}
