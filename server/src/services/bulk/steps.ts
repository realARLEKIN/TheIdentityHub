import type { BulkStep, BulkStepTarget } from "../../schemas/bulkScenario.schema";

/**
 * Parcours de l'arbre d'étapes d'un scénario, sans base ni réseau.
 *
 * Le CHEMIN d'une étape la désigne de façon stable dans l'arbre : `2`, `2.then.0`,
 * `3.steps.1`… C'est la clé du plan, des compteurs d'exécution et des échecs.
 */

export type BrancheCle = "then" | "else" | "steps";

/** Listes d'étapes imbriquées sous une cible (branches d'une condition, corps d'une boucle). */
export function branches(target: BulkStepTarget): { key: BrancheCle; steps: BulkStep[] }[] {
  if (target.kind === "condition") return [{ key: "then", steps: target.then }, { key: "else", steps: target.else }];
  if (target.kind === "forEach") return [{ key: "steps", steps: target.steps }];
  return [];
}

export function cheminEnfant(parent: string, key: BrancheCle, index: number): string {
  return `${parent}.${key}.${index}`;
}

/** Visite en profondeur, dans l'ordre d'exécution d'une ligne qui passerait partout. */
export function parcourir(
  steps: BulkStep[],
  visite: (step: BulkStep, path: string, depth: number) => void,
  prefixe = "",
  depth = 0
) {
  steps.forEach((step, index) => {
    const path = prefixe ? `${prefixe}.${index}` : String(index);
    visite(step, path, depth);
    for (const b of branches(step.target)) parcourir(b.steps, visite, `${path}.${b.key}`, depth + 1);
  });
}

/** Toutes les étapes de l'arbre, à plat. */
export function aplatir(steps: BulkStep[]): BulkStep[] {
  const tout: BulkStep[] = [];
  parcourir(steps, (s) => tout.push(s));
  return tout;
}

const REF = /\{([^{}]+)\}/g;

/** Noms cités par un gabarit (`{email}` → `email`). */
export function referencesDe(gabarit: string): string[] {
  return [...gabarit.matchAll(REF)].map((m) => m[1].trim());
}

/** `{nom}` → la sortie de ce nom, sinon la colonne ; un nom inconnu devient vide. */
export function interpoler(gabarit: string, row: Record<string, string>, alias: Record<string, string>): string {
  return gabarit.replace(REF, (_m, nom: string) => alias[nom.trim()] ?? row[nom.trim()] ?? "");
}

/** Évalue la règle d'une condition sur des valeurs déjà interpolées. */
export function evaluer(operator: Extract<BulkStepTarget, { kind: "condition" }>["operator"], gauche: string, droite: string): boolean {
  const g = gauche.trim();
  const d = droite.trim();
  switch (operator) {
    case "isEmpty":
      return g === "";
    case "isNotEmpty":
      return g !== "";
    case "equals":
      return g.toLowerCase() === d.toLowerCase();
    case "notEquals":
      return g.toLowerCase() !== d.toLowerCase();
    case "contains":
      return g.toLowerCase().includes(d.toLowerCase());
    case "matches":
      try {
        return new RegExp(d, "i").test(g);
      } catch {
        return false;
      }
    case "greaterThan":
    case "lessThan": {
      // Nombres d'abord, sinon comparaison de textes (dates ISO comprises).
      const [a, b] = [Number(g), Number(d)];
      const cmp = g !== "" && d !== "" && !Number.isNaN(a) && !Number.isNaN(b) ? a - b : g.localeCompare(d);
      return operator === "greaterThan" ? cmp > 0 : cmp < 0;
    }
  }
}

/** Éléments d'une boucle : le gabarit interpolé, découpé, sans vides. */
export function elements(gabarit: string, separateur: string, row: Record<string, string>, alias: Record<string, string>): string[] {
  return interpoler(gabarit, row, alias)
    .split(separateur)
    .map((e) => e.trim())
    .filter(Boolean);
}
