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
import { ClaudeCliError, parseDomains, statutClaude, streamClaude } from "../services/assistant/claudeCli.service";
import { statutOpenAI, streamOpenAI } from "../services/assistant/openai.service";
import { statutCodex, streamCodex } from "../services/assistant/codexCli.service";
import { decryptValues, encryptValues } from "../services/crypto";
import { construirePromptSysteme } from "../services/assistant/context.service";
import { ajouterChampsDecouverts } from "../services/assistant/discovery.service";
import { appliquerAutomatiquement } from "../services/assistant/autoApply.service";
import { extraireLecture, lireDefinitions } from "../services/assistant/reading.service";
import {
  adresseLocale,
  apercuLot,
  appliquerLot,
  extraireLots,
  lireEtat,
  resumeApplication,
} from "../services/assistant/actions.service";
import { z } from "zod";

export const assistantRouter = Router();

/** Une génération à la fois par conversation : un double envoi doublerait la consommation. */
const enCours = new Set<string>();
/** Historique rejoué au CLI : les derniers tours suffisent, au-delà le contexte s'alourdit. */
const TOURS_MAX = 40;

async function exigerActif() {
  const reglages = await lireReglagesAssistant();
  if (!reglages.active) throw new HttpError(409, "L'assistant est désactivé (Administration → Assistant)");
  return reglages;
}

// ─── Réglages et statut ──────────────────────────────────────────────────────────────────

/** Réglages tels que le navigateur les voit : la clé OpenAI n'en sort jamais, seulement sa présence. */
function reglagesPublics(row: Awaited<ReturnType<typeof lireReglagesAssistant>>) {
  const { openaiKey, ...rest } = row;
  return { ...rest, openaiKeySet: Boolean(openaiKey) };
}

/** Clé OpenAI en clair, pour le seul appel à l'API. */
function cleOpenAI(row: { openaiKey: string | null }): string {
  if (!row.openaiKey) return "";
  try {
    return decryptValues(row.openaiKey).key ?? "";
  } catch {
    return ""; // clé maître changée : la clé est à ressaisir
  }
}

assistantRouter.get(
  "/settings",
  asyncHandler(async (_req, res) => {
    res.json(reglagesPublics(await lireReglagesAssistant()));
  })
);

assistantRouter.put(
  "/settings",
  asyncHandler(async (req, res) => {
    const { openaiKey, ...data } = updateAssistantSettingsSchema.parse(req.body);
    await lireReglagesAssistant();
    const key = openaiKey === undefined ? {} : { openaiKey: openaiKey === null ? null : encryptValues({ key: openaiKey }) };
    const row = await prisma.assistantSettings.update({ where: { id: ASSISTANT_SETTINGS_ID }, data: { ...data, ...key } });
    invaliderReglagesAssistant();
    res.json(reglagesPublics(row));
  })
);

/** Le CLI est-il installé et connecté à un compte Claude ? */
assistantRouter.get(
  "/status",
  asyncHandler(async (_req, res) => {
    const reglages = await lireReglagesAssistant();
    if (reglages.provider === "openai") {
      const s = await statutOpenAI(reglages.openaiUrl, cleOpenAI(reglages));
      // Même forme que le statut du CLI Claude, plus le détail propre à OpenAI.
      res.json({
        provider: "openai",
        installe: s.joignable,
        version: null,
        connected: s.connected,
        method: "api_key",
        error: s.error,
        keySet: Boolean(reglages.openaiKey),
        modeles: s.modeles,
        modelAvailable: !reglages.openaiModel || !s.modeles.length || s.modeles.includes(reglages.openaiModel),
      });
      return;
    }
    if (reglages.provider === "codex") {
      res.json({ provider: "codex", ...(await statutCodex(reglages.codexPath)) });
      return;
    }
    res.json({ provider: "claude", ...(await statutClaude(reglages.cliPath)) });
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
    res.json(rows.map(({ _count, ...c }) => ({ ...c, messageCount: _count.messages })));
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
    const { title } = renameConversationSchema.parse(req.body);
    res.json(await prisma.assistantConversation.update({ where: { id: req.params.id }, data: { title } }));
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
    const { content, page, language } = sendMessageSchema.parse(req.body);

    const conversation =
      req.params.id === "new"
        ? await prisma.assistantConversation.create({
            data: { title: content.replace(/\s+/g, " ").slice(0, 80) },
          })
        : await prisma.assistantConversation.findUnique({ where: { id: req.params.id } });
    if (!conversation) throw notFound("Conversation");
    if (enCours.has(conversation.id)) throw new HttpError(409, "Une réponse est déjà en cours pour cette conversation");

    enCours.add(conversation.id);
    try {
      await prisma.assistantMessage.create({ data: { conversationId: conversation.id, role: "user", content } });
      const historique = await prisma.assistantMessage.findMany({
        where: { conversationId: conversation.id },
        orderBy: { createdAt: "desc" },
        take: TOURS_MAX,
      });
      const tours = historique.reverse().map((m) => ({ role: m.role as "user" | "assistant", content: avecResultats(m) }));
      const systemPrompt = await construirePromptSysteme(reglages, page, language);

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
        const commun = {
          systemPrompt,
          tours,
          signal: abandon.signal,
          web: reglages.webAccess ? { domains: parseDomains(reglages.webDomains) } : null,
          onTool: (tool: { name: string; detail: string }) => ecrire({ type: "tool", ...tool }),
          onDelta: (t: string) => ecrire({ type: "delta", text: t }),
        };
        // Fournisseur choisi dans Administration → Assistant (issue #1).
        const appeler = (t: typeof tours) =>
          reglages.provider === "openai"
            ? streamOpenAI({
                ...commun,
                tours: t,
                url: reglages.openaiUrl,
                key: cleOpenAI(reglages),
                model: reglages.openaiModel,
                api: reglages.openaiApi === "chat" ? "chat" : "responses",
                // Chat Completions n'a pas d'outil de recherche web : la réponse s'en passe.
                web: reglages.openaiApi === "chat" ? null : commun.web,
              })
            : reglages.provider === "codex"
              ? streamCodex({ ...commun, tours: t, cliPath: reglages.codexPath, model: reglages.codexModel })
              : streamClaude({ ...commun, tours: t, cliPath: reglages.cliPath, model: reglages.model });
        let texte = await appeler(tours);
        // Lecture demandée (bloc ih-read) : définitions lues en base, puis UN second passage du modèle.
        const lectures = abandon.signal.aborted ? null : extraireLecture(texte);
        if (lectures) {
          ecrire({ type: "tool", name: "read", detail: lectures.map((l) => `${l.type} ${l.id}`).join(", ") });
          ecrire({ type: "reset" });
          texte = await appeler([...tours, { role: "assistant", content: texte }, { role: "user", content: await lireDefinitions(lectures) }]);
        }
        let message = await prisma.assistantMessage.create({
          data: { conversationId: conversation.id, role: "assistant", content: texte || "(réponse vide)" },
        });
        if (reglages.actionsEnabled && reglages.autoApply && !abandon.signal.aborted) {
          ecrire({ type: "tool", name: "auto-apply", detail: "" });
          try {
            const base = adresseLocale(req.socket.localAddress, req.socket.localPort);
            await appliquerAutomatiquement(message.id, message.content, base);
            message = (await prisma.assistantMessage.findUnique({ where: { id: message.id } })) ?? message;
          } catch (err) {
            // La réponse reste disponible : ses cartes se valident alors à la main.
            console.error("Assistant (mode automatique) :", err);
          }
        }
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

// ─── Actions proposées (« proposer → appliquer ») ────────────────────────────────────────

/**
 * Réponse de l'assistant telle qu'il la relira : on y ajoute ce qu'il est advenu de ses blocs
 * d'actions, pour qu'il sache ce qui existe désormais (et ne le recrée pas).
 */
function avecResultats(m: { role: string; content: string; actionsState: string | null }): string {
  const etat = lireEtat(m.actionsState);
  if (m.role !== "assistant" || !Object.keys(etat).length) return m.content;
  const lots = extraireLots(m.content);
  const resumes = Object.entries(etat)
    .map(([i, e]) => {
      const lot = lots[Number(i)]?.lot;
      if (!lot) return null;
      const title = `Action block #${Number(i) + 1}`;
      if (e.autoIgnore && !e.results.length) {
        const pourquoi = { errors: "it contains validation errors", credentials: "credentials must be entered", confirmation: "a call requires confirmation", delete: "a deletion is always confirmed by the user", critical: "it changes an object a key feature reads" }[e.autoIgnore];
        return `${title} — NOT applied automatically (${pourquoi}): waiting for the user's review.`;
      }
      return `${title} — result of applying it ${e.auto ? "AUTOMATICALLY (no review)" : "by the user"}:\n${resumeApplication(lot, e.results)}`;
    })
    .filter(Boolean);
  return resumes.length ? `${m.content}\n\n${resumes.join("\n\n")}` : m.content;
}

async function messageAssistant(id: string) {
  const m = await prisma.assistantMessage.findUnique({ where: { id } });
  if (!m || m.role !== "assistant") throw notFound("Message");
  return m;
}

/** Blocs d'actions d'un message : lot, aperçu (validation, champs modifiés) et état d'application. */
assistantRouter.get(
  "/messages/:id/actions",
  asyncHandler(async (req, res) => {
    const m = await messageAssistant(req.params.id);
    const etat = lireEtat(m.actionsState);
    const blocs = await Promise.all(
      extraireLots(m.content).map(async (b, index) =>
        b.lot
          ? { index, batch: b.lot, preview: await apercuLot(b.lot), state: etat[String(index)] ?? null }
          : { index, error: b.error, state: null }
      )
    );
    res.json({ blocks: blocs });
  })
);

const applySchema = z.object({
  // Credentials saisis par l'utilisateur dans la carte, par index d'action (création d'environnement).
  credentials: z.record(z.string(), z.record(z.string(), z.string())).default({}),
});

/** En cours d'application, par bloc : un double clic ne doit pas créer deux fois les objets. */
const applicationsEnCours = new Set<string>();

assistantRouter.post(
  "/messages/:id/actions/:bloc/apply",
  asyncHandler(async (req, res) => {
    const reglages = await exigerActif();
    if (!reglages.actionsEnabled) throw new HttpError(409, "Les actions de l'assistant sont désactivées");
    const { credentials } = applySchema.parse(req.body ?? {});
    const m = await messageAssistant(req.params.id);
    const index = Number(req.params.bloc);
    const bloc = extraireLots(m.content)[index];
    if (!bloc) throw notFound("Bloc d'actions");
    if (!bloc.lot) throw new HttpError(400, `Bloc d'actions invalide : ${bloc.error}`);

    const key = `${m.id}:${index}`;
    if (applicationsEnCours.has(key)) throw new HttpError(409, "Application déjà en cours");
    const etat = lireEtat(m.actionsState);
    const precedent = etat[String(index)]?.results ?? [];
    if (precedent.length && precedent.every((r) => r.status === "ok")) throw new HttpError(409, "Ce bloc a déjà été appliqué");

    applicationsEnCours.add(key);
    try {
      const apercu = await apercuLot(bloc.lot);
      // Les actions déjà appliquées ne comptent pas : leur aperçu peut avoir changé (objet créé).
      const bloquantes = apercu.filter((a) => a.errors.length && !precedent.some((r) => r.index === a.index && r.status === "ok"));
      if (bloquantes.length) throw new HttpError(400, "Le bloc contient des erreurs : corrigez-le avant de l'appliquer");

      const base = adresseLocale(req.socket.localAddress, req.socket.localPort);
      const results = await appliquerLot(bloc.lot, base, credentials, precedent);
      // Relu juste avant l'écriture : un autre bloc du même message a pu être appliqué entre-temps.
      const frais = lireEtat((await messageAssistant(m.id)).actionsState);
      frais[String(index)] = { appliedAt: new Date().toISOString(), results };
      await prisma.assistantMessage.update({ where: { id: m.id }, data: { actionsState: JSON.stringify(frais) } });
      res.json({ results });
    } finally {
      applicationsEnCours.delete(key);
    }
  })
);

const ajoutChampsSchema = z.object({ fields: z.array(z.string().min(1)).min(1).max(500) });

/**
 * Après une découverte (`op: "discover"`) : ajoute au contrat de la capability les nouveaux
 * champs cochés dans la carte, et complète le mapping de la requête échantillonnée.
 */
assistantRouter.post(
  "/messages/:id/actions/:bloc/discoveries/:action/add",
  asyncHandler(async (req, res) => {
    const reglages = await exigerActif();
    if (!reglages.actionsEnabled) throw new HttpError(409, "Les actions de l'assistant sont désactivées");
    const { fields } = ajoutChampsSchema.parse(req.body);
    const m = await messageAssistant(req.params.id);
    const etat = lireEtat(m.actionsState);
    const bloc = etat[req.params.bloc];
    const resultat = bloc?.results.find((r) => r.index === Number(req.params.action));
    if (!resultat?.discovery || !resultat.id) throw notFound("Découverte");

    const base = adresseLocale(req.socket.localAddress, req.socket.localPort);
    const addedFields = await ajouterChampsDecouverts(base, resultat.id, resultat.discovery, fields).catch((err: unknown) => {
      throw new HttpError(400, err instanceof Error ? err.message : String(err));
    });
    const frais = lireEtat((await messageAssistant(m.id)).actionsState);
    const cible = frais[req.params.bloc]?.results.find((r) => r.index === Number(req.params.action));
    // Cumul : un premier ajout (mode automatique, ou un premier clic) n'efface pas le suivant.
    if (cible?.discovery) cible.discovery.addedFields = [...new Set([...(cible.discovery.addedFields ?? []), ...addedFields])];
    await prisma.assistantMessage.update({ where: { id: m.id }, data: { actionsState: JSON.stringify(frais) } });
    res.json({ addedFields });
  })
);

// ─── Base de connaissances ───────────────────────────────────────────────────────────────

type KnowledgeRow = { tags: string } & Record<string, unknown>;
const knowledgeDto = ({ tags, ...rest }: KnowledgeRow) => ({ ...rest, tags: parseTags(tags) });

assistantRouter.get(
  "/knowledge",
  asyncHandler(async (_req, res) => {
    const rows = await prisma.assistantKnowledge.findMany({ orderBy: [{ active: "desc" }, { updatedAt: "desc" }] });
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
