import { solutionsImplementant, type CatalogueBulk } from "./target";
import { aplatir } from "./tree";
import type { BulkScenario, Environment } from "@/lib/types";

/**
 * Ce qu'un scénario réclame à l'utilisateur pour tourner chez un client donné.
 *
 * L'écran d'exécution doit demander le MINIMUM : une solution dont le client n'a qu'un seul
 * environnement se choisit toute seule, et une capability qu'une seule solution du client
 * implémente ne pose aucune question. Ne restent affichés que les vrais choix.
 */

export type SolutionRequise = {
  id: string;
  name: string;
  /** Environnements du client pour cette solution (actifs). */
  environments: Environment[];
  /** Pourquoi cette solution est nécessaire : une cible nommée, ou une capability. */
  origine: "cible" | "capability";
};

export type ChoixCapability = {
  /** Index de l'étape concernée — l'utilisateur doit voir de laquelle on parle. */
  stepIndex: number;
  key: string;
  /** Solutions du client capables de la servir (plus d'une, sinon il n'y a pas de choix). */
  candidates: { id: string; name: string }[];
};

export type Besoins = {
  solutions: SolutionRequise[];
  /** Ambiguïtés à trancher : une capability servie par plusieurs solutions du client. */
  choix: ChoixCapability[];
  /** Solutions exigées par le scénario mais absentes du client : il ne peut pas tourner. */
  manquantes: string[];
};

export function calculerBesoins(
  scenario: BulkScenario,
  catalogue: CatalogueBulk,
  environnementsDuClient: Environment[],
  /** Arbitrages déjà rendus par l'utilisateur : `stepIndex` → solution retenue. */
  arbitrages: Record<number, string> = {}
): Besoins {
  const envsParSolution = new Map<string, Environment[]>();
  for (const env of environnementsDuClient) {
    if (!env.active) continue;
    const liste = envsParSolution.get(env.solutionId) ?? [];
    liste.push(env);
    envsParSolution.set(env.solutionId, liste);
  }

  const requises = new Map<string, SolutionRequise>();
  const choix: ChoixCapability[] = [];
  const manquantes: string[] = [];

  const ajouter = (id: string, name: string, origine: SolutionRequise["origine"]) => {
    if (requises.has(id)) return;
    const environments = envsParSolution.get(id) ?? [];
    if (environments.length === 0) {
      if (!manquantes.includes(name)) manquantes.push(name);
      return;
    }
    requises.set(id, { id, name, environments, origine });
  };

  // Rang dans l'ordre de parcours de l'arbre : celui du plan serveur (branches et boucles comprises).
  aplatir(scenario.steps).forEach((step, stepIndex) => {
    const target = step.target;
    if (target.kind !== "request" && target.kind !== "sequence" && target.kind !== "capability") return;
    if (target.kind === "request" || target.kind === "sequence") {
      const source =
        target.kind === "request"
          ? catalogue.requests.find((r) => r.id === target.id)
          : catalogue.sequences.find((s) => s.id === target.id);
      if (!source) return;
      const solution = catalogue.solutions.find((s) => s.id === source.solutionId);
      ajouter(source.solutionId, solution?.name ?? source.solutionId, "cible");
      return;
    }

    // Capability : seules comptent les solutions que le CLIENT possède réellement.
    const possibles = solutionsImplementant(target.key, catalogue).filter((s) => envsParSolution.has(s.id));
    const epingle = target.solutionId ?? arbitrages[stepIndex] ?? null;

    if (epingle) {
      const retenue = possibles.find((s) => s.id === epingle);
      if (retenue) ajouter(retenue.id, retenue.name, "capability");
      return;
    }
    if (possibles.length === 1) {
      ajouter(possibles[0].id, possibles[0].name, "capability");
      return;
    }
    if (possibles.length === 0) {
      if (!manquantes.includes(target.key)) manquantes.push(target.key);
      return;
    }
    // Plusieurs solutions du client peuvent servir cette clé : c'est un choix, pas une erreur.
    choix.push({ stepIndex, key: target.key, candidates: possibles });
  });

  return { solutions: [...requises.values()], choix, manquantes };
}

/** Sélection par défaut : le premier environnement de chaque solution requise (souvent le seul). */
export function selectionParDefaut(besoins: Besoins, precedente: Record<string, string> = {}): Record<string, string> {
  const selection: Record<string, string> = {};
  for (const solution of besoins.solutions) {
    const deja = precedente[solution.id];
    const valide = solution.environments.some((e) => e.id === deja);
    selection[solution.id] = valide ? deja : solution.environments[0].id;
  }
  return selection;
}
