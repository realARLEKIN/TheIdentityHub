import { z } from "zod";

const couleurSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Couleur invalide (format hexadécimal #rrggbb attendu)");

export const createZoneSchema = z.object({
  matrixId: z.string().trim().min(1),
  name: z.string().trim().min(1, "Le nom est obligatoire"),
  color: couleurSchema.optional(),
  /** Zone contenante, facultative : `null` (ou absent) = zone de premier niveau. */
  parentId: z.string().trim().min(1).nullish(),
});

export const updateZoneSchema = z.object({
  name: z.string().trim().min(1).optional(),
  color: couleurSchema.optional(),
  parentId: z.string().trim().min(1).nullable().optional(),
});
