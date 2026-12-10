import { z } from "zod";

export const createEnvironnementSchema = z.object({
  clientId: z.string().trim().min(1),
  solutionId: z.string().trim().min(1),
  classification: z.string().trim().min(1),
  tenantName: z.string().trim().min(1),
  // Tenant de démonstration : voir {demo} dans template.ts.
  demoTenant: z.boolean().default(false),
  credentials: z.record(z.string(), z.string()).default({}),
});

export const updateEnvironnementSchema = z.object({
  classification: z.string().trim().min(1).optional(),
  tenantName: z.string().trim().min(1).optional(),
  active: z.boolean().optional(),
  demoTenant: z.boolean().optional(),
  credentials: z.record(z.string(), z.string()).optional(),
});

/**
 * Test d'authentification avant création. Reprend les champs qui déterminent l'URL cible et
 * les credentials, sans rien qui touche à la persistance (ni client, ni classification).
 */
export const testConnectionSchema = z.object({
  solutionId: z.string().trim().min(1),
  tenantName: z.string().trim().min(1),
  demoTenant: z.boolean().default(false),
  credentials: z.record(z.string(), z.string()).default({}),
});
