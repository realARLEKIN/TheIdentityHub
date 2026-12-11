import { upgradeLegacyPackage } from "../lib/legacyKeys";
import { z } from "zod";
import { authDefinitionSchema } from "./authDefinition.schema";
import {
  capabilityContractSchema,
  extractionSchema,
  paginationSchema,
  requestHeaderSchema,
  requestParamSchema,
  requestQueryParamSchema,
  API_METHODS,
  BODY_TYPES,
  CAPABILITY_KINDS,
} from "./apiCatalog.schema";
import { widgetSchema } from "./dashboard.schema";
import { templateContenuSchema } from "./flowMatrixTemplate.schema";
import {
  aliasSchema,
  CONDITION_OPERATORS,
  stepMappingSchema,
  stepOutputSchema,
  STEP_ERROR_POLICIES,
  WAIT_MAX_SECONDS,
} from "./bulkScenario.schema";
import { PACKAGE_FORMAT, SUPPORTED_PACKAGE_VERSIONS, type ExportedBulkStep } from "../services/exportImport/types";

/** Étape de scénario exportée (récursive : conditions et boucles portent leurs étapes). */
const exportedBulkStepSchema: z.ZodType<ExportedBulkStep> = z.object({
  name: z.string().optional(),
  target: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("request"), requestRef: z.string() }),
    z.object({ kind: z.literal("sequence"), sequenceRef: z.string() }),
    z.object({ kind: z.literal("capability"), key: z.string(), solutionRef: z.string().nullable().default(null) }),
    z.object({ kind: z.literal("wait"), seconds: z.number().int().min(1).max(WAIT_MAX_SECONDS) }),
    z.object({
      kind: z.literal("condition"),
      left: z.string(),
      operator: z.enum(CONDITION_OPERATORS),
      right: z.string().default(""),
      then: z.array(z.lazy(() => exportedBulkStepSchema)).default([]),
      else: z.array(z.lazy(() => exportedBulkStepSchema)).default([]),
    }),
    z.object({
      kind: z.literal("forEach"),
      items: z.string().trim().min(1),
      separator: z.string().min(1).default(","),
      as: aliasSchema,
      steps: z.array(z.lazy(() => exportedBulkStepSchema)).default([]),
    }),
    z.object({ kind: z.literal("set"), as: aliasSchema, value: z.string() }),
    z.object({ kind: z.literal("stop"), outcome: z.enum(["skipped", "failed"]).default("skipped") }),
  ]),
  mappings: z.array(stepMappingSchema).default([]),
  outputs: z.array(stepOutputSchema).default([]),
  onError: z.enum(STEP_ERROR_POLICIES).default("stopRow"),
});

/** Méthodes que les packages v1/v2 considéraient comme mutantes par dérivation. */
const LEGACY_MUTATING_METHODS: readonly string[] = ["POST", "PUT", "PATCH", "DELETE"];

/**
 * Traduction v2 → v3 du champ de confirmation.
 *
 * Un `mutating` qui correspondait déjà au défaut dérivé de sa méthode devient `null` : la
 * requête suivra la config globale, dont le défaut reprend exactement ces mêmes méthodes.
 * Une vraie surcharge (le POST de recherche déclaré non mutant) est conservée à l'identique.
 * Un package v2 importé garde donc précisément son comportement d'origine.
 */
function toRequiresConfirmation(
  method: string,
  requiresConfirmation: boolean | null | undefined,
  mutating: boolean | undefined
): boolean | null {
  if (requiresConfirmation !== undefined) return requiresConfirmation;
  if (mutating === undefined) return null;
  return mutating === LEGACY_MUTATING_METHODS.includes(method) ? null : mutating;
}

export const exportSelectionSchema = z.object({
  authMethodIds: z.array(z.string()).default([]),
  solutionIds: z.array(z.string()).default([]),
  clientIds: z.array(z.string()).default([]),
  dashboardIds: z.array(z.string()).default([]),
  flowMatrixTemplateIds: z.array(z.string()).default([]),
  bulkScenarioIds: z.array(z.string()).default([]),
});

export const packageSchema = z.preprocess(upgradeLegacyPackage, z.object({
  format: z.literal(PACKAGE_FORMAT),
  // v1 (sans catalogue) reste accepté : les sections catalogue sont alors absentes.
  formatVersion: z.union([
    z.literal(SUPPORTED_PACKAGE_VERSIONS[0]),
    z.literal(SUPPORTED_PACKAGE_VERSIONS[1]),
    z.literal(SUPPORTED_PACKAGE_VERSIONS[2]),
    z.literal(SUPPORTED_PACKAGE_VERSIONS[3]),
    z.literal(SUPPORTED_PACKAGE_VERSIONS[4]),
    z.literal(SUPPORTED_PACKAGE_VERSIONS[5]),
    z.literal(SUPPORTED_PACKAGE_VERSIONS[6]),
    z.literal(SUPPORTED_PACKAGE_VERSIONS[7]),
    z.literal(SUPPORTED_PACKAGE_VERSIONS[8]),
    z.literal(SUPPORTED_PACKAGE_VERSIONS[9]),
    z.literal(SUPPORTED_PACKAGE_VERSIONS[10]),
    z.literal(SUPPORTED_PACKAGE_VERSIONS[11]),
    z.literal(SUPPORTED_PACKAGE_VERSIONS[12]),
    z.literal(SUPPORTED_PACKAGE_VERSIONS[13]),
    z.literal(SUPPORTED_PACKAGE_VERSIONS[14]),
    z.literal(SUPPORTED_PACKAGE_VERSIONS[15]),
  ]),
  exportedAt: z.string(),
  authMethods: z.array(
    z.object({
      ref: z.string(),
      name: z.string(),
      definition: authDefinitionSchema,
    })
  ),
  solutions: z.array(
    z.object({
      ref: z.string(),
      name: z.string(),
      logo: z.string().nullable(),
      formatUrlTenant: z.string(),
      formatUrlApi: z.string(),
      authMethodRef: z.string(),
    })
  ),
  clients: z.array(
    z.object({
      ref: z.string(),
      name: z.string(),
      logo: z.string().nullable(),
      description: z.string().nullable(),
      // Accepté mais ignoré : champ des packages exportés avant la suppression de clients.actif
      active: z.boolean().optional(),
    })
  ),
  // Volontairement aucun champ credentials/valeurs ici : les secrets ne transitent jamais par un package.
  environments: z.array(
    z.object({
      ref: z.string(),
      clientRef: z.string(),
      solutionRef: z.string(),
      classification: z.string(),
      tenantName: z.string(),
      active: z.boolean(),
      // Absent des packages < v8 : un environnement importé d'un ancien package n'est pas de démo.
      demoTenant: z.boolean().default(false),
    })
  ),
  // Catalogue d'appels API — absent des packages v1, d'où les `.default([])`.
  // Les requêtes ne portent que des templates ; le garde-fou `assertTemplatesAreSafe`
  // est réappliqué à l'import, donc un package forgé ne peut pas lire un credential.
  apiCapabilities: z
    .array(
      z.object({
        ref: z.string(),
        key: z.string(),
        label: z.string(),
        description: z.string().nullable(),
        kind: z.enum(CAPABILITY_KINDS),
        contract: capabilityContractSchema,
      })
    )
    .default([]),
  apiRequestFolders: z
    .array(
      z.object({
        ref: z.string(),
        solutionRef: z.string(),
        // Absent des packages < v14 (dossiers à un seul niveau) : lu comme une racine.
        parentRef: z.string().nullable().default(null),
        name: z.string(),
        position: z.number().int(),
      })
    )
    .default([]),
  apiRequests: z
    .array(
      z.object({
        ref: z.string(),
        solutionRef: z.string(),
        folderRef: z.string().nullable(),
        capabilityRef: z.string().nullable(),
        name: z.string(),
        description: z.string().nullable(),
        // Rang manuel dans le catalogue. Absent des packages antérieurs -> 0.
        position: z.number().int().default(0),
        method: z.enum(API_METHODS),
        pathTemplate: z.string(),
        headers: z.array(requestHeaderSchema),
        queryParams: z.array(requestQueryParamSchema),
        bodyType: z.enum(BODY_TYPES),
        bodyTemplate: z.string().nullable(),
        params: z.array(requestParamSchema),
        pagination: paginationSchema,
        extraction: extractionSchema,
        requiresConfirmation: z.boolean().nullable().optional(),
        // Champ des packages v2 : booléen dérivé de la méthode. Conservé en lecture seule
        // pour la rétrocompatibilité, converti juste en dessous.
        mutating: z.boolean().optional(),
        expectedStatus: z.number().int().min(100).max(599).nullable(),
      })
    )
    .default([])
    .transform((requests) =>
      requests.map(({ mutating, requiresConfirmation, ...r }) => ({
        ...r,
        requiresConfirmation: toRequiresConfirmation(r.method, requiresConfirmation, mutating),
      }))
    ),
  // Séquences (v4). Absentes des packages antérieurs, d'où le `.default([])`.
  apiSequences: z
    .array(
      z.object({
        ref: z.string(),
        solutionRef: z.string(),
        capabilityRef: z.string().nullable(),
        name: z.string(),
        description: z.string().nullable(),
        position: z.number().int().default(0),
        steps: z.array(
          z.object({
            role: z.enum(["source", "iterate"]),
            requestRef: z.string(),
            inputBindings: z.array(z.object({ param: z.string(), fromPath: z.string() })).default([]),
          })
        ),
      })
    )
    .default([]),
  // Tableaux de bord (v5). Le contenu des widgets est validé par le schéma métier lui-même :
  // un package forgé ne peut pas injecter une configuration arbitraire.
  dashboards: z
    .array(
      z.object({
        ref: z.string(),
        solutionRef: z.string(),
        name: z.string(),
        description: z.string().nullable(),
        widgets: z.array(widgetSchema),
      })
    )
    .default([]),
  // Procédures (v6). Le corps est du Markdown : il est **assaini au rendu**, côté client,
  // car un package importé n'est pas une source de confiance.
  procedures: z
    .array(
      z.object({
        ref: z.string(),
        solutionRef: z.string(),
        name: z.string(),
        content: z.string(),
        tags: z.array(z.string()).default([]),
      })
    )
    .default([]),
  // Le contenu est revalidé par `templateContenuSchema` : un package trafiqué ne peut pas
  // introduire un modèle incohérent (zone inconnue, extrémité de connexion absente) qui
  // n'échouerait qu'au moment de l'appliquer à une matrice.
  flowMatrixTemplates: z
    .array(
      z.object({
        ref: z.string(),
        name: z.string(),
        description: z.string().nullable(),
        content: templateContenuSchema,
      })
    )
    .default([]),
  // Les étapes sont revalidées ici, cible comprise : un package trafiqué ne peut pas glisser
  // une étape informe, qui n'échouerait qu'au moment de lancer un lot sur un tenant réel.
  bulkScenarios: z
    .array(
      z.object({
        ref: z.string(),
        name: z.string(),
        description: z.string().nullable(),
        position: z.number().int().default(0),
        steps: z.array(exportedBulkStepSchema),
      })
    )
    .default([]),
}));

export const importPreviewSchema = z.object({
  package: packageSchema,
});

export const importApplySchema = z.object({
  package: packageSchema,
  decisions: z.record(z.string(), z.enum(["skip", "overwrite", "duplicate"])),
  // Import d'un pack du marché : sa version est notée pour signaler les mises à jour.
  pack: z
    .object({ key: z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}$/), name: z.string().trim().min(1).max(80), version: z.string().regex(/^\d+\.\d+\.\d+$/) })
    .optional(),
});
