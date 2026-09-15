import { z } from "zod";

export const createSolutionSchema = z.object({
  nom: z.string().trim().min(1, "Le nom est obligatoire"),
  logo: z.string().trim().min(1).optional(),
  formatUrlTenant: z.string().trim().min(1),
  formatUrlApi: z.string().trim().min(1),
  authMethodId: z.string().trim().min(1),
});

export const updateSolutionSchema = z.object({
  nom: z.string().trim().min(1).optional(),
  logo: z.string().trim().nullable().optional(),
  formatUrlTenant: z.string().trim().min(1).optional(),
  formatUrlApi: z.string().trim().min(1).optional(),
  authMethodId: z.string().trim().min(1).optional(),
});
