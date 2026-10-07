import { badRequest, HttpError } from "../../lib/httpError";
import { msg } from "../../lib/i18nMessage";
import { allowedTemplateKeys, ENV_CONTEXT_KEYS, extractPlaceholders } from "../template";
import { parseFormBody } from "./formUrlEncoded";
import {
  capabilityContractSchema,
  type ApiRequestDefinition,
  type CapabilityContract,
  type Extraction,
} from "../../schemas/apiCatalog.schema";

/**
 * Validation des définitions du catalogue d'appels API.
 *
 * Le point central est le garde-fou de sécurité : un template ne peut référencer que
 * les paramètres déclarés de la requête et le contexte `env.*`. Comme les champs de
 * credential ne sont, par construction, ni des paramètres déclarés ni des clés `env`,
 * un `body_template` du type `{client_secret}` est mécaniquement rejeté ici.
 */

type TemplateBearing = Pick<
  ApiRequestDefinition,
  "pathTemplate" | "headers" | "queryParams" | "bodyType" | "bodyTemplate" | "params"
>;

type TemplateLocation =
  | { kind: "path" }
  | { kind: "header"; name: string }
  | { kind: "query"; name: string }
  | { kind: "body" };

/** Tous les templates d'une définition, avec leur emplacement (pour le message d'erreur). */
function collectTemplates(definition: TemplateBearing): { location: TemplateLocation; template: string }[] {
  const templates: { location: TemplateLocation; template: string }[] = [
    { location: { kind: "path" }, template: definition.pathTemplate },
  ];

  for (const header of definition.headers) {
    templates.push({ location: { kind: "header", name: header.nom }, template: header.valueTemplate });
  }
  for (const query of definition.queryParams) {
    templates.push({ location: { kind: "query", name: query.cle }, template: query.valueTemplate });
  }
  if (definition.bodyType !== "none" && definition.bodyTemplate) {
    templates.push({ location: { kind: "body" }, template: definition.bodyTemplate });
  }

  return templates;
}

/**
 * Rejette toute définition dont un template référence une clé absente de `params`
 * et hors de `env.*`. C'est ce qui rend les credentials inatteignables depuis le catalogue.
 */
export function assertTemplatesAreSafe(definition: TemplateBearing): void {
  const paramKeys = definition.params.map((param) => param.cle);
  const duplicates = paramKeys.filter((key, index) => paramKeys.indexOf(key) !== index);
  if (duplicates.length > 0) {
    const keys = [...new Set(duplicates)].join(", ");
    throw badRequest(
      `Clés de paramètres en double : ${keys}`,
      msg("apiCatalog.errors.duplicateParamKeys", { keys })
    );
  }

  const allowed = allowedTemplateKeys(paramKeys);
  const allowedParams = paramKeys.join(", ") || "—";
  const envKeys = ENV_CONTEXT_KEYS.map((k) => `env.${k}`).join(", ");

  for (const { location, template } of collectTemplates(definition)) {
    for (const key of extractPlaceholders(template)) {
      if (allowed.has(key)) continue;
      const emplacement =
        location.kind === "path"
          ? "chemin"
          : location.kind === "header"
            ? `en-tête "${location.name}"`
            : location.kind === "query"
              ? `paramètre de requête "${location.name}"`
              : "corps";
      throw badRequest(
        `Référence interdite {${key}} dans le ${emplacement} : un template ne peut utiliser que les paramètres déclarés ` +
          `(${allowedParams}) ou le contexte d'environnement (${envKeys}). ` +
          `Les valeurs de credentials ne sont jamais accessibles depuis une requête du catalogue.`,
        msg(`apiCatalog.errors.forbiddenReference.${location.kind}`, {
          key,
          name: location.kind === "header" || location.kind === "query" ? location.name : "",
          allowedParams,
          envKeys,
        })
      );
    }
  }

  assertFileParamsPlacement(definition);

  if (definition.bodyType !== "none" && !definition.bodyTemplate?.trim()) {
    throw badRequest("Le corps de la requête est requis pour ce type de body", msg("apiCatalog.errors.bodyRequired"));
  }
}

/**
 * Un paramètre `file` n'a de sens que comme VALEUR ENTIÈRE d'un champ de corps `multipart` : il
 * devient alors une partie fichier. Partout ailleurs (chemin, en-tête, paramètre de requête,
 * corps JSON ou form, nom de champ, valeur composée) il serait substitué comme du texte — refusé.
 */
function assertFileParamsPlacement(definition: TemplateBearing): void {
  const fileKeys = new Set(definition.params.filter((p) => p.type === "file").map((p) => p.cle));
  if (fileKeys.size === 0) return;
  const fileRef = (template: string) =>
    extractPlaceholders(template)
      .map((key) => key.replace(/^inputs\./, ""))
      .find((key) => fileKeys.has(key));
  const misplaced = (key: string) =>
    badRequest(
      `Le paramètre fichier {${key}} ne peut être que la valeur entière d'un champ de corps multipart`,
      msg("apiCatalog.errors.fileParamMisplaced", { key })
    );

  for (const { location, template } of collectTemplates(definition)) {
    if (location.kind === "body" && definition.bodyType === "multipart") continue;
    const key = fileRef(template);
    if (key) throw misplaced(key);
  }
  if (definition.bodyType === "multipart") {
    for (const { cle, valeur } of parseFormBody(definition.bodyTemplate ?? "")) {
      const inName = fileRef(cle);
      if (inName) throw misplaced(inName);
      const inValue = fileRef(valeur);
      if (inValue && !new RegExp(`^\\{(inputs\\.)?${inValue}\\}$`).test(valeur.trim())) throw misplaced(inValue);
    }
  }
}

/**
 * Confirmation avant exécution : la config globale donne le défaut par méthode, la requête
 * peut le surcharger dans les deux sens (`null` = suivre la config).
 *
 * La surcharge à la hausse est volontairement autorisée, contrairement à l'ancien `mutating` :
 * un GET peut déclencher un traitement lourd côté cible et mériter une confirmation, alors
 * qu'un POST de simple recherche n'en mérite aucune.
 */
export function resolveRequiresConfirmation(
  method: string,
  override: boolean | null | undefined,
  confirmMethods: string[]
): boolean {
  if (override === null || override === undefined) {
    return confirmMethods.includes(method);
  }
  return override;
}

export function parseCapabilityContract(raw: string): CapabilityContract {
  try {
    return capabilityContractSchema.parse(JSON.parse(raw));
  } catch {
    throw new HttpError(500, "Contrat de capability illisible en base");
  }
}

/**
 * Une capability ne garantit rien si le mapping d'extraction ne couvre pas son contrat :
 * vérifié à l'enregistrement, pas seulement à l'exécution.
 */
export function assertCapabilityCoverage(contractRaw: string, extraction: Extraction, capabilityCle: string): void {
  const contract = parseCapabilityContract(contractRaw);
  const manquants = contract.fields
    .filter((field) => field.required)
    .map((field) => field.cle)
    .filter((cle) => !extraction.mapping[cle]?.trim());

  if (manquants.length > 0) {
    const fields = manquants.join(", ");
    throw badRequest(
      `Le mapping d'extraction ne couvre pas les champs obligatoires de la capability "${capabilityCle}" : ${fields}`,
      msg("apiCatalog.errors.missingExtractionMapping", { capability: capabilityCle, fields })
    );
  }
}
