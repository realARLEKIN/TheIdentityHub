import { z } from "zod";
import { VISUALIZER_KEYS } from "../services/visualizers/keys";

/** Visualiseur rattaché (ou null). */
const visualizerSchema = z.enum(VISUALIZER_KEYS).nullable();

export const createSolutionSchema = z.object({
  name: z.string().trim().min(1, "Le nom est obligatoire"),
  logo: z.string().trim().min(1).optional(),
  formatUrlTenant: z.string().trim().min(1),
  formatUrlApi: z.string().trim().min(1),
  authMethodId: z.string().trim().min(1),
  visualizer: visualizerSchema.optional(),
});

/**
 * Duplication d'une Solution : le suffixe du nom (langue de l'écran), et ce que devient la
 * méthode d'authentification — partagée avec l'original, ou copiée elle aussi.
 */
export const duplicateSolutionSchema = z.object({
  suffix: z.string().trim().min(1).max(30).default("copy"),
  authMethod: z.enum(["reuse", "duplicate"]).default("reuse"),
});

export const updateSolutionSchema = z.object({
  name: z.string().trim().min(1).optional(),
  logo: z.string().trim().nullable().optional(),
  formatUrlTenant: z.string().trim().min(1).optional(),
  formatUrlApi: z.string().trim().min(1).optional(),
  authMethodId: z.string().trim().min(1).optional(),
  visualizer: visualizerSchema.optional(),
});
