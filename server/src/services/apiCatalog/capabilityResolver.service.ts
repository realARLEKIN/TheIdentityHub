import type { ApiRequest } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { requestToDefinition, parseSequenceSteps } from "./serialization";
import { resolveRequiresConfirmation } from "./validation";
import { executeSequence, resolveSequenceSteps } from "./sequenceExecutor.service";
import { getConfirmMethods } from "../appSettings.service";
import type { SequenceStep } from "../../schemas/apiCatalog.schema";
import {
  executePreparedRequest,
  loadEnvironnementExecutionContext,
  prepareApiRequest,
  type EnvironnementExecutionContext,
  type ExecutionResult,
} from "./executor.service";

/**
 * Résolveur de capabilities : le pont entre une feature (qui ne connaît qu'une clé de
 * capability, ex. `sources.list`) et l'implémentation concrète d'une Solution.
 *
 * Principe non négociable (cf. Lot 5, section 0.4 du plan) : les features consomment une
 * CAPABILITY, jamais un id de requête. Une Solution qui n'implémente pas une capability
 * donnée n'est JAMAIS une erreur — c'est un état « non couvert » explicite, que les
 * features doivent afficher tel quel.
 */

/**
 * Requête d'une Solution qui implémente une capability, ou `null` si non couverte.
 * Lorsqu'une Solution porte plusieurs requêtes pour la même capability, on retient la
 * plus ancienne (choix déterministe et stable dans le temps).
 */
export async function resolveCapability(solutionId: string, capabilityKey: string): Promise<ApiRequest | null> {
  const capability = await prisma.apiCapability.findUnique({ where: { key: capabilityKey } });
  if (!capability) return null;

  return prisma.apiRequest.findFirst({
    where: { solutionId, capabilityId: capability.id },
    orderBy: { createdAt: "asc" },
  });
}

/** Séquence d'une Solution implémentant une capability, ou `null`. */
export async function resolveCapabilitySequence(
  solutionId: string,
  capabilityKey: string
): Promise<{ id: string; name: string; steps: SequenceStep[] } | null> {
  const capability = await prisma.apiCapability.findUnique({ where: { key: capabilityKey } });
  if (!capability) return null;

  const sequence = await prisma.apiSequence.findFirst({
    where: { solutionId, capabilityId: capability.id },
    orderBy: { createdAt: "asc" },
  });
  if (!sequence) return null;

  return { id: sequence.id, name: sequence.name, steps: parseSequenceSteps(sequence.steps) };
}

/**
 * La capability demande-t-elle une confirmation ? Résolu SANS aucun appel réseau (lecture
 * en base seulement) : permet à un consommateur qui en exécute plusieurs (un dashboard) de
 * décider du portillon avant de déclencher la moindre requête.
 */
export async function capabilityRequiresConfirmation(solutionId: string, capabilityKey: string): Promise<boolean> {
  const confirmMethods = await getConfirmMethods();

  const request = await resolveCapability(solutionId, capabilityKey);
  if (request) return resolveRequiresConfirmation(request.method, request.requiresConfirmation, confirmMethods);

  const sequence = await resolveCapabilitySequence(solutionId, capabilityKey);
  if (!sequence) return false;
  const steps = await resolveSequenceSteps(solutionId, sequence.steps);
  return steps.some((step) =>
    resolveRequiresConfirmation(step.request.method, step.requiresConfirmationOverride, confirmMethods)
  );
}

/**
 * Résultat d'un `runCapability` : non couvert, en attente de confirmation, ou exécuté.
 *
 * `confirmationRequired` est un état à part entière et non une erreur : les features qui
 * n'ont pas d'UI de confirmation (balayages, health check) doivent l'afficher tel quel
 * plutôt que d'exécuter la requête.
 */
export type CapabilityRunOutcome =
  | { covered: false; solutionId: string }
  | {
      covered: true;
      confirmationRequired: true;
      request: { id: string; name: string };
      method: string;
      url: string;
    }
  | { covered: true; confirmationRequired?: false; request: { id: string; name: string }; result: ExecutionResult };

/**
 * Exécute la capability d'une Solution sur un Environnement donné.
 * - Non couvert → `{ covered: false }`, jamais une exception.
 * - Couvert → prépare puis exécute la requête via le noyau d'exécution partagé
 *   (mêmes garanties de sanitisation des steps et d'absence de credential dans le contexte).
 */
export async function runCapability(
  environmentId: string,
  capabilityKey: string,
  inputs: Record<string, unknown> = {},
  context?: EnvironnementExecutionContext,
  options: { confirmed?: boolean } = {}
): Promise<CapabilityRunOutcome> {
  const ctx = context ?? (await loadEnvironnementExecutionContext(environmentId));

  // Une capability est implémentée par une requête unitaire OU par une séquence. On tente
  // la requête d'abord ; à défaut, une séquence (chaînage/itération). Les deux exposent la
  // même forme de sortie, donc le comparateur / health check / dashboard ne voient pas la
  // différence.
  const request = await resolveCapability(ctx.solutionId, capabilityKey);
  if (request) {
    const confirmMethods = await getConfirmMethods();
    const requiresConfirmation = resolveRequiresConfirmation(request.method, request.requiresConfirmation, confirmMethods);

    const prepared = await prepareApiRequest({
      environmentId,
      request: { ...requestToDefinition(request), requiresConfirmation },
      inputs,
      context: ctx,
    });

    // Le réglage de confirmation s'applique à TOUTE consommation d'une capability, pas
    // seulement au runner du catalogue : une requête soumise à confirmation n'est jamais
    // déclenchée en arrière-plan par le comparateur, un balayage ou le health check.
    if (prepared.requiresConfirmation && !options.confirmed) {
      return {
        covered: true,
        confirmationRequired: true,
        request: { id: request.id, name: request.name },
        method: prepared.method,
        url: prepared.url,
      };
    }

    const result = await executePreparedRequest(prepared);
    return { covered: true, request: { id: request.id, name: request.name }, result };
  }

  const sequence = await resolveCapabilitySequence(ctx.solutionId, capabilityKey);
  if (!sequence) return { covered: false, solutionId: ctx.solutionId };

  const resolvedSteps = await resolveSequenceSteps(ctx.solutionId, sequence.steps);
  const outcome = await executeSequence({
    environmentId,
    steps: resolvedSteps,
    inputs,
    confirmed: !!options.confirmed,
    context: ctx,
  });
  if (outcome.confirmationRequired) {
    return {
      covered: true,
      confirmationRequired: true,
      request: { id: sequence.id, name: sequence.name },
      method: outcome.method,
      url: outcome.url,
    };
  }
  return { covered: true, request: { id: sequence.id, name: sequence.name }, result: outcome.result };
}
