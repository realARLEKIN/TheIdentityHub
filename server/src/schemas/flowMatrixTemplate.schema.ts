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
  nom: z.string().trim().min(1, "Le nom de la zone est requis"),
  couleur: z.string().regex(COULEUR, "Couleur invalide (format #rrggbb attendu)").default("#64748b"),
  /** Nom d'une autre zone du contenu, ou null pour une zone de premier niveau. */
  parent: z.string().trim().nullish().transform((v) => v || null),
});

export const templateSystemeSchema = z.object({
  nom: z.string().trim().min(1, "Le nom du système est requis"),
  description: z.string().trim().nullish().transform((v) => v || null),
  ip: z.string().trim().nullish().transform((v) => v || null),
  domaine: z.string().trim().nullish().transform((v) => v || null),
  /** Nom d'une zone du modèle, ou null pour un système hors zone. */
  zone: z.string().trim().nullish().transform((v) => v || null),
});

export const templateConnexionSchema = z.object({
  source: z.string().trim().min(1, "La source est requise"),
  destination: z.string().trim().min(1, "La destination est requise"),
  protocole: z.string().trim().min(1, "Le protocole est requis"),
  // Chaîne et non nombre : on rencontre « 443 », mais aussi « 8080-8090 » ou « 443/tcp ».
  port: z.string().trim().min(1, "Le port est requis"),
});

export const templateContenuSchema = z
  .object({
    zones: z.array(templateZoneSchema).default([]),
    systemes: z.array(templateSystemeSchema).default([]),
    connexions: z.array(templateConnexionSchema).default([]),
  })
  .superRefine((contenu, ctx) => {
    const zoneNames = new Set<string>();
    contenu.zones.forEach((zone, index) => {
      if (zoneNames.has(zone.nom)) {
        ctx.addIssue({ code: "custom", path: ["zones", index, "nom"], message: `Zone en double : "${zone.nom}"` });
      }
      zoneNames.add(zone.nom);
    });

    // La hiérarchie est vérifiée ICI, au même titre que les références de systèmes : un contenu
    // accepté doit pouvoir s'appliquer sans que l'affichage, qui descend l'arbre, ne boucle.
    const parentParNom = new Map(contenu.zones.map((z) => [z.nom, z.parent]));
    contenu.zones.forEach((zone, index) => {
      if (!zone.parent) return;
      if (!zoneNames.has(zone.parent)) {
        ctx.addIssue({
          code: "custom",
          path: ["zones", index, "parent"],
          message: `La zone "${zone.nom}" référence une zone parente inconnue : "${zone.parent}"`,
        });
        return;
      }
      let courant: string | null | undefined = zone.parent;
      for (let pas = 0; courant && pas <= contenu.zones.length; pas += 1) {
        if (courant === zone.nom) {
          ctx.addIssue({
            code: "custom",
            path: ["zones", index, "parent"],
            message: `Boucle de zones : "${zone.nom}" se contient elle-même`,
          });
          return;
        }
        courant = parentParNom.get(courant);
      }
    });

    const systemeNames = new Set<string>();
    contenu.systemes.forEach((systeme, index) => {
      if (systemeNames.has(systeme.nom)) {
        ctx.addIssue({
          code: "custom",
          path: ["systemes", index, "nom"],
          message: `Système en double : "${systeme.nom}"`,
        });
      }
      systemeNames.add(systeme.nom);
      if (systeme.zone && !zoneNames.has(systeme.zone)) {
        ctx.addIssue({
          code: "custom",
          path: ["systemes", index, "zone"],
          message: `Le système "${systeme.nom}" référence une zone inconnue : "${systeme.zone}"`,
        });
      }
    });

    contenu.connexions.forEach((connexion, index) => {
      if (!systemeNames.has(connexion.source)) {
        ctx.addIssue({
          code: "custom",
          path: ["connexions", index, "source"],
          message: `Système source inconnu : "${connexion.source}"`,
        });
      }
      if (!systemeNames.has(connexion.destination)) {
        ctx.addIssue({
          code: "custom",
          path: ["connexions", index, "destination"],
          message: `Système destination inconnu : "${connexion.destination}"`,
        });
      }
      if (connexion.source === connexion.destination) {
        ctx.addIssue({
          code: "custom",
          path: ["connexions", index, "destination"],
          message: `Source et destination identiques : "${connexion.source}"`,
        });
      }
    });
  });

export type TemplateContenu = z.infer<typeof templateContenuSchema>;

export const createFlowMatrixTemplateSchema = z.object({
  nom: z.string().trim().min(1, "Le nom est requis"),
  description: z.string().trim().nullish().transform((v) => v || null),
  /**
   * Deux façons de créer un modèle, exclusives :
   *  - `contenu` : saisi depuis l'écran d'administration ;
   *  - `fromMatrixId` : capturé depuis une matrice existante (« Définir comme modèle »).
   * Aucun des deux : un modèle vide, à remplir ensuite.
   */
  contenu: templateContenuSchema.optional(),
  fromMatrixId: z.string().optional(),
});

export const updateFlowMatrixTemplateSchema = z.object({
  nom: z.string().trim().min(1, "Le nom est requis").optional(),
  // Absente : inchangée (la route ne l'écrit pas). Vide : effacée.
  description: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v === undefined ? undefined : v || null)),
  contenu: templateContenuSchema.optional(),
});

/** Application d'un modèle à une matrice existante : remplacement intégral du contenu. */
export const applyTemplateSchema = z.object({
  templateId: z.string().min(1),
});

export const CONTENU_VIDE: TemplateContenu = { zones: [], systemes: [], connexions: [] };
