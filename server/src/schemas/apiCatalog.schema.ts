import { z } from "zod";

/**
 * Schémas du catalogue d'appels API.
 *
 * Rappel de conception : une requête appartient à la Solution, jamais à l'Environnement.
 * Les templates n'ont accès qu'aux paramètres déclarés (`params`) et au contexte `env.*` ;
 * aucun champ de credential n'est adressable (garde-fou de sécurité, cf. validation.ts).
 */

export const API_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"] as const;
export const CAPABILITY_KINDS = ["collection", "item", "scalar"] as const;
// `multipart` (form-data, champs texte) partage le format de paires de `form_urlencoded` :
// même canonisation, même garde-fou ; le moteur construit le corps multipart à l'envoi.
export const BODY_TYPES = ["none", "json", "form_urlencoded", "multipart"] as const;
// `file` : un fichier fourni À L'EXÉCUTION (jamais stocké dans le catalogue), utilisable
// seulement comme valeur entière d'un champ de corps `multipart` (cf. validation.ts).
/** `json` : valeur JSON (objet, liste…) insérée telle quelle dans un corps JSON, jamais comme texte. */
export const PARAM_TYPES = ["string", "number", "boolean", "file", "json"] as const;

/** Plafond d'un fichier fourni à une exécution, et du total des fichiers d'un même envoi. */
export const FILE_INPUT_MAX_BYTES = 25 * 1024 * 1024;
export const FILE_INPUTS_MAX_TOTAL_BYTES = 50 * 1024 * 1024;

/**
 * Fichier transmis avec une exécution : lu dans le navigateur, encodé en base64, utilisé le
 * temps de l'appel puis oublié — rien n'est écrit sur disque ni en base.
 */
export const fileInputSchema = z.object({
  name: z.string().trim().min(1).max(255),
  type: z.string().trim().max(255).optional(),
  base64: z.string(),
});
export type FileInput = z.infer<typeof fileInputSchema>;

// ---------------------------------------------------------------------------
// Capabilities
// ---------------------------------------------------------------------------

const contractFieldSchema = z.object({
  key: z.string().trim().min(1),
  label: z.string().trim().min(1).optional(),
  type: z.enum(["string", "number", "boolean", "object", "array"]).default("string"),
  required: z.boolean().default(false),
});

export const capabilityContractSchema = z.object({
  fields: z.array(contractFieldSchema).default([]),
});

export type CapabilityContract = z.infer<typeof capabilityContractSchema>;

const capabilityCleSchema = z
  .string()
  .trim()
  .min(1)
  .regex(/^[a-z0-9]+([._-][a-z0-9]+)*$/, "Clé invalide (minuscules, chiffres, séparés par . _ ou -)");

export const createCapabilitySchema = z.object({
  key: capabilityCleSchema,
  label: z.string().trim().min(1, "Le label est obligatoire"),
  description: z.string().trim().optional(),
  kind: z.enum(CAPABILITY_KINDS),
  contract: capabilityContractSchema,
});

export const updateCapabilitySchema = z.object({
  key: capabilityCleSchema.optional(),
  label: z.string().trim().min(1).optional(),
  description: z.string().trim().nullable().optional(),
  kind: z.enum(CAPABILITY_KINDS).optional(),
  contract: capabilityContractSchema.optional(),
});

// ---------------------------------------------------------------------------
// Dossiers
// ---------------------------------------------------------------------------

// `parentId` null ou absent = racine du catalogue de la Solution.
export const createFolderSchema = z.object({
  solutionId: z.string().trim().min(1),
  name: z.string().trim().min(1, "Le nom est obligatoire"),
  parentId: z.string().trim().min(1).nullable().optional(),
  position: z.number().int().optional(),
});

export const updateFolderSchema = z.object({
  name: z.string().trim().min(1).optional(),
  parentId: z.string().trim().min(1).nullable().optional(),
  position: z.number().int().optional(),
});

// ---------------------------------------------------------------------------
// Réordonnancement (glisser-déposer) — classement manuel persisté.
// Le client envoie l'ordre complet résultant ; le serveur réassigne `ordre` par index.
// Pour les requêtes, `folderId` voyage aussi : un déplacement inter-dossiers est
// enregistré dans le même appel que le repositionnement.
// ---------------------------------------------------------------------------

export const reorderRequestsSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().trim().min(1),
        folderId: z.string().trim().min(1).nullable().default(null),
      })
    )
    .min(1),
});

export const reorderSequencesSchema = z.object({
  items: z.array(z.object({ id: z.string().trim().min(1) })).min(1),
});

// `parentId` OBLIGATOIRE (null = racine) : un défaut à `null` renverrait silencieusement à la
// racine tout dossier qu'un client oublierait de renseigner. Un dépôt déplace ET réordonne.
export const reorderFoldersSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().trim().min(1),
        parentId: z.string().trim().min(1).nullable(),
      })
    )
    .min(1),
});

// ---------------------------------------------------------------------------
// Requêtes
// ---------------------------------------------------------------------------

export const requestHeaderSchema = z.object({
  name: z.string().trim().min(1),
  valueTemplate: z.string(),
});

export const requestQueryParamSchema = z.object({
  key: z.string().trim().min(1),
  valueTemplate: z.string(),
});

export const requestParamSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1)
    .regex(/^[a-zA-Z0-9_]+$/, "Clé de paramètre invalide (lettres, chiffres et _ uniquement)"),
  label: z.string().trim().min(1),
  type: z.enum(PARAM_TYPES).default("string"),
  required: z.boolean().default(false),
  defaultValue: z.string().optional(),
});

// Plafond de sécurité en dur côté executor : 1000 éléments, quelle que soit la taille de page.
export const paginationSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("none") }),
  z.object({
    mode: z.literal("offset_limit"),
    offsetParam: z.string().trim().min(1).default("offset"),
    limitParam: z.string().trim().min(1).default("limit"),
    pageSize: z.number().int().positive().max(1000).default(250),
    startOffset: z.number().int().min(0).default(0),
    // Où partent offset et limite : en paramètres de requête (défaut) ou dans le corps JSON
    // (Saviynt : `{ "offset": "0", "max": "500" }`, valeurs en texte).
    location: z.enum(["query", "body"]).optional(),
  }),
  z.object({
    mode: z.literal("next_link"),
    // Chemin pointillé vers l'URL de la page suivante dans la réponse (ex: "links.next")
    nextPath: z.string().trim().min(1),
    // Facultatif : la réponse donne un jeton (pas une URL), renvoyé dans ce paramètre de requête
    // à l'appel suivant (ex. SailPoint launchers : `next`).
    nextParam: z.string().trim().min(1).optional(),
  }),
]);

export const extractionSchema = z.object({
  // Chemin pointillé localisant le tableau/objet utile dans la réponse ("" = racine)
  rootPath: z.string().trim().default(""),
  // <champ du contrat de capability> -> <chemin pointillé dans l'élément source>
  mapping: z.record(z.string(), z.string().trim().min(1)).default({}),
});

export type Pagination = z.infer<typeof paginationSchema>;
export type Extraction = z.infer<typeof extractionSchema>;

/** Corps commun d'une requête : partagé par la persistance et le mode brouillon du runner. */
const requestCoreShape = {
  method: z.enum(API_METHODS),
  pathTemplate: z.string().trim().min(1, "Le chemin est obligatoire"),
  headers: z.array(requestHeaderSchema).default([]),
  queryParams: z.array(requestQueryParamSchema).default([]),
  bodyType: z.enum(BODY_TYPES).default("none"),
  bodyTemplate: z.string().nullable().optional(),
  params: z.array(requestParamSchema).default([]),
  pagination: paginationSchema.default({ mode: "none" }),
  extraction: extractionSchema.default({ rootPath: "", mapping: {} }),
  // Tri-état : `null` (ou absent) = suivre la config globale des méthodes à confirmer,
  // `true`/`false` = surcharge explicite pour cette requête (cf. validation.ts).
  requiresConfirmation: z.boolean().nullable().optional(),
  // Statut HTTP attendu (optionnel) : si absent, tout 2xx vaut succès.
  expectedStatus: z.number().int().min(100).max(599).nullable().optional(),
  capabilityId: z.string().trim().min(1).nullable().optional(),
};

export const requestDraftSchema = z.object(requestCoreShape);

export const createApiRequestSchema = z.object({
  solutionId: z.string().trim().min(1),
  folderId: z.string().trim().min(1).nullable().optional(),
  name: z.string().trim().min(1, "Le nom est obligatoire"),
  description: z.string().trim().nullable().optional(),
  ...requestCoreShape,
});

export const updateApiRequestSchema = z.object({
  folderId: z.string().trim().min(1).nullable().optional(),
  name: z.string().trim().min(1).optional(),
  description: z.string().trim().nullable().optional(),
  method: z.enum(API_METHODS).optional(),
  pathTemplate: z.string().trim().min(1).optional(),
  headers: z.array(requestHeaderSchema).optional(),
  queryParams: z.array(requestQueryParamSchema).optional(),
  bodyType: z.enum(BODY_TYPES).optional(),
  bodyTemplate: z.string().nullable().optional(),
  params: z.array(requestParamSchema).optional(),
  pagination: paginationSchema.optional(),
  extraction: extractionSchema.optional(),
  requiresConfirmation: z.boolean().nullable().optional(),
  expectedStatus: z.number().int().min(100).max(599).nullable().optional(),
  capabilityId: z.string().trim().min(1).nullable().optional(),
});

export const runRequestSchema = z
  .object({
    requestId: z.string().trim().min(1).optional(),
    requestDraft: requestDraftSchema.optional(),
    environmentId: z.string().trim().min(1),
    inputs: z.record(z.string(), z.unknown()).default({}),
    confirmed: z.boolean().default(false),
  })
  .superRefine((val, ctx) => {
    if (!val.requestId === !val.requestDraft) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Fournir exactement l'un de requestId ou requestDraft",
      });
    }
  });

/**
 * Détection des champs : accepte une requête (enregistrée ou brouillon) OU une séquence.
 * Une séquence produit des lignes, dont on lit les colonnes exactement comme pour une requête.
 */
export const detectFieldsSchema = z
  .object({
    requestId: z.string().trim().min(1).optional(),
    requestDraft: requestDraftSchema.optional(),
    sequenceId: z.string().trim().min(1).optional(),
    environmentId: z.string().trim().min(1),
    inputs: z.record(z.string(), z.unknown()).default({}),
    confirmed: z.boolean().default(false),
  })
  .superRefine((val, ctx) => {
    const sources = [val.requestId, val.requestDraft, val.sequenceId].filter((x) => x !== undefined).length;
    if (sources !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Fournir exactement l'un de requestId, requestDraft ou sequenceId",
      });
    }
  });

// ---------------------------------------------------------------------------
// Séquences (chaînage / itération)
// ---------------------------------------------------------------------------

export const SEQUENCE_STEP_ROLES = ["source", "iterate"] as const;

/**
 * Liaison sortie→entrée d'une étape itérée : alimente un paramètre déclaré de la requête
 * de l'étape avec une valeur prise dans la ligne courante (sortie de l'étape précédente).
 * Ex. { param: "connectorName", fromPath: "connectionName" }.
 */
export const sequenceInputBindingSchema = z.object({
  param: z.string().trim().min(1),
  fromPath: z.string().trim().min(1),
});

/**
 * Étape d'une séquence : référence une REQUÊTE existante du catalogue (réutilisable et
 * exécutable seule), jamais une définition embarquée.
 * - `source` : première étape ; sa collection extraite devient les lignes de travail.
 * - `iterate` : la requête est rejouée une fois par ligne, ses paramètres déclarés étant
 *   alimentés par `inputBindings` depuis la ligne courante ; sa sortie est fusionnée dans la ligne.
 */
export const sequenceStepSchema = z.object({
  role: z.enum(SEQUENCE_STEP_ROLES),
  requestId: z.string().trim().min(1, "La requête de l'étape est obligatoire"),
  inputBindings: z.array(sequenceInputBindingSchema).default([]),
});

export type SequenceStep = z.infer<typeof sequenceStepSchema>;

// Structure imposée : une étape source en tête (sans liaison, pas de ligne précédente),
// puis des étapes d'itération.
const sequenceStepsSchema = z
  .array(sequenceStepSchema)
  .min(1, "Une séquence doit comporter au moins une étape")
  .superRefine((steps, ctx) => {
    if (steps[0]?.role !== "source") {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "La première étape doit être de rôle « source »", path: [0] });
    }
    if (steps[0] && steps[0].inputBindings.length > 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "L'étape source ne peut pas avoir de liaison d'entrée", path: [0, "inputBindings"] });
    }
    steps.slice(1).forEach((step, i) => {
      if (step.role !== "iterate") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Les étapes suivant la source doivent être de rôle « itération »",
          path: [i + 1],
        });
      }
    });
  });

export const createApiSequenceSchema = z.object({
  solutionId: z.string().trim().min(1),
  name: z.string().trim().min(1, "Le nom est obligatoire"),
  description: z.string().trim().nullable().optional(),
  capabilityId: z.string().trim().min(1).nullable().optional(),
  steps: sequenceStepsSchema,
});

export const updateApiSequenceSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().trim().nullable().optional(),
  capabilityId: z.string().trim().min(1).nullable().optional(),
  steps: sequenceStepsSchema.optional(),
});

const sequenceDraftSchema = z.object({
  capabilityId: z.string().trim().min(1).nullable().optional(),
  steps: sequenceStepsSchema,
});

export const runSequenceSchema = z
  .object({
    sequenceId: z.string().trim().min(1).optional(),
    sequenceDraft: sequenceDraftSchema.optional(),
    environmentId: z.string().trim().min(1),
    inputs: z.record(z.string(), z.unknown()).default({}),
    confirmed: z.boolean().default(false),
  })
  .superRefine((val, ctx) => {
    if (!val.sequenceId === !val.sequenceDraft) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Fournir exactement l'un de sequenceId ou sequenceDraft" });
    }
  });

/** Définition exécutable d'une requête : depuis la base OU construite à la volée (brouillon). */
export type ApiRequestDefinition = {
  name?: string;
  method: (typeof API_METHODS)[number];
  pathTemplate: string;
  headers: z.infer<typeof requestHeaderSchema>[];
  queryParams: z.infer<typeof requestQueryParamSchema>[];
  bodyType: (typeof BODY_TYPES)[number];
  bodyTemplate?: string | null;
  params: z.infer<typeof requestParamSchema>[];
  pagination: Pagination;
  extraction: Extraction;
  /** Résolu : config globale des méthodes à confirmer, sauf surcharge de la requête. */
  requiresConfirmation: boolean;
  /** Statut HTTP attendu (optionnel) : si absent, tout 2xx vaut succès. */
  expectedStatus?: number | null;
};

// ---------------------------------------------------------------------------
// Import d'une collection Postman — le serveur reçoit des définitions DÉJÀ converties (la
// conversion vit dans un seul module, côté client) et garde le seul rôle qu'on ne délègue pas :
// valider. Chaque définition est revalidée une à une pour nommer la requête fautive.
// ---------------------------------------------------------------------------

export const POSTMAN_IMPORT_MAX_REQUESTS = 5000;

export const postmanImportSchema = z.object({
  solutionId: z.string().trim().min(1),
  destinationFolderId: z.string().trim().min(1).nullable(),
  folders: z
    .array(
      z.object({
        tempId: z.string().trim().min(1),
        parentTempId: z.string().trim().min(1).nullable(),
        name: z.string().trim().min(1),
      })
    )
    .max(POSTMAN_IMPORT_MAX_REQUESTS),
  requests: z
    .array(z.object({ folderTempId: z.string().trim().min(1).nullable(), definition: z.unknown() }))
    .min(1)
    .max(POSTMAN_IMPORT_MAX_REQUESTS),
});

/** Définition importée : le cœur d'une requête, sans capability ni surcharge de confirmation. */
export const importedRequestDefinitionSchema = requestDraftSchema
  .omit({ capabilityId: true, requiresConfirmation: true, expectedStatus: true })
  .extend({
    name: z.string().trim().min(1, "Le nom est obligatoire"),
    description: z.string().trim().nullable().optional(),
  });

// ---------------------------------------------------------------------------
// Rattachement en lot de requêtes à des capabilities (après un import Postman) : capability
// existante OU créée dans le même geste, avec le mapping d'extraction qui couvre son contrat.
// ---------------------------------------------------------------------------

export const attachCapabilitiesSchema = z.object({
  solutionId: z.string().trim().min(1),
  items: z
    .array(
      z
        .object({
          requestId: z.string().trim().min(1),
          capabilityId: z.string().trim().min(1).optional(),
          create: createCapabilitySchema.optional(),
          extraction: extractionSchema,
        })
        .refine((item) => !item.capabilityId !== !item.create, "Fournir exactement l'un de capabilityId ou create")
    )
    .min(1)
    .max(POSTMAN_IMPORT_MAX_REQUESTS),
});
