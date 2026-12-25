import { z } from "zod";
import { templateContenuSchema } from "./flowMatrixTemplate.schema";

/**
 * Contenu d'une spécification. Rien de secret par construction : du texte rédigé, des noms et
 * des adresses. Les flux n'y sont pas recopiés, seulement leur état, par id de connexion.
 */
const text = z.string().trim().max(4_000).default("");
const id = z.string().trim().min(1).max(100);

/** État d'un élément : à confirmer avec le client, confirmé, ou lu tel quel sur le tenant. */
export const pointSchema = z.object({
  status: z.enum(["toConfirm", "confirmed", "read"]).default("toConfirm"),
  question: text,
  owner: text,
});

export const specificationContentSchema = z.object({
  architecture: z
    .object({
      clusters: z.array(pointSchema.extend({ id, name: text, count: z.number().int().min(0).max(1_000).default(2), addresses: text })).max(100).default([]),
      flows: z.record(z.string(), pointSchema).default({}),
    })
    .default({ clusters: [], flows: {} }),
  identityModel: z
    .object({
      types: z.array(z.object({ id, name: z.string().trim().min(1).max(200) })).max(50).default([]),
      attributes: z
        .array(pointSchema.extend({ id, name: z.string().trim().min(1).max(200), values: z.record(z.string(), text).default({}), rule: text, example: text, platform: text }))
        .max(1_000)
        .default([]),
    })
    .default({ types: [], attributes: [] }),
});
export type SpecificationContent = z.infer<typeof specificationContentSchema>;

export const createSpecificationSchema = z.object({
  clientId: id,
  // shortcut: seul ISC est traduit pour l'instant, ajouter "saviynt" avec sa tranche.
  platform: z.enum(["isc"]).default("isc"),
  language: z.enum(["en", "fr"]).default("en"),
  classification: z.string().trim().min(1, "Classification is required"),
  content: specificationContentSchema,
  /** Matrice proposée : écrite seulement si celle du client est vide ou absente. */
  matrix: templateContenuSchema,
  /** États des flux proposés, dans l'ordre de `matrix.connections`. */
  flowPoints: z.array(pointSchema).default([]),
});

export const updateSpecificationSchema = z.object({
  content: specificationContentSchema.optional(),
  matrixId: id.nullable().optional(),
});
