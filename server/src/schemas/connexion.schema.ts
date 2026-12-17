import { z } from "zod";

export const createConnexionSchema = z
  .object({
    sourceId: z.string().trim().min(1),
    destinationId: z.string().trim().min(1),
    protocol: z.string().trim().min(1, "Protocol is required"),
    port: z.string().trim().min(1, "Port is required"),
  })
  .refine((val) => val.sourceId !== val.destinationId, {
    message: "Source and destination must be different",
    path: ["destinationId"],
  });

export const updateConnexionSchema = z.object({
  sourceId: z.string().trim().min(1).optional(),
  destinationId: z.string().trim().min(1).optional(),
  protocol: z.string().trim().min(1).optional(),
  port: z.string().trim().min(1).optional(),
});
