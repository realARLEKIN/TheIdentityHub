import { z } from "zod";

/**
 * Modèle de matrice de flux — contenu et validation.
 *
 * Le contenu décrit une architecture par NOMS uniquement (aucun identifiant de base), la
 * même convention que l'import/export Excel. Les règles de cohérence sont donc les mêmes
 * que celles de l'importeur Excel, et pour une bonne raison : ce sont deux portes d'entrée
 * vers la MÊME écriture (`appliquerContenu`). Un contenu accepté ici doit pouvoir s'appliquer
 * sans échouer à mi-transaction.
 */

const COULEUR = /^#[0-9a-fA-F]{6}$/;

export const templateZoneSchema = z.object({
  name: z.string().trim().min(1, "Le nom de la zone est requis"),
  color: z.string().regex(COULEUR, "Couleur invalide (format #rrggbb attendu)").default("#64748b"),
  /** Nom d'une autre zone du contenu, ou null pour une zone de premier niveau. */
  parent: z.string().trim().nullish().transform((v) => v || null),
});

export const templateSystemeSchema = z.object({
  name: z.string().trim().min(1, "Le nom du système est requis"),
  description: z.string().trim().nullish().transform((v) => v || null),
  ip: z.string().trim().nullish().transform((v) => v || null),
  domain: z.string().trim().nullish().transform((v) => v || null),
  /** Nom d'une zone du modèle, ou null pour un système hors zone. */
  zone: z.string().trim().nullish().transform((v) => v || null),
});

export const templateConnexionSchema = z.object({
  source: z.string().trim().min(1, "La source est requise"),
  destination: z.string().trim().min(1, "La destination est requise"),
  protocol: z.string().trim().min(1, "Le protocole est requis"),
  // Chaîne et non nombre : on rencontre « 443 », mais aussi « 8080-8090 » ou « 443/tcp ».
  port: z.string().trim().min(1, "Le port est requis"),
});

export const templateContenuSchema = z
  .object({
    zones: z.array(templateZoneSchema).default([]),
    systems: z.array(templateSystemeSchema).default([]),
    connections: z.array(templateConnexionSchema).default([]),
  })
  .superRefine((content, ctx) => {
    const zoneNames = new Set<string>();
    content.zones.forEach((zone, index) => {
      if (zoneNames.has(zone.name)) {
        ctx.addIssue({ code: "custom", path: ["zones", index, "name"], message: `Zone en double : "${zone.name}"` });
      }
      zoneNames.add(zone.name);
    });

    // La hiérarchie est vérifiée ICI, au même titre que les références de systèmes : un contenu
    // accepté doit pouvoir s'appliquer sans que l'affichage, qui descend l'arbre, ne boucle.
    const parentParNom = new Map(content.zones.map((z) => [z.name, z.parent]));
    content.zones.forEach((zone, index) => {
      if (!zone.parent) return;
      if (!zoneNames.has(zone.parent)) {
        ctx.addIssue({
          code: "custom",
          path: ["zones", index, "parent"],
          message: `La zone "${zone.name}" référence une zone parente inconnue : "${zone.parent}"`,
        });
        return;
      }
      let courant: string | null | undefined = zone.parent;
      for (let pas = 0; courant && pas <= content.zones.length; pas += 1) {
        if (courant === zone.name) {
          ctx.addIssue({
            code: "custom",
            path: ["zones", index, "parent"],
            message: `Boucle de zones : "${zone.name}" se contient elle-même`,
          });
          return;
        }
        courant = parentParNom.get(courant);
      }
    });

    const systemeNames = new Set<string>();
    content.systems.forEach((system, index) => {
      if (systemeNames.has(system.name)) {
        ctx.addIssue({
          code: "custom",
          path: ["systems", index, "name"],
          message: `Système en double : "${system.name}"`,
        });
      }
      systemeNames.add(system.name);
      if (system.zone && !zoneNames.has(system.zone)) {
        ctx.addIssue({
          code: "custom",
          path: ["systems", index, "zone"],
          message: `Le système "${system.name}" référence une zone inconnue : "${system.zone}"`,
        });
      }
    });

    content.connections.forEach((connection, index) => {
      if (!systemeNames.has(connection.source)) {
        ctx.addIssue({
          code: "custom",
          path: ["connections", index, "source"],
          message: `Système source inconnu : "${connection.source}"`,
        });
      }
      if (!systemeNames.has(connection.destination)) {
        ctx.addIssue({
          code: "custom",
          path: ["connections", index, "destination"],
          message: `Système destination inconnu : "${connection.destination}"`,
        });
      }
      if (connection.source === connection.destination) {
        ctx.addIssue({
          code: "custom",
          path: ["connections", index, "destination"],
          message: `Source et destination identiques : "${connection.source}"`,
        });
      }
    });
  });

export type TemplateContenu = z.infer<typeof templateContenuSchema>;

export const createFlowMatrixTemplateSchema = z.object({
  name: z.string().trim().min(1, "Le nom est requis"),
  description: z.string().trim().nullish().transform((v) => v || null),
  /**
   * Deux façons de créer un modèle, exclusives :
   *  - `contenu` : saisi depuis l'écran d'administration ;
   *  - `fromMatrixId` : capturé depuis une matrice existante (« Définir comme modèle »).
   * Aucun des deux : un modèle vide, à remplir ensuite.
   */
  content: templateContenuSchema.optional(),
  fromMatrixId: z.string().optional(),
});

export const updateFlowMatrixTemplateSchema = z.object({
  name: z.string().trim().min(1, "Le nom est requis").optional(),
  // Absente : inchangée (la route ne l'écrit pas). Vide : effacée.
  description: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v === undefined ? undefined : v || null)),
  content: templateContenuSchema.optional(),
});

/** Application d'un modèle à une matrice existante : remplacement intégral du contenu. */
export const applyTemplateSchema = z.object({
  templateId: z.string().min(1),
});

export const CONTENU_VIDE: TemplateContenu = { zones: [], systems: [], connections: [] };
