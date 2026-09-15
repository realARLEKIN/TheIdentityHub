import { z } from "zod";

const couleurSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Couleur invalide (format hexadécimal #rrggbb attendu)");

export const createZoneSchema = z.object({
  matrixId: z.string().trim().min(1),
  nom: z.string().trim().min(1, "Le nom est obligatoire"),
  couleur: couleurSchema.optional(),
});

export const updateZoneSchema = z.object({
  nom: z.string().trim().min(1).optional(),
  couleur: couleurSchema.optional(),
});
