import { z } from "zod";

/** Longueur d'un tag : de quoi nommer une catégorie, pas d'y ranger une phrase. */
const TAG_MAX = 40;
/** Garde-fou de taille du corps Markdown (~1 Mo) : une procédure, pas une base documentaire. */
const CONTENU_MAX = 1_000_000;

/**
 * Tag libre, saisi à la volée : pas d'entité `Tag` à administrer, juste une chaîne
 * normalisée. La normalisation est faite ICI pour que « Réseau », « réseau » et
 * « réseau  » ne produisent pas trois catégories distinctes dans la liste des tags.
 */
export const tagSchema = z
  .string()
  .trim()
  .min(1)
  .max(TAG_MAX)
  .transform((t) => t.replace(/\s+/g, " "));

const tagsSchema = z
  .array(tagSchema)
  .max(20)
  // Dédoublonnage insensible à la casse, en conservant la première graphie saisie.
  .transform((tags) => {
    const vus = new Set<string>();
    return tags.filter((t) => {
      const key = t.toLocaleLowerCase();
      if (vus.has(key)) return false;
      vus.add(key);
      return true;
    });
  });

export const createProcedureSchema = z.object({
  solutionId: z.string().min(1),
  name: z.string().trim().min(1).max(200),
  content: z.string().max(CONTENU_MAX).default(""),
  tags: tagsSchema.default([]),
});

export const updateProcedureSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  content: z.string().max(CONTENU_MAX).optional(),
  // Sans défaut : une mise à jour qui ne cite pas les tags les garde (un `[]` par défaut les effaçait).
  tags: tagsSchema.optional(),
  /** Permet de déplacer une procédure vers une autre solution. */
  solutionId: z.string().min(1).optional(),
});

export type ProcedureInput = z.infer<typeof createProcedureSchema>;
