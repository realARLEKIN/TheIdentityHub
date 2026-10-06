import { detectFields } from "./fieldDetection";
import { LIST_MARKER, type ApiCapability, type CapabilityContractField, type CapabilityKind, type FieldDetection } from "../types";

/**
 * Propositions de capability à partir d'un EXEMPLE de réponse Postman (lot E de l'import).
 *
 * Module pur : l'exemple ne quitte pas le navigateur, et seuls des noms de champ et des types
 * en sont tirés — jamais une valeur. Rien n'est appelé sur le tenant.
 */

export type CapabilityProposal = {
  detection: FieldDetection;
  kind: CapabilityKind;
  /** Contrat proposé : champs de premier niveau de l'élément (compact, enrichissable ensuite). */
  fields: CapabilityContractField[];
  extraction: { rootPath: string; mapping: Record<string, string> };
};

/** Proposition pour un exemple, ou `null` si rien d'exploitable (pas d'objet, aucun champ). */
export function proposeCapability(example: unknown): CapabilityProposal | null {
  const detection = detectFields(example, "");
  if (detection.shape === "none") return null;
  const topLevel = detection.fields.filter((f) => !f.cle.includes(".") && !f.cle.includes(LIST_MARKER));
  if (topLevel.length === 0) return null;
  // Un seul élément échantillonné ne dit rien de ce qui est obligatoire : tout reste facultatif.
  const fields = topLevel.map((f) => ({ cle: f.cle, type: f.type, required: detection.sampledItems > 1 && f.presentInAll }));
  return {
    detection,
    kind: detection.shape === "array" ? "collection" : "item",
    fields,
    extraction: { rootPath: detection.rootPathUsed, mapping: Object.fromEntries(fields.map((f) => [f.cle, f.cle])) },
  };
}

/**
 * Rattacher à une capability EXISTANTE : mapping de chaque champ du contrat présent dans
 * l'exemple (même chemin), et liste des champs obligatoires que l'exemple ne couvre pas — le
 * serveur refuserait le rattachement.
 */
export function matchCapability(capability: ApiCapability, proposal: CapabilityProposal) {
  const detected = new Set(proposal.detection.fields.map((f) => f.cle));
  const mapping: Record<string, string> = {};
  for (const field of capability.contract.fields) if (detected.has(field.cle)) mapping[field.cle] = field.cle;
  const missing = capability.contract.fields.filter((f) => f.required && !mapping[f.cle]).map((f) => f.cle);
  return { extraction: { rootPath: proposal.extraction.rootPath, mapping }, missing };
}

export const CAPABILITY_KEY = /^[a-z0-9]+([._-][a-z0-9]+)*$/;

/** Clé libre à partir d'une suggestion : `users.list`, puis `users.list.2`… */
export function uniqueCapabilityKey(base: string, taken: Set<string>): string {
  const clean = base || "capability";
  if (!taken.has(clean)) return clean;
  let n = 2;
  while (taken.has(`${clean}.${n}`)) n++;
  return `${clean}.${n}`;
}
