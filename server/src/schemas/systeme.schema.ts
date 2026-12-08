import { z } from "zod";

export const createSystemeSchema = z.object({
  matrixId: z.string().trim().min(1),
  zoneId: z.string().trim().min(1).nullable().optional(),
  nom: z.string().trim().min(1, "Le nom est obligatoire"),
  description: z.string().trim().optional(),
  ip: z.string().trim().optional(),
  domaine: z.string().trim().optional(),
});

export const updateSystemeSchema = z.object({
  zoneId: z.string().trim().min(1).nullable().optional(),
  nom: z.string().trim().min(1).optional(),
  description: z.string().trim().nullable().optional(),
  ip: z.string().trim().nullable().optional(),
  domaine: z.string().trim().nullable().optional(),
});
