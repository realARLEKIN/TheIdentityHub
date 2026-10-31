import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { HttpError, notFound } from "../lib/httpError";
import {
  createKnowledgeSchema,
  renameConversationSchema,
  sendMessageSchema,
  updateAssistantSettingsSchema,
  updateKnowledgeSchema,
} from "../schemas/assistant.schema";
import { parseTags } from "./procedure.route";
import {
  ASSISTANT_SETTINGS_ID,
  invaliderReglagesAssistant,
  lireReglagesAssistant,
} from "../services/assistant/assistantSettings.service";
import { ClaudeCliError, statutClaude, streamClaude } from "../services/assistant/claudeCli.service";
import { construirePromptSysteme } from "../services/assistant/context.service";

export const assistantRouter = Router();

/** Une génération à la fois par conversation : un double envoi doublerait la consommation. */
const enCours = new Set<string>();
/** Historique rejoué au CLI : les derniers tours suffisent, au-delà le contexte s'alourdit. */
const TOURS_MAX = 40;

async function exigerActif() {
  const reglages = await lireReglagesAssistant();
  if (!reglages.actif) throw new HttpError(409, "L'assistant est désactivé (Administration → Assistant)");
  return reglages;
}

// ─── Réglages et statut ──────────────────────────────────────────────────────────────────

assistantRouter.get(
  "/settings",
  asyncHandler(async (_req, res) => {
    res.json(await lireReglagesAssistant());
  })
);

assistantRouter.put(
  "/settings",
  asyncHandler(async (req, res) => {
    const data = updateAssistantSettingsSchema.parse(req.body);
    await lireReglagesAssistant();
    const row = await prisma.assistantSettings.update({ where: { id: ASSISTANT_SETTINGS_ID }, data });
    invaliderReglagesAssistant();
    res.json(row);
  })
);

/** Le CLI est-il installé et connecté à un compte Claude ? */
assistantRouter.get(
  "/status",
  asyncHandler(async (_req, res) => {
    const reglages = await lireReglagesAssistant();
    res.json(await statutClaude(reglages.cheminCli));
  })
);

// ─── Conversations ───────────────────────────────────────────────────────────────────────

assistantRouter.get(
  "/conversations",
  asyncHandler(async (_req, res) => {
    const rows = await prisma.assistantConversation.findMany({
      orderBy: { updatedAt: "desc" },
      include: { _count: { select: { messages: true } } },
    });
    res.json(rows.map(({ _count, ...c }) => ({ ...c, nbMessages: _count.messages })));
  })
);

assistantRouter.get(
  "/conversations/:id",
  asyncHandler(async (req, res) => {
    const row = await prisma.assistantConversation.findUnique({
      where: { id: req.params.id },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    if (!row) throw notFound("Conversation");
    res.json(row);
  })
);

assistantRouter.patch(
  "/conversations/:id",
  asyncHandler(async (req, res) => {
    const { titre } = renameConversationSchema.parse(req.body);
    res.json(await prisma.assistantConversation.update({ where: { id: req.params.id }, data: { titre } }));
  })
);

assistantRouter.delete(
  "/conversations/:id",
  asyncHandler(async (req, res) => {
    await prisma.assistantConversation.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);

/**
 * Envoie un message et diffuse la réponse au fil de l'eau, en NDJSON (une ligne JSON par
 * évènement) : `conversation`, `delta`*, puis `done` ou `error`.
 *
 * `:id` vaut `new` pour démarrer une conversation : elle est créée avec le premier message.
 */
assistantRouter.post(
  "/conversations/:id/messages",
  asyncHandler(async (req, res) => {
    const reglages = await exigerActif();
    const { contenu, page } = sendMessageSchema.parse(req.body);

    const conversation =
      req.params.id === "new"
        ? await prisma.assistantConversation.create({
            data: { titre: contenu.replace(/\s+/g, " ").slice(0, 80) },
          })
        : await prisma.assistantConversation.findUnique({ where: { id: req.params.id } });
    if (!conversation) throw notFound("Conversation");
    if (enCours.has(conversation.id)) throw new HttpError(409, "Une réponse est déjà en cours pour cette conversation");

    enCours.add(conversation.id);
    try {
      await prisma.assistantMessage.create({ data: { conversationId: conversation.id, role: "user", contenu } });
      const historique = await prisma.assistantMessage.findMany({
        where: { conversationId: conversation.id },
        orderBy: { createdAt: "desc" },
        take: TOURS_MAX,
      });
      const tours = historique.reverse().map((m) => ({ role: m.role as "user" | "assistant", contenu: m.contenu }));
      const systemPrompt = await construirePromptSysteme(reglages, page);

      res.status(200);
      res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("X-Accel-Buffering", "no");
      const ecrire = (evt: unknown) => res.write(`${JSON.stringify(evt)}\n`);
      ecrire({ type: "conversation", conversation });

      // Fermeture de l'onglet ou bouton « Arrêter » : le CLI est interrompu, rien n'est consommé de plus.
      const abandon = new AbortController();
      res.on("close", () => {
        if (!res.writableFinished) abandon.abort();
      });

      try {
        const texte = await streamClaude({
          cheminCli: reglages.cheminCli,
          modele: reglages.modele,
          systemPrompt,
          tours,
          signal: abandon.signal,
          onDelta: (t) => ecrire({ type: "delta", text: t }),
        });
        const message = await prisma.assistantMessage.create({
          data: { conversationId: conversation.id, role: "assistant", contenu: texte || "(réponse vide)" },
        });
        await prisma.assistantConversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } });
        ecrire({ type: "done", message });
      } catch (err) {
        const code = err instanceof ClaudeCliError ? err.code : "failed";
        if (code !== "aborted") console.error("Assistant :", err);
        ecrire({ type: "error", code, error: err instanceof Error ? err.message : String(err) });
      }
      res.end();
    } finally {
      enCours.delete(conversation.id);
    }
  })
);

// ─── Base de connaissances ───────────────────────────────────────────────────────────────

type KnowledgeRow = { tags: string } & Record<string, unknown>;
const knowledgeDto = ({ tags, ...rest }: KnowledgeRow) => ({ ...rest, tags: parseTags(tags) });

assistantRouter.get(
  "/knowledge",
  asyncHandler(async (_req, res) => {
    const rows = await prisma.assistantKnowledge.findMany({ orderBy: [{ actif: "desc" }, { updatedAt: "desc" }] });
    res.json(rows.map(knowledgeDto));
  })
);

assistantRouter.post(
  "/knowledge",
  asyncHandler(async (req, res) => {
    const data = createKnowledgeSchema.parse(req.body);
    const row = await prisma.assistantKnowledge.create({ data: { ...data, tags: JSON.stringify(data.tags) } });
    res.status(201).json(knowledgeDto(row));
  })
);

assistantRouter.put(
  "/knowledge/:id",
  asyncHandler(async (req, res) => {
    const { tags, ...data } = updateKnowledgeSchema.parse(req.body);
    const row = await prisma.assistantKnowledge.update({
      where: { id: req.params.id },
      data: { ...data, ...(tags !== undefined ? { tags: JSON.stringify(tags) } : {}) },
    });
    res.json(knowledgeDto(row));
  })
);

assistantRouter.delete(
  "/knowledge/:id",
  asyncHandler(async (req, res) => {
    await prisma.assistantKnowledge.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);

// ─── Journal d'activité ──────────────────────────────────────────────────────────────────

assistantRouter.get(
  "/activity",
  asyncHandler(async (req, res) => {
    const take = Math.min(Math.max(Number(req.query.limit) || 200, 1), 1000);
    res.json(await prisma.activityLog.findMany({ orderBy: { createdAt: "desc" }, take }));
  })
);

assistantRouter.delete(
  "/activity",
  asyncHandler(async (_req, res) => {
    await prisma.activityLog.deleteMany({});
    res.status(204).send();
  })
);
