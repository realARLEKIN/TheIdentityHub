import { z } from "zod";

export const createFlowMatrixSchema = z.object({
  clientId: z.string().trim().min(1),
  classification: z.string().trim().min(1, "La classification est obligatoire"),
});

export const updateFlowMatrixSchema = z.object({
  classification: z.string().trim().min(1).optional(),
});
