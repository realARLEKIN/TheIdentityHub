import { prisma } from "../../lib/prisma";
import type { BulkStep } from "../../schemas/bulkScenario.schema";
import type { ApiRequestDefinition } from "../../schemas/apiCatalog.schema";
import { getConfirmMethods } from "../appSettings.service";
import { resolveCapability, resolveCapabilitySequence } from "../apiCatalog/capabilityResolver.service";
import { parseSequenceSteps, requestToDefinition } from "../apiCatalog/serialization";
import { resolveRequiresConfirmation } from "../apiCatalog/validation";
import { aplatir, parcourir, referencesDe } from "./steps";

/**
 * Plan d'exécution d'un scénario : ce que chaque étape va réellement appeler, SUR QUELLE
 * SOLUTION, ce qu'elle exige en entrée, et ce qui manque.
 *
 * C'est la pièce centrale de la validation « ce lot peut-il partir ? » : elle répond AVANT tout
 * appel réseau, et sert aussi bien à l'écran (aperçu des étapes, en-têtes manquants) qu'au
 * moteur (résoudre les cibles une seule fois pour tout le lot).
 *
 * Un scénario n'étant rattaché à aucune solution, c'est le LOT qui décide : les environnements
 * retenus apportent chacun leur solution, et chaque étape est résolue contre la sienne.
 */

/** Un environnement retenu pour le lot, avec la solution qu'il apporte. */
export type EnvironnementDuLot = {
  id: string;
  solutionId: string;
  solutionName: string;
  clientName: string | null;
  classification: string;
  tenantName: string;
};

export type ParamNeed = {
  key: string;
  label: string;
  type: string;
  required: boolean;
  /** Ce qui l'alimente, ou `null` si rien ne l'alimente. */
  fedBy:
    | { kind: "column"; name: string }
    | { kind: "output"; alias: string }
    // La valeur fixe est rendue pour un paramètre `file` : c'est un NOM de fichier que l'écran
    // doit retrouver parmi les fichiers joints avant de lancer.
    | { kind: "constant"; value?: string }
    | { kind: "default" }
    | null;
};

export type StepPlan = {
  /** Rang dans l'ordre de parcours de l'arbre (profondeur d'abord). */
  index: number;
  /** Chemin de l'étape dans l'arbre (`2`, `2.then.0`…) : clé des compteurs et des échecs. */
  path: string;
  /** Profondeur d'imbrication (0 = niveau principal). */
  depth: number;
  /** Libellé affiché : nom de l'étape, sinon celui de la cible résolue. */
  label: string;
  target: BulkStep["target"];
  /** `false` si la cible a disparu, si sa solution est hors du lot, ou si le choix est ambigu. */
  resolved: boolean;
  /** Solution qui sert l'étape, et environnement du lot retenu pour elle. */
  solution?: { id: string; name: string };
  environmentId?: string;
  /** Requête réellement exécutée (ou requête source d'une séquence). */
  request?: { id: string; name: string; definition: Omit<ApiRequestDefinition, "requiresConfirmation"> };
  sequence?: { id: string; name: string };
  method?: string;
  requiresConfirmation: boolean;
  params: ParamNeed[];
  /** Paramètres OBLIGATOIRES que rien n'alimente : ils bloquent le lancement. */
  missing: { key: string; label: string }[];
  /** Colonnes citées par les correspondances mais absentes du fichier. */
  unknownColumns: string[];
  /** Solution exigée par la cible, mais dont aucun environnement n'est retenu. */
  missingSolution?: { id: string; name: string };
  /**
   * Capability servie par PLUSIEURS solutions du lot : on ne choisit pas à la place de
   * l'utilisateur sur une opération de masse — l'étape doit épingler sa solution.
   */
  ambiguousSolutions?: { id: string; name: string }[];
  outputs: { as: string; fromPath: string }[];
  onError: BulkStep["onError"];
};

export type ScenarioPlan = {
  steps: StepPlan[];
  /** Le scénario est-il lançable avec ces environnements et ces colonnes ? */
  runnable: boolean;
  /** Toutes les colonnes nécessaires, dans l'ordre d'apparition (aide à préparer le fichier). */
  requiredColumns: string[];
  /** Méthodes HTTP engagées : ce que la confirmation doit annoncer. */
  methods: string[];
  confirmationRequired: boolean;
  /** Solutions réellement impliquées par le plan. */
  solutions: { id: string; name: string }[];
};

/** Requête du catalogue chargée et désérialisée — sa solution est celle qu'elle porte. */
async function chargerRequete(id: string) {
  const request = await prisma.apiRequest.findUnique({ where: { id } });
  if (!request) return null;
  return { row: request, definition: requestToDefinition(request) };
}

/**
 * Entrées déclarées d'une séquence : ce sont les paramètres de son étape SOURCE. Les étapes
 * itérées, elles, sont alimentées par les lignes de la source (liaisons d'entrée), pas par le fichier.
 */
async function chargerSequence(id: string) {
  const sequence = await prisma.apiSequence.findUnique({ where: { id } });
  if (!sequence) return null;
  const steps = parseSequenceSteps(sequence.steps);
  const source = steps.find((s) => s.role === "source") ?? steps[0];
  if (!source) return null;
  const requete = await chargerRequete(source.requestId);
  if (!requete) return null;
  return { sequence, requete };
}

/** Solutions du lot capables de servir une capability, dans l'ordre des environnements retenus. */
async function solutionsQuiImplementent(key: string, environments: EnvironnementDuLot[]) {
  const vues = new Set<string>();
  const capables: EnvironnementDuLot[] = [];
  for (const env of environments) {
    if (vues.has(env.solutionId)) continue;
    vues.add(env.solutionId);
    const requete = await resolveCapability(env.solutionId, key);
    const sequence = requete ? null : await resolveCapabilitySequence(env.solutionId, key);
    if (requete || sequence) capables.push(env);
  }
  return capables;
}

export async function planScenario(
  steps: BulkStep[],
  environments: EnvironnementDuLot[],
  columns: string[]
): Promise<ScenarioPlan> {
  const confirmMethods = await getConfirmMethods();
  const colonnes = new Set(columns);
  const aliasDisponibles = new Set<string>();
  const plans: StepPlan[] = [];
  const requiredColumns: string[] = [];
  const methods = new Set<string>();
  const solutionsImpliquees = new Map<string, string>();
  let confirmationRequired = false;

  // Un seul environnement par solution : le premier retenu pour elle sert toutes ses étapes.
  const envParSolution = new Map<string, EnvironnementDuLot>();
  for (const env of environments) {
    if (!envParSolution.has(env.solutionId)) envParSolution.set(env.solutionId, env);
  }

  const plats: { step: BulkStep; path: string; depth: number }[] = [];
  parcourir(steps, (step, path, depth) => plats.push({ step, path, depth }));

  for (const [index, { step, path, depth }] of plats.entries()) {
    const plan: StepPlan = {
      index,
      path,
      depth,
      label: step.name ?? "",
      target: step.target,
      resolved: false,
      requiresConfirmation: false,
      params: [],
      missing: [],
      unknownColumns: [],
      outputs: step.outputs,
      onError: step.onError,
    };

    // Étapes de flux (attente, condition, boucle, valeur, arrêt) : rien n'est appelé, elles sont
    // toujours résolues. Libellé laissé vide sans nom : l'écran le traduit à partir de `target`.
    const t = step.target;
    if (t.kind === "wait" || t.kind === "condition" || t.kind === "forEach" || t.kind === "set" || t.kind === "stop") {
      plan.resolved = true;
      const gabarits =
        t.kind === "condition" ? [t.left, t.right] : t.kind === "forEach" ? [t.items] : t.kind === "set" ? [t.value] : [];
      // Un nom cité qui n'est pas une sortie déjà produite désigne une colonne du fichier.
      for (const nom of gabarits.flatMap(referencesDe)) {
        if (aliasDisponibles.has(nom)) continue;
        if (!requiredColumns.includes(nom)) requiredColumns.push(nom);
        if (columns.length > 0 && !colonnes.has(nom) && !plan.unknownColumns.includes(nom)) plan.unknownColumns.push(nom);
      }
      if (t.kind === "set" || t.kind === "forEach") aliasDisponibles.add(t.as);
      plans.push(plan);
      continue;
    }

    let definition: Omit<ApiRequestDefinition, "requiresConfirmation"> | null = null;
    let requiresConfirmationBrut: boolean | null = null;
    let solutionId: string | null = null;

    // --- Résolution de la cible -----------------------------------------------------------
    if (step.target.kind === "request") {
      const requete = await chargerRequete(step.target.id);
      if (requete) {
        solutionId = requete.row.solutionId;
        plan.request = { id: requete.row.id, name: requete.row.name, definition: requete.definition };
        plan.label = plan.label || requete.row.name;
        definition = requete.definition;
        requiresConfirmationBrut = requete.row.requiresConfirmation;
      }
    } else if (step.target.kind === "sequence") {
      const sequence = await chargerSequence(step.target.id);
      if (sequence) {
        solutionId = sequence.sequence.solutionId;
        plan.sequence = { id: sequence.sequence.id, name: sequence.sequence.name };
        plan.request = {
          id: sequence.requete.row.id,
          name: sequence.requete.row.name,
          definition: sequence.requete.definition,
        };
        plan.label = plan.label || sequence.sequence.name;
        definition = sequence.requete.definition;
        requiresConfirmationBrut = sequence.requete.row.requiresConfirmation;
      }
    } else if (step.target.kind === "capability") {
      // Capability : servie par une solution du lot. Une épingle restreint le choix.
      const epingle = step.target.solutionId ?? null;
      const candidats = (await solutionsQuiImplementent(step.target.key, environments)).filter(
        (e) => !epingle || e.solutionId === epingle
      );

      if (candidats.length > 1) {
        plan.ambiguousSolutions = candidats.map((e) => ({ id: e.solutionId, name: e.solutionName }));
      } else if (candidats.length === 1) {
        solutionId = candidats[0].solutionId;
        // Requête d'abord, séquence ensuite — même ordre que le résolveur.
        const requete = await resolveCapability(solutionId, step.target.key);
        if (requete) {
          plan.request = { id: requete.id, name: requete.name, definition: requestToDefinition(requete) };
          plan.label = plan.label || `${step.target.key} — ${requete.name}`;
          definition = plan.request.definition;
          requiresConfirmationBrut = requete.requiresConfirmation;
        } else {
          const sequence = await resolveCapabilitySequence(solutionId, step.target.key);
          const requeteSource = sequence ? await chargerSequence(sequence.id) : null;
          if (sequence && requeteSource) {
            plan.sequence = { id: sequence.id, name: sequence.name };
            plan.request = {
              id: requeteSource.requete.row.id,
              name: requeteSource.requete.row.name,
              definition: requeteSource.requete.definition,
            };
            plan.label = plan.label || `${step.target.key} — ${sequence.name}`;
            definition = requeteSource.requete.definition;
            requiresConfirmationBrut = requeteSource.requete.row.requiresConfirmation;
          } else {
            solutionId = null;
          }
        }
      }
      plan.label = plan.label || step.target.key;
    }

    // --- Rattachement au lot ---------------------------------------------------------------
    if (solutionId) {
      const env = envParSolution.get(solutionId);
      const solution = await prisma.solution.findUnique({ where: { id: solutionId }, select: { name: true } });
      plan.solution = { id: solutionId, name: solution?.name ?? solutionId };
      if (env) {
        plan.resolved = true;
        plan.environmentId = env.id;
        solutionsImpliquees.set(solutionId, plan.solution.name);
      } else {
        // La cible existe, mais aucun environnement du lot ne la porte : c'est une dépendance
        // manquante, pas une cible cassée — le message doit le dire autrement.
        plan.missingSolution = plan.solution;
      }
    }

    // --- Besoins en entrée ------------------------------------------------------------------
    if (definition) {
      plan.method = definition.method;
      methods.add(definition.method);
      plan.requiresConfirmation = resolveRequiresConfirmation(
        definition.method,
        requiresConfirmationBrut,
        confirmMethods
      );
      if (plan.requiresConfirmation) confirmationRequired = true;

      const parCle = new Map(step.mappings.map((m) => [m.param, m.source]));
      for (const param of definition.params) {
        const source = parCle.get(param.key);
        let fedBy: ParamNeed["fedBy"] = null;

        if (source?.kind === "column") {
          if (colonnes.has(source.name)) {
            fedBy = { kind: "column", name: source.name };
          } else if (columns.length > 0) {
            // Tant qu'aucun fichier n'est déposé, une colonne n'est pas « absente » : elle est
            // simplement attendue. On ne signale l'absence qu'en présence d'en-têtes réels.
            plan.unknownColumns.push(source.name);
          }
          if (!requiredColumns.includes(source.name)) requiredColumns.push(source.name);
        } else if (source?.kind === "output") {
          // Une sortie ne compte que si une étape PRÉCÉDENTE la produit.
          if (aliasDisponibles.has(source.alias)) fedBy = { kind: "output", alias: source.alias };
        } else if (source?.kind === "constant") {
          fedBy = param.type === "file" ? { kind: "constant", value: source.value } : { kind: "constant" };
        } else if (param.defaultValue !== undefined && param.defaultValue !== null && param.defaultValue !== "") {
          fedBy = { kind: "default" };
        }

        plan.params.push({
          key: param.key,
          label: param.label,
          type: param.type,
          required: param.required,
          fedBy,
        });
        if (param.required && fedBy === null) plan.missing.push({ key: param.key, label: param.label });
      }
    }

    for (const output of step.outputs) aliasDisponibles.add(output.as);
    plans.push(plan);
  }

  /*
   * Sans en-têtes, un scénario qui LIT des colonnes n'est qu'un aperçu de ses étapes : rien ne
   * dit encore que le fichier les fournira, il ne se déclare donc pas lançable.
   *
   * Un scénario qui n'en lit AUCUNE n'a, lui, pas besoin de fichier : ses paramètres viennent de
   * constantes, de valeurs par défaut ou des sorties d'étapes précédentes — une première étape
   * peut lister les éléments sur lesquels les suivantes opèrent. Le plan est alors déjà exact
   * sans en-têtes, et l'exiger revenait à demander un fichier vide pour pouvoir lancer.
   */
  const runnable =
    (columns.length > 0 || requiredColumns.length === 0) &&
    plans.every((s) => s.resolved && s.missing.length === 0 && s.unknownColumns.length === 0);

  return {
    steps: plans,
    runnable,
    requiredColumns,
    methods: [...methods],
    confirmationRequired,
    solutions: [...solutionsImpliquees].map(([id, name]) => ({ id, name })),
  };
}

/**
 * Ce qu'un scénario EXIGE, indépendamment de tout lot : les solutions de ses cibles nommées, et
 * les capabilities qu'il consomme. Sert à ne proposer à un client que les scénarios que ses
 * environnements peuvent réellement servir.
 */
export async function besoinsDuScenario(steps: BulkStep[]): Promise<{
  solutionIds: string[];
  capabilityKeys: { key: string; solutionId: string | null }[];
}> {
  const solutionIds = new Set<string>();
  const capabilityKeys: { key: string; solutionId: string | null }[] = [];

  for (const step of aplatir(steps)) {
    if (step.target.kind === "request") {
      const row = await prisma.apiRequest.findUnique({ where: { id: step.target.id }, select: { solutionId: true } });
      if (row) solutionIds.add(row.solutionId);
    } else if (step.target.kind === "sequence") {
      const row = await prisma.apiSequence.findUnique({ where: { id: step.target.id }, select: { solutionId: true } });
      if (row) solutionIds.add(row.solutionId);
    } else if (step.target.kind === "capability") {
      capabilityKeys.push({ key: step.target.key, solutionId: step.target.solutionId ?? null });
      if (step.target.solutionId) solutionIds.add(step.target.solutionId);
    }
  }

  return { solutionIds: [...solutionIds], capabilityKeys };
}

/**
 * Un client peut-il faire tourner ce scénario ? Oui si ses environnements couvrent toutes les
 * solutions nommées par les étapes, et si chaque capability consommée est implémentée par au
 * moins l'une d'elles.
 */
export async function disponibilitePourClient(
  steps: BulkStep[],
  solutionsDuClient: { id: string; name: string }[]
): Promise<{ runnable: boolean; missingSolutions: string[]; missingCapabilities: string[] }> {
  const besoins = await besoinsDuScenario(steps);
  const dispo = new Map(solutionsDuClient.map((s) => [s.id, s.name]));

  const missingSolutions: string[] = [];
  for (const id of besoins.solutionIds) {
    if (!dispo.has(id)) {
      const solution = await prisma.solution.findUnique({ where: { id }, select: { name: true } });
      missingSolutions.push(solution?.name ?? id);
    }
  }

  const missingCapabilities: string[] = [];
  for (const { key, solutionId } of besoins.capabilityKeys) {
    const candidates = solutionId ? solutionsDuClient.filter((s) => s.id === solutionId) : solutionsDuClient;
    let couverte = false;
    for (const solution of candidates) {
      if ((await resolveCapability(solution.id, key)) || (await resolveCapabilitySequence(solution.id, key))) {
        couverte = true;
        break;
      }
    }
    if (!couverte && !missingCapabilities.includes(key)) missingCapabilities.push(key);
  }

  return {
    runnable: missingSolutions.length === 0 && missingCapabilities.length === 0,
    missingSolutions,
    missingCapabilities,
  };
}
