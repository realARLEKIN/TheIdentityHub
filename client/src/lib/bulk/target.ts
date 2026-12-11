import type {
  ApiCapability,
  ApiRequest,
  ApiRequestParam,
  ApiSequence,
  BulkStepTarget,
  Solution,
} from "@/lib/types";

/**
 * Résolution d'une cible d'étape POUR LE CONCEPTEUR : quelle requête sera appelée, sur quelle
 * solution, et quels paramètres elle déclare.
 *
 * Miroir de `server/src/services/bulk/plan.service.ts` — même ordre de résolution (requête
 * d'abord, séquence ensuite, la plus ANCIENNE l'emportant). Toute modification de l'un doit être
 * reportée dans l'autre. Ce qui fait foi reste le plan renvoyé par le serveur : ici on ne fait
 * que composer l'écran, jamais autoriser un lancement.
 *
 * Différence assumée avec le plan serveur : une étape de capability n'a pas encore de solution
 * au moment de la conception (c'est le LOT qui la décide). On montre alors l'implémentation
 * d'une solution qui la fournit, pour que les paramètres soient visibles — en le disant.
 */

export type CibleResolue = {
  /** Libellé de ce qui sera appelé, ou `null` si rien ne répond à la cible. */
  label: string | null;
  method?: string;
  /** Solution qui porte la cible ; absente pour une capability non épinglée. */
  solution?: { id: string; name: string };
  /** Vrai quand la solution montrée n'est qu'un exemple : le lot tranchera. */
  solutionIndicative?: boolean;
  /** Paramètres déclarés : pour une séquence, ceux de son étape SOURCE. */
  params: ApiRequestParam[];
  /** Champs extraits disponibles, pour proposer les chemins de sortie. */
  fields: string[];
};

const VIDE: CibleResolue = { label: null, params: [], fields: [] };

export type CatalogueBulk = {
  requests: ApiRequest[];
  sequences: ApiSequence[];
  capabilities: ApiCapability[];
  solutions: Solution[];
};

/** Entre deux implémentations d'une capability, la plus ancienne gagne (comme le serveur). */
function plusAncien<T extends { createdAt: string }>(items: T[]): T | undefined {
  return [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
}

function solutionDe(catalogue: CatalogueBulk, id: string) {
  const solution = catalogue.solutions.find((s) => s.id === id);
  return { id, name: solution?.name ?? id };
}

function depuisRequete(request: ApiRequest, catalogue: CatalogueBulk, prefixe?: string): CibleResolue {
  return {
    label: prefixe ? `${prefixe} — ${request.name}` : request.name,
    method: request.method,
    solution: solutionDe(catalogue, request.solutionId),
    params: request.params,
    fields: Object.keys(request.extraction.mapping),
  };
}

function depuisSequence(sequence: ApiSequence, catalogue: CatalogueBulk, prefixe?: string): CibleResolue {
  const source = sequence.steps.find((s) => s.role === "source") ?? sequence.steps[0];
  const requete = source ? catalogue.requests.find((r) => r.id === source.requestId) : undefined;
  if (!requete) return VIDE;
  // Les étapes itérées sont alimentées par les lignes de la source, jamais par le fichier :
  // seules les entrées de la SOURCE concernent les colonnes.
  return {
    ...depuisRequete(requete, catalogue),
    label: prefixe ? `${prefixe} — ${sequence.name}` : sequence.name,
    solution: solutionDe(catalogue, sequence.solutionId),
  };
}

export function resoudreCible(target: BulkStepTarget, catalogue: CatalogueBulk): CibleResolue {
  if (target.kind !== "request" && target.kind !== "sequence" && target.kind !== "capability") return VIDE;
  if (target.kind === "request") {
    const requete = catalogue.requests.find((r) => r.id === target.id);
    return requete ? depuisRequete(requete, catalogue) : VIDE;
  }

  if (target.kind === "sequence") {
    const sequence = catalogue.sequences.find((s) => s.id === target.id);
    return sequence ? depuisSequence(sequence, catalogue) : VIDE;
  }

  const capability = catalogue.capabilities.find((c) => c.key === target.key);
  if (!capability) return VIDE;

  const pourSolution = (r: { solutionId: string }) => !target.solutionId || r.solutionId === target.solutionId;
  const requete = plusAncien(catalogue.requests.filter((r) => r.capabilityId === capability.id && pourSolution(r)));
  const sequence = requete
    ? undefined
    : plusAncien(catalogue.sequences.filter((s) => s.capabilityId === capability.id && pourSolution(s)));

  const resolue = requete
    ? depuisRequete(requete, catalogue, target.key)
    : sequence
      ? depuisSequence(sequence, catalogue, target.key)
      : VIDE;

  // Sans épingle, la solution affichée n'est qu'une implémentation parmi d'autres.
  return resolue.label ? { ...resolue, solutionIndicative: !target.solutionId } : VIDE;
}

/** Solutions qui implémentent une capability — pour proposer l'épinglage quand il y a un choix. */
export function solutionsImplementant(key: string, catalogue: CatalogueBulk): { id: string; name: string }[] {
  const capability = catalogue.capabilities.find((c) => c.key === key);
  if (!capability) return [];
  const ids = new Set<string>();
  for (const r of catalogue.requests) if (r.capabilityId === capability.id) ids.add(r.solutionId);
  for (const s of catalogue.sequences) if (s.capabilityId === capability.id) ids.add(s.solutionId);
  return [...ids].map((id) => solutionDe(catalogue, id));
}
