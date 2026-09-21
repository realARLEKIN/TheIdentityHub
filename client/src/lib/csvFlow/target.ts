import type { ApiCapability, ApiRequest, ApiRequestParam, ApiSequence, CsvStepTarget } from "@/lib/types";

/**
 * Résolution d'une cible d'étape POUR L'ÉDITEUR : quelle requête sera réellement appelée, et
 * quels paramètres elle déclare.
 *
 * Miroir de `server/src/services/csvFlow/plan.service.ts` — même ordre de résolution (requête
 * d'abord, séquence ensuite, la plus ANCIENNE l'emportant), pour que le concepteur voie
 * exactement les paramètres que le serveur réclamera. Toute modification de l'un doit être
 * reportée dans l'autre. Ce qui fait foi reste le plan renvoyé par le serveur : ici on ne fait
 * que composer l'écran, jamais autoriser un lancement.
 */

export type CibleResolue = {
  /** Libellé de ce qui sera appelé, ou `null` si rien ne répond à la cible. */
  label: string | null;
  method?: string;
  /** Paramètres déclarés : pour une séquence, ceux de son étape SOURCE. */
  params: ApiRequestParam[];
  /** Champs extraits disponibles, pour proposer les chemins de sortie. */
  fields: string[];
};

const VIDE: CibleResolue = { label: null, params: [], fields: [] };

/** Entre deux implémentations d'une capability, la plus ancienne gagne (comme le serveur). */
function plusAncien<T extends { createdAt: string }>(items: T[]): T | undefined {
  return [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
}

function depuisRequete(request: ApiRequest, prefixe?: string): CibleResolue {
  return {
    label: prefixe ? `${prefixe} — ${request.nom}` : request.nom,
    method: request.method,
    params: request.params,
    fields: Object.keys(request.extraction.mapping),
  };
}

function depuisSequence(
  sequence: ApiSequence,
  requests: ApiRequest[],
  prefixe?: string
): CibleResolue {
  const source = sequence.steps.find((s) => s.role === "source") ?? sequence.steps[0];
  const requete = source ? requests.find((r) => r.id === source.requestId) : undefined;
  if (!requete) return VIDE;
  // Les étapes itérées sont alimentées par les lignes de la source, jamais par le fichier :
  // seules les entrées de la SOURCE concernent le CSV.
  return {
    ...depuisRequete(requete),
    label: prefixe ? `${prefixe} — ${sequence.nom}` : sequence.nom,
  };
}

export function resoudreCible(
  target: CsvStepTarget,
  catalogue: { requests: ApiRequest[]; sequences: ApiSequence[]; capabilities: ApiCapability[] }
): CibleResolue {
  if (target.kind === "request") {
    const requete = catalogue.requests.find((r) => r.id === target.id);
    return requete ? depuisRequete(requete) : VIDE;
  }

  if (target.kind === "sequence") {
    const sequence = catalogue.sequences.find((s) => s.id === target.id);
    return sequence ? depuisSequence(sequence, catalogue.requests) : VIDE;
  }

  const capability = catalogue.capabilities.find((c) => c.cle === target.key);
  if (!capability) return VIDE;
  const requete = plusAncien(catalogue.requests.filter((r) => r.capabilityId === capability.id));
  if (requete) return depuisRequete(requete, target.key);
  const sequence = plusAncien(catalogue.sequences.filter((s) => s.capabilityId === capability.id));
  return sequence ? depuisSequence(sequence, catalogue.requests, target.key) : VIDE;
}

/** Clé d'identité d'une cible, pour comparer deux étapes sans se soucier de la variante. */
export function cleCible(target: CsvStepTarget): string {
  return target.kind === "capability" ? `capability:${target.key}` : `${target.kind}:${target.id}`;
}
