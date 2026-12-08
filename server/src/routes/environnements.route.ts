import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { runCheckForTarget } from "../services/healthCheckTarget.service";
import { clearCachedToken } from "../services/tokenCache";
import {
  createEnvironnementSchema,
  testConnectionSchema,
  updateEnvironnementSchema,
} from "../schemas/environnement.schema";
import { badRequest, notFound } from "../lib/httpError";
import { AuthDefinition, authDefinitionSchema } from "../schemas/authDefinition.schema";
import { decryptAndMaskCredentials, decryptCredentials, validateAndEncryptCredentials } from "../services/credential.service";

export const environnementsRouter = Router();

const solutionWithAuthMethod = { include: { authMethod: true } } as const;

type SolutionWithAuthMethod = {
  authMethod: { definition: string; [k: string]: unknown };
  [k: string]: unknown;
};

function parseAuthDefinition(raw: string): AuthDefinition {
  return authDefinitionSchema.parse(JSON.parse(raw));
}

function decryptOrNull<T>(decrypt: () => T): T | null {
  try {
    return decrypt();
  } catch {
    return null;
  }
}

async function toApi(env: {
  id: string;
  clientId: string;
  solutionId: string;
  classification: string;
  nomTenant: string;
  actif: boolean;
  createdAt: Date;
  updatedAt: Date;
  client?: unknown;
  solution?: SolutionWithAuthMethod | null;
  credential?: { valeurs: string } | null;
}) {
  const { solution, credential, ...rest } = env;
  let credentials: Record<string, string> | null = null;

  if (solution && credential) {
    const authDefinition = parseAuthDefinition(solution.authMethod.definition);
    // Indéchiffrable (MASTER_KEY changée, base restaurée ailleurs) : l'environnement reste listé,
    // sans credentials, pour que l'utilisateur puisse les ressaisir au lieu d'un écran en erreur.
    credentials = decryptOrNull(() => decryptAndMaskCredentials(authDefinition, credential.valeurs));
  }

  return {
    ...rest,
    solution: solution
      ? { ...solution, authMethod: { ...solution.authMethod, definition: JSON.parse(solution.authMethod.definition) } }
      : undefined,
    credentials,
  };
}

environnementsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { clientId } = req.query;
    const environnements = await prisma.environnement.findMany({
      where: typeof clientId === "string" ? { clientId } : undefined,
      orderBy: { createdAt: "desc" },
      include: { client: true, solution: solutionWithAuthMethod, credential: true },
    });
    res.json(await Promise.all(environnements.map(toApi)));
  })
);

environnementsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const environnement = await prisma.environnement.findUnique({
      where: { id: req.params.id },
      include: { client: true, solution: solutionWithAuthMethod, credential: true },
    });
    if (!environnement) throw notFound("Environnement");
    res.json(await toApi(environnement));
  })
);

environnementsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const data = createEnvironnementSchema.parse(req.body);

    const client = await prisma.client.findUnique({ where: { id: data.clientId } });
    if (!client) throw badRequest("Client inconnu");

    const solution = await prisma.solution.findUnique({
      where: { id: data.solutionId },
      include: { authMethod: true },
    });
    if (!solution) throw badRequest("Solution inconnue");

    const authDefinition = parseAuthDefinition(solution.authMethod.definition);
    const encrypted = validateAndEncryptCredentials(authDefinition, data.credentials);

    const created = await prisma.$transaction(async (tx) => {
      const environnement = await tx.environnement.create({
        data: {
          clientId: data.clientId,
          solutionId: data.solutionId,
          classification: data.classification,
          nomTenant: data.nomTenant,
          demoTenant: data.demoTenant,
        },
      });
      const credential = await tx.credential.create({
        data: { environnementId: environnement.id, valeurs: encrypted },
      });
      return { ...environnement, client, solution, credential };
    });

    res.status(201).json(await toApi(created));
  })
);

/**
 * Test d'authentification AVANT création (« Créer et tester »).
 *
 * Rien n'est écrit : les credentials sont utilisés en mémoire le temps de l'appel puis
 * abandonnés. C'est ce qui permet, en cas d'échec, de renvoyer l'utilisateur corriger sa
 * saisie sans avoir laissé derrière lui un environnement à demi configuré.
 *
 * Les credentials transitent dans le corps de la requête, exactement comme pour la création
 * elle-même — aucune exposition nouvelle. La réponse, elle, passe par la sanitisation
 * habituelle du health check : aucun secret n'y figure, même dans les URL affichées.
 *
 * Déclaré AVANT `/:id` : monté après, Express ferait correspondre « test-connection » au
 * paramètre d'identifiant.
 */
environnementsRouter.post(
  "/test-connection",
  asyncHandler(async (req, res) => {
    const data = testConnectionSchema.parse(req.body);

    const solution = await prisma.solution.findUnique({
      where: { id: data.solutionId },
      include: { authMethod: true },
    });
    if (!solution) throw badRequest("Solution inconnue");

    // Mêmes contrôles de complétude qu'à la création : un champ obligatoire manquant doit se
    // dire comme tel, pas se traduire en échec d'authentification obscur.
    const authDefinition = parseAuthDefinition(solution.authMethod.definition);
    validateAndEncryptCredentials(authDefinition, data.credentials);

    const result = await runCheckForTarget({
      solution,
      nomTenant: data.nomTenant,
      demoTenant: data.demoTenant,
      credentials: data.credentials,
      // Sans clé de cache : l'environnement n'existe pas encore, le jeton n'est pas gardé.
    });

    res.json(result);
  })
);

environnementsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const data = updateEnvironnementSchema.parse(req.body);

    const existing = await prisma.environnement.findUnique({
      where: { id: req.params.id },
      include: { solution: solutionWithAuthMethod, credential: true },
    });
    if (!existing || !existing.solution) throw notFound("Environnement");

    const { credentials, ...fields } = data;

    const updated = await prisma.$transaction(async (tx) => {
      const environnement = await tx.environnement.update({ where: { id: existing.id }, data: fields });

      let credential = existing.credential;
      if (credentials !== undefined) {
        const authDefinition = parseAuthDefinition(existing.solution!.authMethod.definition);
        // Anciennes valeurs illisibles : on repart de zéro, la saisie doit alors être complète.
        const current = (existing.credential && decryptOrNull(() => decryptCredentials(existing.credential!.valeurs))) || {};
        const merged = { ...current, ...credentials };
        const encrypted = validateAndEncryptCredentials(authDefinition, merged);
        credential = await tx.credential.upsert({
          where: { environnementId: existing.id },
          create: { environnementId: existing.id, valeurs: encrypted },
          update: { valeurs: encrypted },
        });
      }

      return { ...environnement, client: undefined, solution: existing.solution, credential };
    });

    // Tenant, démo ou credentials ont pu changer : le jeton en cache ne vaut plus.
    clearCachedToken(existing.id);
    res.json(await toApi(updated));
  })
);

/**
 * Suppression franche d'un environnement.
 *
 * Il manquait : on ne pouvait que le désactiver, ce qui laisse en base un tenant qu'on ne
 * veut plus — et surtout ses CREDENTIALS. Désactiver masque, supprimer efface : les deux
 * gestes sont distincts et l'un ne remplace pas l'autre.
 *
 * Aucune confirmation « en cascade » ici, contrairement au Client : rien ne conserve de
 * référence persistante vers un environnement hormis son `Credential` (FK `onDelete:
 * Cascade`, donc effacé avec lui). Les tableaux de bord, le catalogue et les opérations en
 * masse ne le citent qu'au moment d'exécuter — jamais en base. L'avertissement sur les
 * secrets perdus est porté par l'écran, là où il se lit.
 */
environnementsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const existing = await prisma.environnement.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound("Environnement");
    await prisma.environnement.delete({ where: { id: existing.id } });
    clearCachedToken(existing.id);
    res.status(204).send();
  })
);
