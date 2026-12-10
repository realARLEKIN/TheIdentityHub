import { z } from "zod";

const champSchema = z.object({
  key: z.string().trim().min(1),
  label: z.string().trim().min(1),
  secret: z.boolean(),
});

const injectionSingleSchema = z.object({
  header: z.string().trim().min(1),
  value_template: z.string().trim().min(1),
});

const injectionMultiSchema = z.object({
  headers: z
    .array(
      z.object({
        name: z.string().trim().min(1),
        value_template: z.string().trim().min(1),
      })
    )
    .min(1),
});

const requestHeaderSchema = z.object({
  name: z.string().trim().min(1),
  value_template: z.string().trim().min(1),
});

const tokenRequestSchema = z.object({
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  // Chemin relatif, concaténé à l'URL API résolue de la Solution (ex: "/ECM/api/login")
  path: z.string().trim().min(1),
  headers: z.array(requestHeaderSchema).default([]),
  body_type: z.enum(["none", "json", "form_urlencoded"]),
  body_template: z.string().optional(),
});

const tokenExtractionSchema = z.object({
  // Chemin pointillé dans la réponse JSON (ex: "access_token" ou "data.access_token")
  token_path: z.string().trim().min(1),
  expires_in_path: z.string().trim().min(1).optional(),
  // Utilisé si expires_in_path absent ou introuvable dans la réponse
  default_ttl_seconds: z.number().int().positive().optional(),
});

// Endpoint de test optionnel : sonde appelée lors du health check pour confirmer qu'un
// appel API réel fonctionne (au-delà de l'authentification). Chemin relatif à l'URL API.
const healthCheckSchema = z.object({
  path: z.string().trim().min(1),
  method: z.enum(["GET", "HEAD", "POST"]),
  // Statut HTTP attendu ; si absent, tout 2xx est considéré comme un succès.
  expected_status: z.number().int().min(100).max(599).optional(),
});

function checkUniqueChamps(fields: { key: string }[], ctx: z.RefinementCtx) {
  const cles = fields.map((c) => c.key);
  if (new Set(cles).size !== cles.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Les clés de champs doivent être uniques" });
  }
}

const tokenRequestModeSchema = z
  .object({
    fields: z.array(champSchema).min(1),
    mode: z.literal("token_request"),
    token_request: tokenRequestSchema,
    token_extraction: tokenExtractionSchema,
    injection: injectionSingleSchema,
    health_check: healthCheckSchema.optional(),
  })
  .superRefine((val, ctx) => {
    checkUniqueChamps(val.fields, ctx);
    if (val.token_request.body_type !== "none" && !val.token_request.body_template?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Le corps de la requête est requis pour ce type de body",
        path: ["token_request", "body_template"],
      });
    }
  });

const basicSchema = z
  .object({
    fields: z.array(champSchema).min(1),
    mode: z.literal("basic"),
    injection: injectionSingleSchema,
    health_check: healthCheckSchema.optional(),
  })
  .superRefine((val, ctx) => checkUniqueChamps(val.fields, ctx));

const customSchema = z
  .object({
    fields: z.array(champSchema).min(1),
    mode: z.literal("custom"),
    injection: injectionMultiSchema,
    health_check: healthCheckSchema.optional(),
  })
  .superRefine((val, ctx) => checkUniqueChamps(val.fields, ctx));

export const authDefinitionSchema = z.union([tokenRequestModeSchema, basicSchema, customSchema]);

export type AuthDefinition = z.infer<typeof authDefinitionSchema>;
