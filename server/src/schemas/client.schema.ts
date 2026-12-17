import { z } from "zod";

export const createClientSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  logo: z.string().trim().min(1).optional(),
  description: z.string().trim().optional(),
});

export const updateClientSchema = z.object({
  name: z.string().trim().min(1).optional(),
  logo: z.string().trim().nullable().optional(),
  description: z.string().trim().nullable().optional(),
});
