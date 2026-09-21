import { prisma } from "../../lib/prisma";
import type { CsvFlowStep } from "../../schemas/csvFlow.schema";
import type { ApiRequestDefinition } from "../../schemas/apiCatalog.schema";
import { getConfirmMethods } from "../appSettings.service";
import { resolveCapability, resolveCapabilitySequence } from "../apiCatalog/capabilityResolver.service";
import { parseSequenceSteps, requestToDefinition } from "../apiCatalog/serialization";
import { resolveRequiresConfirmation } from "../apiCatalog/validation";

/**
 * Plan d'exécution d'un flux CSV : ce que chaque étape va réellement appeler, ce qu'elle
 * exige en entrée, et ce qui manque.
 *
 * C'est la pièce centrale de la validation « le CSV peut-il faire tourner ce flux ? » : elle
 * répond AVANT tout appel réseau, et sert aussi bien à l'écran d'exécution (afficher les
 * en-têtes manquants) qu'au moteur (résoudre les cibles une seule fois pour tout le lot).
 */

export type ParamNeed = {
  cle: string;
  label: string;
  type: string;
  required: boolean;
  /** Ce qui l'alimente, ou `null` si rien ne l'alimente. */
  fedBy: { kind: "column"; name: string } | { kind: "output"; alias: string } | { kind: "constant" } | { kind: "default" } | null;
};

export type StepPlan = {
  index: number;
  /** Libellé affiché : nom de l'étape, sinon celui de la cible résolue. */
  label: string;
  target: CsvFlowStep["target"];
  /** `false` si la Solution n'implémente pas la capability, ou si la cible a disparu. */
  resolved: boolean;
  /** Requête réellement exécutée (ou requête source d'une séquence). */
  request?: { id: string; nom: string; definition: Omit<ApiRequestDefinition, "requiresConfirmation"> };
  /** Séquence exécutée, le cas échéant. */
  sequence?: { id: string; nom: string };
  method?: string;
  requiresConfirmation: boolean;
  params: ParamNeed[];
  /** Paramètres OBLIGATOIRES que rien n'alimente : ils bloquent le lancement. */
  missing: { cle: string; label: string }[];
  /** Colonnes citées par les correspondances mais absentes du fichier. */
  unknownColumns: string[];
  outputs: { as: string; fromPath: string }[];
  onError: CsvFlowStep["onError"];
};

export type FlowPlan = {
  steps: StepPlan[];
  /** Le flux est-il lançable avec ces colonnes ? */
  runnable: boolean;
  /** Toutes les colonnes nécessaires, dans l'ordre d'apparition (aide à préparer le fichier). */
  requiredColumns: string[];
  /** Méthodes HTTP engagées : ce que la confirmation doit annoncer. */
  methods: string[];
  confirmationRequired: boolean;
};

/** Requête du catalogue chargée et désérialisée, avec la Solution vérifiée. */
async function chargerRequete(id: string, solutionId: string) {
  const request = await prisma.apiRequest.findUnique({ where: { id } });
  if (!request || request.solutionId !== solutionId) return null;
  return { row: request, definition: requestToDefinition(request) };
}

/**
 * Entrées déclarées d'une séquence : ce sont les paramètres de son étape SOURCE. Les étapes
 * itérées, elles, sont alimentées par les lignes de la source (liaisons d'entrée), pas par le CSV.
 */
async function chargerSequence(id: string, solutionId: string) {
  const sequence = await prisma.apiSequence.findUnique({ where: { id } });
  if (!sequence || sequence.solutionId !== solutionId) return null;
  const steps = parseSequenceSteps(sequence.steps);
  const source = steps.find((s) => s.role === "source") ?? steps[0];
  if (!source) return null;
  const requete = await chargerRequete(source.requestId, solutionId);
  if (!requete) return null;
  return { sequence, steps, requete };
}

export async function planFlow(
  flow: { solutionId: string; steps: CsvFlowStep[] },
  columns: string[]
): Promise<FlowPlan> {
  const confirmMethods = await getConfirmMethods();
  const colonnes = new Set(columns);
  const aliasDisponibles = new Set<string>();
  const steps: StepPlan[] = [];
  const requiredColumns: string[] = [];
  const methods = new Set<string>();
  let confirmationRequired = false;

  for (const [index, step] of flow.steps.entries()) {
    const plan: StepPlan = {
      index,
      label: step.nom ?? "",
      target: step.target,
      resolved: false,
      requiresConfirmation: false,
      params: [],
      missing: [],
      unknownColumns: [],
      outputs: step.outputs,
      onError: step.onError,
    };

    // --- Résolution de la cible ---------------------------------------------------------
    let definition: Omit<ApiRequestDefinition, "requiresConfirmation"> | null = null;
    let requiresConfirmationBrut: boolean | null = null;

    if (step.target.kind === "request") {
      const requete = await chargerRequete(step.target.id, flow.solutionId);
      if (requete) {
        plan.resolved = true;
        plan.request = { id: requete.row.id, nom: requete.row.nom, definition: requete.definition };
        plan.label = plan.label || requete.row.nom;
        definition = requete.definition;
        requiresConfirmationBrut = requete.row.requiresConfirmation;
      }
    } else if (step.target.kind === "sequence") {
      const sequence = await chargerSequence(step.target.id, flow.solutionId);
      if (sequence) {
        plan.resolved = true;
        plan.sequence = { id: sequence.sequence.id, nom: sequence.sequence.nom };
        plan.request = {
          id: sequence.requete.row.id,
          nom: sequence.requete.row.nom,
          definition: sequence.requete.definition,
        };
        plan.label = plan.label || sequence.sequence.nom;
        definition = sequence.requete.definition;
        requiresConfirmationBrut = sequence.requete.row.requiresConfirmation;
      }
    } else {
      // Capability : requête d'abord, séquence ensuite — même ordre que le résolveur.
      const requete = await resolveCapability(flow.solutionId, step.target.key);
      if (requete) {
        plan.resolved = true;
        plan.request = { id: requete.id, nom: requete.nom, definition: requestToDefinition(requete) };
        plan.label = plan.label || `${step.target.key} — ${requete.nom}`;
        definition = plan.request.definition;
        requiresConfirmationBrut = requete.requiresConfirmation;
      } else {
        const sequence = await resolveCapabilitySequence(flow.solutionId, step.target.key);
        const source = sequence?.steps.find((s) => s.role === "source") ?? sequence?.steps[0];
        const requeteSource = source ? await chargerRequete(source.requestId, flow.solutionId) : null;
        if (sequence && requeteSource) {
          plan.resolved = true;
          plan.sequence = { id: sequence.id, nom: sequence.nom };
          plan.request = {
            id: requeteSource.row.id,
            nom: requeteSource.row.nom,
            definition: requeteSource.definition,
          };
          plan.label = plan.label || `${step.target.key} — ${sequence.nom}`;
          definition = requeteSource.definition;
          requiresConfirmationBrut = requeteSource.row.requiresConfirmation;
        }
      }
      plan.label = plan.label || step.target.key;
    }

    // --- Besoins en entrée ---------------------------------------------------------------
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
        const source = parCle.get(param.cle);
        let fedBy: ParamNeed["fedBy"] = null;

        if (source?.kind === "column") {
          if (colonnes.has(source.name)) {
            fedBy = { kind: "column", name: source.name };
          } else {
            plan.unknownColumns.push(source.name);
          }
          if (!requiredColumns.includes(source.name)) requiredColumns.push(source.name);
        } else if (source?.kind === "output") {
          // Une sortie ne compte que si une étape PRÉCÉDENTE la produit.
          if (aliasDisponibles.has(source.alias)) fedBy = { kind: "output", alias: source.alias };
        } else if (source?.kind === "constant") {
          fedBy = { kind: "constant" };
        } else if (param.defaut !== undefined && param.defaut !== null && param.defaut !== "") {
          fedBy = { kind: "default" };
        }

        plan.params.push({
          cle: param.cle,
          label: param.label,
          type: param.type,
          required: param.required,
          fedBy,
        });
        if (param.required && fedBy === null) plan.missing.push({ cle: param.cle, label: param.label });
      }
    }

    for (const output of step.outputs) aliasDisponibles.add(output.as);
    steps.push(plan);
  }

  const runnable = steps.every((s) => s.resolved && s.missing.length === 0 && s.unknownColumns.length === 0);

  return {
    steps,
    runnable,
    requiredColumns,
    methods: [...methods],
    confirmationRequired,
  };
}
