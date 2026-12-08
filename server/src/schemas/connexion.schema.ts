import { z } from "zod";

export const createConnexionSchema = z
  .object({
    sourceId: z.string().trim().min(1),
    destinationId: z.string().trim().min(1),
    protocole: z.string().trim().min(1, "Le protocole est obligatoire"),
    port: z.string().trim().min(1, "Le port est obligatoire"),
  })
  .refine((val) => val.sourceId !== val.destinationId, {
    message: "La source et la destination doivent être différentes",
    path: ["destinationId"],
  });

export const updateConnexionSchema = z.object({
  sourceId: z.string().trim().min(1).optional(),
  destinationId: z.string().trim().min(1).optional(),
  protocole: z.string().trim().min(1).optional(),
  port: z.string().trim().min(1).optional(),
});
