import { z } from "zod";
import { tagSchema } from "./procedure.schema";

export const updateAssistantSettingsSchema = z.object({
  actif: z.boolean().optional(),
  // Alias ou nom de modèle : lettres, chiffres, points, tirets — jamais d'espace (option CLI).
  modele: z
    .string()
    .trim()
    .max(100)
    .regex(/^[A-Za-z0-9._\-[\]]*$/, "Nom de modèle invalide")
    .optional(),
  cheminCli: z.string().trim().max(1000).optional(),
  inclureConfiguration: z.boolean().optional(),
  journalActif: z.boolean().optional(),
  actionsActives: z.boolean().optional(),
  actionsAuto: z.boolean().optional(),
  suppressionsActives: z.boolean().optional(),
  consignes: z.string().max(20_000).optional(),
  accesWeb: z.boolean().optional(),
  domainesWeb: z.string().max(5_000).optional(),
  // Fournisseur OpenAI (issue #1).
  fournisseur: z.enum(["claude", "openai", "codex"]).optional(),
  codexModele: z
    .string()
    .trim()
    .max(100)
    .regex(/^[A-Za-z0-9._:\-]*$/, "Nom de modèle invalide")
    .optional(),
  cheminCodex: z.string().trim().max(1000).optional(),
  openaiModele: z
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
  openaiCle: z.string().trim().min(1).max(500).nullable().optional(),
});

/** Contexte de l'écran ouvert, envoyé par le client avec chaque message. */
const pageSchema = z
  .object({
    path: z.string().max(500),
    titre: z.string().max(300).optional(),
  })
  .optional();

export const sendMessageSchema = z.object({
  contenu: z.string().trim().min(1).max(50_000),
  page: pageSchema,
  /** Langue de l'interface : libellés des boutons cités par l'assistant, langue de réponse par défaut. */
  langue: z.enum(["fr", "en"]).optional(),
});

export const renameConversationSchema = z.object({
  titre: z.string().trim().min(1).max(200),
});

const tagsSchema = z.array(tagSchema).max(20).default([]);

export const createKnowledgeSchema = z.object({
  titre: z.string().trim().min(1).max(200),
  contenu: z.string().trim().min(1).max(50_000),
  tags: tagsSchema,
  actif: z.boolean().default(true),
});

export const updateKnowledgeSchema = z.object({
  titre: z.string().trim().min(1).max(200).optional(),
  contenu: z.string().trim().min(1).max(50_000).optional(),
  tags: z.array(tagSchema).max(20).optional(),
  actif: z.boolean().optional(),
});
