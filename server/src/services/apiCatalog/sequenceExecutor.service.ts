import { badRequest } from "../../lib/httpError";
import { getByPath } from "../../lib/objectPath";
import { msg } from "../../lib/i18nMessage";
import { prisma } from "../../lib/prisma";
import type { ApiRequestDefinition, SequenceStep } from "../../schemas/apiCatalog.schema";
import { getConfirmMethods, getMaxIterationItems } from "../appSettings.service";
import {
  executePreparedRequest,
  loadEnvironnementExecutionContext,
  prepareApiRequest,
  type EnvironnementExecutionContext,
  type ExecutionResult,
  type ExecutionStep,
} from "./executor.service";
import { requestToDefinition } from "./serialization";
import { resolveRequiresConfirmation } from "./validation";

/**
 * Orchestrateur de séquences (chaînage / itération).
 *
 * Une séquence = une étape source (produit une collection de lignes) puis des étapes
 * d'itération. Chaque étape référence une REQUÊTE existante du catalogue ; une étape itérée
 * la rejoue UNE FOIS PAR LIGNE, ses paramètres déclarés étant alimentés depuis la ligne
 * courante via `inputBindings`. Le noyau d'exécution d'une requête unitaire est réutilisé
 * tel quel — l'orchestrateur ne fait que l'appeler en boucle et fusionner les sorties.
 *
 * Résilience (décision produit) : l'échec d'un item n'interrompt pas le balayage — la ligne
 * conserve ses champs source, est marquée `__status: "error"`, et l'itération continue. Seul
 * l'échec de l'étape source est fatal (sans elle il n'y a rien à itérer).
 */

/** Appels détail simultanés : ménage les API cibles qui savent rate-limiter (ex. ISC). */
const SEQUENCE_CONCURRENCY = 5;

/** Statut porté par chaque ligne de sortie, pour qu'un balayage puisse isoler les KO. */
export const ROW_STATUS_KEY = "__status";
export const ROW_ERROR_KEY = "__error";

/** Étape résolue : requête chargée + liaisons, prête à exécuter (découplée de la base). */
export type ResolvedSequenceStep = {
  role: "source" | "iterate";
  nom: string;
  request: ApiRequestDefinition;
  /** Tri-état de confirmation de la requête référencée (résolu au moment du run). */
  requiresConfirmationOverride: boolean | null;
  inputBindings: { param: string; fromPath: string }[];
};

export type SequenceRunResult = ExecutionResult & { itemErrors?: number };

export type SequenceOutcome =
  | { confirmationRequired: true; method: string; url: string }
  | { confirmationRequired: false; result: SequenceRunResult };

/**
 * Charge et valide les étapes d'une séquence : chaque requête référencée doit appartenir à
 * la solution, et chaque liaison doit viser un paramètre déclaré de sa requête. Réutilisé
 * par la route d'exécution et par le résolveur de capability.
 */
export async function resolveSequenceSteps(solutionId: string, steps: SequenceStep[]): Promise<ResolvedSequenceStep[]> {
  const requestIds = [...new Set(steps.map((s) => s.requestId))];
  const requests = await prisma.apiRequest.findMany({ where: { id: { in: requestIds } } });
  const byId = new Map(requests.map((r) => [r.id, r]));

  return steps.map((step) => {
    const stored = byId.get(step.requestId);
    if (!stored) throw badRequest("Une étape référence une requête inexistante");
    if (stored.solutionId !== solutionId) {
      throw badRequest("Une étape référence une requête d'une autre solution");
    }
    const definition = requestToDefinition(stored);
    const declared = new Set(definition.params.map((p) => p.cle));
    for (const binding of step.inputBindings) {
      if (!declared.has(binding.param)) {
        throw badRequest(
          `La liaison vise le paramètre « ${binding.param} », non déclaré par la requête « ${stored.nom} »`
        );
      }
    }
    return {
      role: step.role,
      nom: stored.nom,
      request: { ...definition, requiresConfirmation: false },
      requiresConfirmationOverride: stored.requiresConfirmation,
      inputBindings: step.inputBindings,
    };
  });
}

function asRows(extracted: unknown): Record<string, unknown>[] {
  if (Array.isArray(extracted)) {
    return extracted.map((item) => (item && typeof item === "object" ? { ...(item as object) } : { value: item }));
  }
  if (extracted && typeof extracted === "object") return [{ ...(extracted as object) }];
  return [];
}

/** Entrées d'une étape itérée pour une ligne : entrées du run + liaisons résolues (priorité). */
function bindInputs(
  runInputs: Record<string, unknown>,
  bindings: ResolvedSequenceStep["inputBindings"],
  row: Record<string, unknown>
): Record<string, unknown> {
  const inputs = { ...runInputs };
  for (const binding of bindings) inputs[binding.param] = getByPath(row, binding.fromPath);
  return inputs;
}

/** Exécute `task` sur chaque élément avec une concurrence bornée. */
async function mapBounded<T>(items: T[], limit: number, task: (item: T, index: number) => Promise<void>): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      await task(items[index], index);
    }
  });
  await Promise.all(workers);
}

export async function executeSequence(input: {
  environnementId: string;
  steps: ResolvedSequenceStep[];
  inputs: Record<string, unknown>;
  confirmed: boolean;
  context?: EnvironnementExecutionContext;
}): Promise<SequenceOutcome> {
  const context = input.context ?? (await loadEnvironnementExecutionContext(input.environnementId));
  const [source, ...iterateSteps] = input.steps;

  // Portillon de confirmation : la séquence en demande une dès qu'UNE étape le fait (une
  // étape mutante quelque part dans la chaîne). Décidé avant tout appel réseau.
  const confirmMethods = await getConfirmMethods();
  const requiresConfirmation = input.steps.some((step) =>
    resolveRequiresConfirmation(step.request.method, step.requiresConfirmationOverride, confirmMethods)
  );

  const preparedSource = await prepareApiRequest({
    environnementId: input.environnementId,
    request: source.request,
    inputs: input.inputs,
    context,
  });

  if (requiresConfirmation && !input.confirmed) {
    return { confirmationRequired: true, method: preparedSource.method, url: preparedSource.url };
  }

  const startedAt = Date.now();
  const steps: ExecutionStep[] = [];

  const sourceResult = await executePreparedRequest(preparedSource);
  steps.push(...sourceResult.steps);
  // Échec de la source = fatal : on remonte tel quel (statut, message, steps).
  if (sourceResult.status !== "ok") {
    return { confirmationRequired: false, result: { ...sourceResult, steps } };
  }

  let rows: Record<string, unknown>[] = asRows(sourceResult.extracted).map((row) => ({
    ...row,
    [ROW_STATUS_KEY]: "ok",
  }));
  // Configurable (Exécution) : 0 = pas de limite, résolue à chaque exécution (jamais figée en base).
  const maxItems = await getMaxIterationItems();
  let truncated = sourceResult.truncated;
  if (maxItems > 0 && rows.length > maxItems) {
    rows = rows.slice(0, maxItems);
    truncated = true;
  }

  let totalErrors = 0;

  for (const step of iterateSteps) {
    let stepErrors = 0;

    await mapBounded(rows, SEQUENCE_CONCURRENCY, async (row, index) => {
      // Une ligne déjà en erreur sur une étape précédente n'est pas re-sollicitée.
      if (row[ROW_STATUS_KEY] === "error") return;
      try {
        const prepared = await prepareApiRequest({
          environnementId: input.environnementId,
          request: step.request,
          inputs: bindInputs(input.inputs, step.inputBindings, row),
          context,
        });
        const res = await executePreparedRequest(prepared);
        if (res.status !== "ok") {
          rows[index] = { ...row, [ROW_STATUS_KEY]: "error", [ROW_ERROR_KEY]: res.httpStatus ?? res.status };
          stepErrors += 1;
          return;
        }
        const detail = res.extracted;
        const merge =
          detail && typeof detail === "object" && !Array.isArray(detail)
            ? (detail as Record<string, unknown>)
            : { [step.nom]: detail };
        rows[index] = { ...row, ...merge };
      } catch (err) {
        rows[index] = { ...row, [ROW_STATUS_KEY]: "error", [ROW_ERROR_KEY]: (err as Error).message };
        stepErrors += 1;
      }
    });

    totalErrors += stepErrors;
    // Une ligne récapitulative par étape d'itération, pour garder la console lisible même
    // avec des centaines d'items (on n'y déverse pas un step HTTP par appel). method/url
    // vides : l'orchestrateur ne fait pas d'appel propre, il agrège ceux des N itérations.
    steps.push({
      label: msg("apiCatalog.sequence.stepSummary", { name: step.nom, count: rows.length, errors: stepErrors }),
      ok: stepErrors === 0,
      method: "",
      url: "",
      durationMs: 0,
    });
  }

  const okCount = rows.length - rows.filter((row) => row[ROW_STATUS_KEY] === "error").length;
  return {
    confirmationRequired: false,
    result: {
      status: "ok",
      durationMs: Date.now() - startedAt,
      rawBody: null,
      extracted: rows,
      itemCount: rows.length,
      itemErrors: totalErrors,
      truncated,
      message: truncated
        ? msg("apiCatalog.sequence.doneTruncated", { total: rows.length, ok: okCount, errors: totalErrors, cap: maxItems })
        : msg("apiCatalog.sequence.done", { total: rows.length, ok: okCount, errors: totalErrors }),
      steps,
    },
  };
}
