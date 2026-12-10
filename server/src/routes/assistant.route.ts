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
  if (!reglages.actif) throw new HttpError(409, "L'assistant est désactivé (Administration → Assistant)");
  return reglages;
}

// ─── Réglages et statut ──────────────────────────────────────────────────────────────────

/** Réglages tels que le navigateur les voit : la clé OpenAI n'en sort jamais, seulement sa présence. */
function reglagesPublics(row: Awaited<ReturnType<typeof lireReglagesAssistant>>) {
  const { openaiCle, ...rest } = row;
  return { ...rest, openaiCleDefinie: Boolean(openaiCle) };
}

/** Clé OpenAI en clair, pour le seul appel à l'API. */
function cleOpenAI(row: { openaiCle: string | null }): string {
  if (!row.openaiCle) return "";
  try {
    return decryptValues(row.openaiCle).cle ?? "";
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
    const { openaiCle, ...data } = updateAssistantSettingsSchema.parse(req.body);
    await lireReglagesAssistant();
    const cle = openaiCle === undefined ? {} : { openaiCle: openaiCle === null ? null : encryptValues({ cle: openaiCle }) };
    const row = await prisma.assistantSettings.update({ where: { id: ASSISTANT_SETTINGS_ID }, data: { ...data, ...cle } });
    invaliderReglagesAssistant();
    res.json(reglagesPublics(row));
  })
);

/** Le CLI est-il installé et connecté à un compte Claude ? */
assistantRouter.get(
  "/status",
  asyncHandler(async (_req, res) => {
    const reglages = await lireReglagesAssistant();
    if (reglages.fournisseur === "openai") {
      const s = await statutOpenAI(reglages.openaiUrl, cleOpenAI(reglages));
      // Même forme que le statut du CLI Claude, plus le détail propre à OpenAI.
      res.json({
        provider: "openai",
        installe: s.joignable,
        version: null,
        connecte: s.connecte,
        methode: "api_key",
        erreur: s.erreur,
        cleDefinie: Boolean(reglages.openaiCle),
        modeles: s.modeles,
        modeleDisponible: !reglages.openaiModele || !s.modeles.length || s.modeles.includes(reglages.openaiModele),
      });
      return;
    }
    if (reglages.fournisseur === "codex") {
      res.json({ provider: "codex", ...(await statutCodex(reglages.cheminCodex)) });
      return;
    }
    res.json({ provider: "claude", ...(await statutClaude(reglages.cheminCli)) });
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
    const { contenu, page, langue } = sendMessageSchema.parse(req.body);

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
      const tours = historique.reverse().map((m) => ({ role: m.role as "user" | "assistant", contenu: avecResultats(m) }));
      const systemPrompt = await construirePromptSysteme(reglages, page, langue);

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
          web: reglages.accesWeb ? { domains: parseDomains(reglages.domainesWeb) } : null,
          onTool: (tool: { name: string; detail: string }) => ecrire({ type: "tool", ...tool }),
          onDelta: (t: string) => ecrire({ type: "delta", text: t }),
        };
        // Fournisseur choisi dans Administration → Assistant (issue #1).
        const texte =
          reglages.fournisseur === "openai"
            ? await streamOpenAI({
                ...commun,
                url: reglages.openaiUrl,
                cle: cleOpenAI(reglages),
                modele: reglages.openaiModele,
                api: reglages.openaiApi === "chat" ? "chat" : "responses",
                // Chat Completions n'a pas d'outil de recherche web : la réponse s'en passe.
                web: reglages.openaiApi === "chat" ? null : commun.web,
              })
            : reglages.fournisseur === "codex"
              ? await streamCodex({ ...commun, cheminCli: reglages.cheminCodex, modele: reglages.codexModele })
              : await streamClaude({ ...commun, cheminCli: reglages.cheminCli, modele: reglages.modele });
        let message = await prisma.assistantMessage.create({
          data: { conversationId: conversation.id, role: "assistant", contenu: texte || "(réponse vide)" },
        });
        if (reglages.actionsActives && reglages.actionsAuto && !abandon.signal.aborted) {
          ecrire({ type: "tool", name: "auto-apply", detail: "" });
          try {
            const base = adresseLocale(req.socket.localAddress, req.socket.localPort);
            await appliquerAutomatiquement(message.id, message.contenu, base);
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
function avecResultats(m: { role: string; contenu: string; actionsEtat: string | null }): string {
  const etat = lireEtat(m.actionsEtat);
  if (m.role !== "assistant" || !Object.keys(etat).length) return m.contenu;
  const lots = extraireLots(m.contenu);
  const resumes = Object.entries(etat)
    .map(([i, e]) => {
      const lot = lots[Number(i)]?.lot;
      if (!lot) return null;
      const titre = `Bloc d'actions n°${Number(i) + 1}`;
      if (e.autoIgnore && !e.resultats.length) {
        const pourquoi = { errors: "il contient des erreurs de validation", credentials: "des credentials doivent être saisis", confirmation: "un appel soumis à confirmation", delete: "une suppression est toujours validée par l'utilisateur", critical: "il modifie un objet dont dépend une fonctionnalité clé" }[e.autoIgnore];
        return `${titre} — NON appliqué automatiquement (${pourquoi}) : en attente de validation par l'utilisateur.`;
      }
      return `${titre} — résultat de l'application ${e.auto ? "AUTOMATIQUE (sans validation)" : "par l'utilisateur"} :\n${resumeApplication(lot, e.resultats)}`;
    })
    .filter(Boolean);
  return resumes.length ? `${m.contenu}\n\n${resumes.join("\n\n")}` : m.contenu;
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
    const etat = lireEtat(m.actionsEtat);
    const blocs = await Promise.all(
      extraireLots(m.contenu).map(async (b, index) =>
        b.lot
          ? { index, lot: b.lot, apercu: await apercuLot(b.lot), etat: etat[String(index)] ?? null }
          : { index, erreur: b.erreur, etat: null }
      )
    );
    res.json({ blocs });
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
    if (!reglages.actionsActives) throw new HttpError(409, "Les actions de l'assistant sont désactivées");
    const { credentials } = applySchema.parse(req.body ?? {});
    const m = await messageAssistant(req.params.id);
    const index = Number(req.params.bloc);
    const bloc = extraireLots(m.contenu)[index];
    if (!bloc) throw notFound("Bloc d'actions");
    if (!bloc.lot) throw new HttpError(400, `Bloc d'actions invalide : ${bloc.erreur}`);

    const cle = `${m.id}:${index}`;
    if (applicationsEnCours.has(cle)) throw new HttpError(409, "Application déjà en cours");
    const etat = lireEtat(m.actionsEtat);
    const precedent = etat[String(index)]?.resultats ?? [];
    if (precedent.length && precedent.every((r) => r.statut === "ok")) throw new HttpError(409, "Ce bloc a déjà été appliqué");

    applicationsEnCours.add(cle);
    try {
      const apercu = await apercuLot(bloc.lot);
      // Les actions déjà appliquées ne comptent pas : leur aperçu peut avoir changé (objet créé).
      const bloquantes = apercu.filter((a) => a.erreurs.length && !precedent.some((r) => r.index === a.index && r.statut === "ok"));
      if (bloquantes.length) throw new HttpError(400, "Le bloc contient des erreurs : corrigez-le avant de l'appliquer");

      const base = adresseLocale(req.socket.localAddress, req.socket.localPort);
      const resultats = await appliquerLot(bloc.lot, base, credentials, precedent);
      // Relu juste avant l'écriture : un autre bloc du même message a pu être appliqué entre-temps.
      const frais = lireEtat((await messageAssistant(m.id)).actionsEtat);
      frais[String(index)] = { appliqueLe: new Date().toISOString(), resultats };
      await prisma.assistantMessage.update({ where: { id: m.id }, data: { actionsEtat: JSON.stringify(frais) } });
      res.json({ resultats });
    } finally {
      applicationsEnCours.delete(cle);
    }
  })
);

const ajoutChampsSchema = z.object({ champs: z.array(z.string().min(1)).min(1).max(500) });

/**
 * Après une découverte (`op: "discover"`) : ajoute au contrat de la capability les nouveaux
 * champs cochés dans la carte, et complète le mapping de la requête échantillonnée.
 */
assistantRouter.post(
  "/messages/:id/actions/:bloc/discoveries/:action/add",
  asyncHandler(async (req, res) => {
    const reglages = await exigerActif();
    if (!reglages.actionsActives) throw new HttpError(409, "Les actions de l'assistant sont désactivées");
    const { champs } = ajoutChampsSchema.parse(req.body);
    const m = await messageAssistant(req.params.id);
    const etat = lireEtat(m.actionsEtat);
    const bloc = etat[req.params.bloc];
    const resultat = bloc?.resultats.find((r) => r.index === Number(req.params.action));
    if (!resultat?.decouverte || !resultat.id) throw notFound("Découverte");

    const base = adresseLocale(req.socket.localAddress, req.socket.localPort);
    const ajoutes = await ajouterChampsDecouverts(base, resultat.id, resultat.decouverte, champs).catch((err: unknown) => {
      throw new HttpError(400, err instanceof Error ? err.message : String(err));
    });
    const frais = lireEtat((await messageAssistant(m.id)).actionsEtat);
    const cible = frais[req.params.bloc]?.resultats.find((r) => r.index === Number(req.params.action));
    // Cumul : un premier ajout (mode automatique, ou un premier clic) n'efface pas le suivant.
    if (cible?.decouverte) cible.decouverte.ajoutes = [...new Set([...(cible.decouverte.ajoutes ?? []), ...ajoutes])];
    await prisma.assistantMessage.update({ where: { id: m.id }, data: { actionsEtat: JSON.stringify(frais) } });
    res.json({ ajoutes });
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
