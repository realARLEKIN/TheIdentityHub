import type { FileInput } from "../../schemas/apiCatalog.schema";
import { attendre } from "./wait";
import { elements, evaluer, interpoler } from "./steps";
import crypto from "node:crypto";

import { mapBounded } from "../../lib/concurrency";
import type { I18nMessage } from "../../lib/i18nMessage";
import { getByPath } from "../../lib/objectPath";
import type { BulkStep } from "../../schemas/bulkScenario.schema";
import { getBulkConcurrency } from "../appSettings.service";
import { runCapability } from "../apiCatalog/capabilityResolver.service";
import {
  executePreparedRequest,
  loadEnvironnementExecutionContext,
  prepareApiRequest,
  type EnvironnementExecutionContext,
  type ExecutionResult,
} from "../apiCatalog/executor.service";
import { executeSequence, resolveSequenceSteps } from "../apiCatalog/sequenceExecutor.service";
import { parseSequenceSteps } from "../apiCatalog/serialization";
import { prisma } from "../../lib/prisma";
import type { ScenarioPlan, StepPlan } from "./plan.service";

/**
 * Moteur d'exécution d'une opération en masse.
 *
 * Chaque LIGNE du fichier rejoue la chaîne d'étapes du scénario ; les lignes sont indépendantes
 * et traitées en parallèle borné. Rien n'est persisté : les lignes vivent dans l'état du run,
 * en mémoire, et disparaissent avec lui.
 *
 * Une même ligne peut traverser PLUSIEURS solutions : le lot retient un environnement par
 * solution, et chaque étape s'exécute dans le contexte de la sienne.
 */

export type RunStatus = "running" | "done" | "cancelled";

export type RowFailure = {
  /** Numéro de ligne du fichier, tel que l'utilisateur le voit (1 = première ligne de données). */
  row: number;
  stepIndex: number;
  /** Chemin de l'étape dans l'arbre (`2.then.0`) : situe l'échec sur le schéma du scénario. */
  path?: string;
  stepLabel: string;
  /** Solution qui a refusé — utile dès qu'un scénario en traverse plusieurs. */
  solutionName?: string;
  httpStatus?: number;
  /** Message à plat, seul écrit dans le CSV téléchargé (qui ne connaît aucune langue). */
  message: string;
  /** Même motif, traduisible : l'écran affiche une phrase, pas une clé. */
  i18n?: I18nMessage;
};

export type StepStats = { ok: number; failed: number; then?: number; else?: number };

/** Incrémente un compteur d'étape (une étape de boucle compte chaque passage). */
export function compter(state: { progress: { stepStats: Record<string, StepStats> } }, path: string, champ: keyof StepStats) {
  const c = (state.progress.stepStats[path] ??= { ok: 0, failed: 0 });
  c[champ] = (c[champ] ?? 0) + 1;
}

export type RunProgress = {
  runId: string;
  status: RunStatus;
  simulate: boolean;
  totalRows: number;
  processedRows: number;
  okRows: number;
  failedRows: number;
  /** Lignes terminées par une étape « arrêt » en mode ignoré : ni réussies, ni en échec. */
  skippedRows: number;
  /**
   * Compteurs par étape (clé : chemin) — combien de passages ont réussi ou échoué, et pour une
   * condition combien de lignes ont pris chaque branche. C'est ce qui montre OÙ un lot casse.
   */
  stepStats: Record<string, StepStats>;
  /** Appels réellement émis, et appels évités par la mémoïsation des recherches. */
  callsMade: number;
  callsSaved: number;
  /** Nombre de fois où un tenant a répondu 429 (le lot a ralenti). */
  throttled: number;
  startedAt: number;
  finishedAt?: number;
  /** Échecs au fil de l'eau (plafonnés pour l'affichage ; le CSV d'échecs, lui, est complet). */
  failures: RowFailure[];
  stoppedByCircuitBreaker: boolean;
};

type RowResult = {
  row: number;
  source: Record<string, string>;
  outputs: Record<string, string>;
  ok: boolean;
  /** Ligne terminée par une étape « arrêt » (ignorée). */
  skipped?: boolean;
  failure?: RowFailure;
  /** Mode simulation : l'appel résolu, sans valeur d'en-tête. */
  simulated?: { step: string; method: string; url: string; headerNames: string[]; body?: string }[];
};

type RunState = {
  progress: RunProgress;
  results: RowResult[];
  cancelled: boolean;
  abonnes: Set<(progress: RunProgress) => void>;
  /** Purge automatique : un run oublié ne doit pas retenir ses lignes indéfiniment. */
  purgeAt: number;
};

const runs = new Map<string, RunState>();

/** Au-delà, l'affichage ne suit plus : le CSV d'échecs reste exhaustif. */
const MAX_FAILURES_AFFICHEES = 500;
/** Un run terminé est oublié au bout de 30 minutes (ses lignes avec lui). */
const RETENTION_MS = 30 * 60 * 1000;

function purger() {
  const maintenant = Date.now();
  for (const [id, state] of runs) {
    if (state.progress.status !== "running" && maintenant > state.purgeAt) runs.delete(id);
  }
}

export function getRun(runId: string): RunState | undefined {
  purger();
  return runs.get(runId);
}

export function cancelRun(runId: string): boolean {
  const state = runs.get(runId);
  if (!state || state.progress.status !== "running") return false;
  state.cancelled = true;
  return true;
}

export function subscribe(runId: string, ecouteur: (progress: RunProgress) => void): () => void {
  const state = runs.get(runId);
  if (!state) return () => {};
  state.abonnes.add(ecouteur);
  ecouteur(state.progress);
  return () => state.abonnes.delete(ecouteur);
}

function publier(state: RunState) {
  for (const ecouteur of state.abonnes) ecouteur(state.progress);
}

/** Méthodes sûres : seules celles-là peuvent être mémoïsées (rejouer un POST créerait un doublon). */
const METHODES_SURES = new Set(["GET", "HEAD"]);

/**
 * Préfixe des valeurs que seule une exécution réelle pourrait connaître (sortie d'une étape
 * précédente). Visible à dessein dans l'aperçu : l'utilisateur doit voir OÙ la valeur se
 * substituera, sans croire qu'elle a été calculée.
 */
export const MARQUEUR_SIMULATION = "«";

function valeurEntree(
  mapping: BulkStep["mappings"][number] | undefined,
  row: Record<string, string>,
  alias: Record<string, string>
): string | undefined {
  if (!mapping) return undefined;
  switch (mapping.source.kind) {
    case "column":
      return row[mapping.source.name];
    case "output":
      return alias[mapping.source.alias];
    case "constant":
      return mapping.source.value;
  }
}

/**
 * Entrées d'une étape pour une ligne donnée : colonnes, sorties précédentes et valeurs fixes.
 * Pour un paramètre `file`, la valeur est un NOM de fichier, cherché parmi les fichiers joints
 * au lot ; un nom introuvable fait échouer la ligne en le nommant.
 */
function construireEntrees(
  step: BulkStep,
  plan: StepPlan,
  row: Record<string, string>,
  alias: Record<string, string>,
  files: Map<string, FileInput>
): Record<string, unknown> {
  const parCle = new Map(step.mappings.map((m) => [m.param, m]));
  const entrees: Record<string, unknown> = {};
  for (const param of plan.params) {
    const value = valeurEntree(parCle.get(param.key), row, alias);
    if (value === undefined || value === "") continue;
    if (param.type === "file") {
      const fichier = files.get(value.trim());
      if (!fichier) throw new Error(`File "${value}" is not attached to the run (parameter ${param.key})`);
      entrees[param.key] = fichier;
    } else {
      entrees[param.key] = value;
    }
  }
  return entrees;
}

export type RunInput = {
  scenario: { name: string; steps: BulkStep[] };
  plan: ScenarioPlan;
  rows: Record<string, string>[];
  simulate: boolean;
  stopAfterConsecutiveErrors?: number | null;
  /** Fichiers joints, en mémoire le temps du lot seulement (jamais dans l'état conservé). */
  files?: FileInput[];
};

export async function startBulkRun(input: RunInput): Promise<string> {
  const runId = crypto.randomUUID();
  const state: RunState = {
    progress: {
      runId,
      status: "running",
      simulate: input.simulate,
      totalRows: input.rows.length,
      processedRows: 0,
      okRows: 0,
      failedRows: 0,
      skippedRows: 0,
      stepStats: {},
      callsMade: 0,
      callsSaved: 0,
      throttled: 0,
      startedAt: Date.now(),
      failures: [],
      stoppedByCircuitBreaker: false,
    },
    results: [],
    cancelled: false,
    abonnes: new Set(),
    purgeAt: Date.now() + RETENTION_MS,
  };
  runs.set(runId, state);

  // Lancé sans être attendu : l'appelant reçoit le runId et suit la progression par le flux
  // d'événements. Toute erreur inattendue termine le run proprement.
  void executer(state, input).catch((e) => {
    state.progress.failures.unshift({
      row: 0,
      stepIndex: -1,
      stepLabel: "",
      message: e instanceof Error ? e.message : String(e),
    });
    terminer(state);
  });

  return runId;
}

function terminer(state: RunState) {
  state.progress.status = state.cancelled
    ? "cancelled"
    : state.progress.status === "running"
      ? "done"
      : state.progress.status;
  state.progress.finishedAt = Date.now();
  state.purgeAt = Date.now() + RETENTION_MS;
  publier(state);
}

async function executer(state: RunState, input: RunInput) {
  const concurrence = await getBulkConcurrency();

  /*
   * Un contexte d'exécution par ENVIRONNEMENT retenu (authentification, URL de base). Une étape
   * s'exécute dans celui de sa solution : c'est ce qui permet à une même ligne de traverser
   * deux plateformes.
   */
  const contextes = new Map<string, EnvironnementExecutionContext>();
  for (const environmentId of new Set(input.plan.steps.map((s) => s.environmentId).filter(Boolean))) {
    contextes.set(environmentId!, await loadEnvironnementExecutionContext(environmentId!));
  }

  /**
   * Mémoïsation des recherches : une étape SÛRE (GET/HEAD) appelée avec les mêmes entrées n'est
   * jouée qu'une fois pour tout le lot. Sur 5 000 lignes et 50 valeurs distinctes, 50 appels au
   * lieu de 5 000. Jamais pour une méthode mutante : rejouer un POST créerait un doublon.
   */
  const memo = new Map<string, Promise<ExecutionResult>>();
  const fichiers = new Map((input.files ?? []).map((f) => [f.name, f]));
  let echecsConsecutifs = 0;
  const parChemin = new Map(input.plan.steps.map((p) => [p.path, p]));

  await mapBounded(input.rows, concurrence, async (row, index) => {
    if (state.cancelled || state.progress.stoppedByCircuitBreaker) return;

    const numero = index + 1;
    const alias: Record<string, string> = {};
    const resultat: RowResult = {
      row: numero,
      source: row,
      outputs: {},
      ok: true,
      simulated: input.simulate ? [] : undefined,
    };

    const echouer = (plan: StepPlan, message: string, httpStatus?: number, i18n?: I18nMessage) => {
      resultat.ok = false;
      resultat.failure = {
        row: numero,
        stepIndex: plan.index,
        path: plan.path,
        stepLabel: plan.label,
        solutionName: plan.solution?.name,
        httpStatus,
        message,
        i18n,
      };
      compter(state, plan.path, "failed");
    };

    /** Rejoue une liste d'étapes pour la ligne ; `true` = la ligne s'arrête là. */
    const jouer = async (steps: BulkStep[], prefixe: string): Promise<boolean> => {
      for (const [i, step] of steps.entries()) {
        if (state.cancelled) return true;
        const path = prefixe ? `${prefixe}.${i}` : String(i);
        const plan = parChemin.get(path);
        if (!plan) throw new Error(`Step ${path} missing from the plan`);
        const t = step.target;

        // --- Étapes de flux : évaluées localement, rien n'est appelé ----------------------
        if (t.kind === "condition") {
          const vrai = evaluer(t.operator, interpoler(t.left, row, alias), interpoler(t.right, row, alias));
          compter(state, path, "ok");
          compter(state, path, vrai ? "then" : "else");
          if (await jouer(vrai ? t.then : t.else, `${path}.${vrai ? "then" : "else"}`)) return true;
          continue;
        }
        if (t.kind === "forEach") {
          compter(state, path, "ok");
          for (const item of elements(t.items, t.separator, row, alias)) {
            alias[t.as] = item;
            if (await jouer(t.steps, `${path}.steps`)) return true;
          }
          continue;
        }
        if (t.kind === "set") {
          alias[t.as] = interpoler(t.value, row, alias);
          Object.assign(resultat.outputs, alias);
          compter(state, path, "ok");
          continue;
        }
        if (t.kind === "stop") {
          if (t.outcome === "failed") echouer(plan, "Row stopped by a Stop row step (outcome: failed)");
          else {
            resultat.skipped = true;
            compter(state, path, "ok");
          }
          return true;
        }

        // --- Appel (ou attente) -----------------------------------------------------------
        try {
          const entrees = construireEntrees(step, plan, row, alias, fichiers);
          const issue = await jouerEtape({
            state,
            step,
            plan,
            entrees,
            context: plan.environmentId ? contextes.get(plan.environmentId) : undefined,
            simulate: input.simulate,
            memo,
            resultat,
          });

          if (issue.ok) {
            for (const output of step.outputs) {
              if (input.simulate) {
                // Rien n'a été envoyé : la valeur réelle est inconnue. Un marqueur visible garde
                // les étapes suivantes résolvables — sans lui, l'aperçu échouerait sur TOUT
                // scénario chaîné, alors que montrer la chaîne entière est précisément son rôle.
                alias[output.as] = `${MARQUEUR_SIMULATION}${output.as}»`;
                continue;
              }
              const value = getByPath(issue.extracted, output.fromPath);
              if (value !== undefined && value !== null) alias[output.as] = String(value);
            }
            Object.assign(resultat.outputs, alias);
            compter(state, path, "ok");
          } else {
            echouer(plan, issue.message, issue.httpStatus, issue.i18n);
            if (step.onError === "stopRow") return true;
          }
        } catch (e) {
          echouer(plan, e instanceof Error ? e.message : String(e));
          if (step.onError === "stopRow") return true;
        }
      }
      return false;
    };

    await jouer(input.scenario.steps, "");

    state.results.push(resultat);
    state.progress.processedRows += 1;
    if (resultat.ok) {
      if (resultat.skipped) state.progress.skippedRows += 1;
      else state.progress.okRows += 1;
      echecsConsecutifs = 0;
    } else {
      state.progress.failedRows += 1;
      echecsConsecutifs += 1;
      if (state.progress.failures.length < MAX_FAILURES_AFFICHEES && resultat.failure) {
        state.progress.failures.push(resultat.failure);
      }
      // Coupe-circuit : une URL fausse ne doit pas produire 5 000 erreurs identiques.
      const seuil = input.stopAfterConsecutiveErrors;
      if (seuil && echecsConsecutifs >= seuil) state.progress.stoppedByCircuitBreaker = true;
    }
    publier(state);
  });

  terminer(state);
}

type IssueEtape =
  | { ok: true; extracted: unknown }
  | { ok: false; httpStatus?: number; message: string; i18n?: I18nMessage };

async function jouerEtape(args: {
  state: RunState;
  step: BulkStep;
  plan: StepPlan;
  entrees: Record<string, unknown>;
  context: EnvironnementExecutionContext | undefined;
  simulate: boolean;
  memo: Map<string, Promise<ExecutionResult>>;
  resultat: RowResult;
}): Promise<IssueEtape> {
  const { state, step, plan, entrees, context, simulate, memo, resultat } = args;

  if (step.target.kind === "wait") {
    // La simulation n'envoie rien : attendre n'y aurait aucun effet à laisser se propager.
    if (!simulate) await attendre(step.target.seconds * 1000, state);
    return { ok: true, extracted: null };
  }

  if (!plan.resolved || !plan.request || !plan.environmentId || !context) {
    return { ok: false, message: `Step not resolved for this run: ${plan.label}` };
  }

  // --- Simulation : tout est résolu, rien n'est envoyé -----------------------------------
  if (simulate) {
    const prepared = await prepareApiRequest({
      environmentId: plan.environmentId,
      request: { ...plan.request.definition, requiresConfirmation: false },
      inputs: entrees,
      context,
    });
    resultat.simulated?.push({
      step: plan.label,
      method: prepared.method,
      url: prepared.url,
      // Les NOMS d'en-têtes suffisent à contrôler l'appel ; les valeurs peuvent porter un secret.
      headerNames: Object.keys(prepared.headers),
      // Avec un fichier, le corps est binaire : l'aperçu en donne la description, jamais le contenu.
      body: typeof prepared.body === "string" ? prepared.body : prepared.bodySummary,
    });
    return { ok: true, extracted: null };
  }

  // La clé inclut l'environnement : deux tenants ne partagent jamais une réponse.
  // Un fichier entre dans la clé par son nom et sa taille, pas par son contenu (base64 volumineux).
  const key = `${plan.environmentId}:${plan.index}:${JSON.stringify(entrees, (_k, v) =>
    v && typeof v === "object" && typeof (v as { base64?: unknown }).base64 === "string"
      ? `file:${(v as { name?: string }).name}:${(v as { base64: string }).base64.length}`
      : v
  )}`;
  const memoisable = plan.method !== undefined && METHODES_SURES.has(plan.method) && !plan.sequence;

  /*
   * On mémoïse la PROMESSE, pas son résultat : les lignes avancent en parallèle, et un cache
   * rempli à la fin de l'appel arriverait trop tard — les lignes d'une même vague auraient déjà
   * toutes lancé la même recherche. En partageant l'appel en cours, la deuxième ligne qui
   * demande la même équipe attend le premier appel au lieu d'en émettre un second.
   */
  const enCours = memoisable ? memo.get(key) : undefined;
  if (enCours) {
    state.progress.callsSaved += 1;
    const cache = await enCours;
    return cache.status === "ok"
      ? { ok: true, extracted: cache.extracted }
      : { ok: false, httpStatus: cache.httpStatus, message: messageDe(cache), i18n: cache.message };
  }

  const promesse = executerAvecReprise({ state, step, plan, entrees, context });
  if (memoisable) memo.set(key, promesse);

  const execution = await promesse;
  if (execution.status === "ok") return { ok: true, extracted: execution.extracted };
  return { ok: false, httpStatus: execution.httpStatus, message: messageDe(execution), i18n: execution.message };
}

/** Exécute la cible ; l'exécuteur ralentit et rejoue lui-même les 429, on en tient le compte. */
async function executerAvecReprise(args: {
  state: RunState;
  step: BulkStep;
  plan: StepPlan;
  entrees: Record<string, unknown>;
  context: EnvironnementExecutionContext;
}): Promise<ExecutionResult> {
  const { state, ...cible } = args;
  const execution = await executerCible(cible);
  const ralentis = execution.throttled ?? 0;
  state.progress.callsMade += 1 + ralentis;
  if (ralentis) {
    state.progress.throttled += ralentis;
    publier(state);
  }
  return execution;
}

/**
 * Motif d'échec à plat, destiné au CSV téléchargé.
 *
 * Volontairement sans clé i18n : le serveur ignore la langue de l'écran, et une clé brute
 * (`apiCatalog.message.httpError`) dans un fichier ouvert par un humain n'apprend rien. Le
 * statut HTTP, lui, se comprend dans toutes les langues ; l'écran, qui sait traduire, affiche
 * la phrase complète à partir du champ `i18n` qui accompagne ce message.
 */
function messageDe(execution: ExecutionResult): string {
  return execution.httpStatus ? `HTTP ${execution.httpStatus}` : execution.status;
}

async function executerCible(args: {
  step: BulkStep;
  plan: StepPlan;
  entrees: Record<string, unknown>;
  context: EnvironnementExecutionContext;
}): Promise<ExecutionResult> {
  const { step, plan, entrees, context } = args;
  const environmentId = plan.environmentId!;

  if (step.target.kind === "capability") {
    const outcome = await runCapability(environmentId, step.target.key, entrees, context, { confirmed: true });
    if (!outcome.covered) {
      throw new Error(`Capability non couverte par cette solution : ${step.target.key}`);
    }
    if (outcome.confirmationRequired) throw new Error("Confirmation requise");
    return outcome.result;
  }

  if (plan.sequence) {
    const sequence = await prisma.apiSequence.findUnique({ where: { id: plan.sequence.id } });
    if (!sequence) throw new Error("Sequence not found");
    const steps = await resolveSequenceSteps(sequence.solutionId, parseSequenceSteps(sequence.steps));
    const outcome = await executeSequence({ environmentId, steps, inputs: entrees, confirmed: true, context });
    if (outcome.confirmationRequired) throw new Error("Confirmation requise");
    return outcome.result;
  }

  const prepared = await prepareApiRequest({
    environmentId,
    request: { ...plan.request!.definition, requiresConfirmation: false },
    inputs: entrees,
    context,
  });
  return executePreparedRequest(prepared);
}

/** Lignes du run, pour les téléchargements (résultat complet, ou échecs seuls). */
export function runRows(runId: string, seulementEchecs: boolean): RowResult[] | null {
  const state = runs.get(runId);
  if (!state) return null;
  return seulementEchecs ? state.results.filter((r) => !r.ok) : state.results;
}
