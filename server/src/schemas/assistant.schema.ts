import { z } from "zod";
import { tagSchema } from "./procedure.schema";

export const updateAssistantSettingsSchema = z.object({
  active: z.boolean().optional(),
  // Alias ou nom de modèle : lettres, chiffres, points, tirets — jamais d'espace (option CLI).
  model: z
    .string()
    .trim()
    .max(100)
    .regex(/^[A-Za-z0-9._\-[\]]*$/, "Nom de modèle invalide")
    .optional(),
  cliPath: z.string().trim().max(1000).optional(),
  includeConfiguration: z.boolean().optional(),
  activityLogEnabled: z.boolean().optional(),
  actionsEnabled: z.boolean().optional(),
  autoApply: z.boolean().optional(),
  deletionsEnabled: z.boolean().optional(),
  instructions: z.string().max(20_000).optional(),
  webAccess: z.boolean().optional(),
  webDomains: z.string().max(5_000).optional(),
  // Fournisseur OpenAI (issue #1).
  provider: z.enum(["claude", "openai", "codex"]).optional(),
  codexModel: z
    .string()
    .trim()
    .max(100)
    .regex(/^[A-Za-z0-9._:\-]*$/, "Nom de modèle invalide")
    .optional(),
  codexPath: z.string().trim().max(1000).optional(),
  openaiModel: z
    .string()
    .trim()
    .max(200)
    .regex(/^[A-Za-z0-9._:/\-]*$/, "Nom de modèle invalide")
    .optional(),
  openaiUrl: z
    .string()
    .trim()
    .max(500)
    .refine((u) => u === "" || /^https?:\/\/[^\s]+$/i.test(u), "URL invalide")
    .optional(),
  openaiApi: z.enum(["responses", "chat"]).optional(),
  // Nouvelle clé (chiffrée avant enregistrement) ; null = l'effacer ; absente = inchangée.
  openaiKey: z.string().trim().min(1).max(500).nullable().optional(),
});

/** Contexte de l'écran ouvert, envoyé par le client avec chaque message. */
const pageSchema = z
  .object({
    path: z.string().max(500),
    title: z.string().max(300).optional(),
  })
  .optional();

export const sendMessageSchema = z.object({
  content: z.string().trim().min(1).max(50_000),
  page: pageSchema,
  /** Langue de l'interface : libellés des boutons cités par l'assistant, langue de réponse par défaut. */
  language: z.enum(["fr", "en"]).optional(),
});

export const renameConversationSchema = z.object({
  title: z.string().trim().min(1).max(200),
});

const tagsSchema = z.array(tagSchema).max(20).default([]);

export const createKnowledgeSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(50_000),
  tags: tagsSchema,
  active: z.boolean().default(true),
});

export const updateKnowledgeSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  content: z.string().trim().min(1).max(50_000).optional(),
  tags: z.array(tagSchema).max(20).optional(),
  active: z.boolean().optional(),
});
