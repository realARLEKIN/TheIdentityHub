import { z } from "zod";
import { authDefinitionSchema } from "./authDefinition.schema";

export const createAuthMethodSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  definition: authDefinitionSchema,
});

export const updateAuthMethodSchema = z.object({
  name: z.string().trim().min(1).optional(),
  definition: authDefinitionSchema.optional(),
});
