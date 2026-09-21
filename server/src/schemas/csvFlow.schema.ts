import { z } from "zod";

/**
 * Schémas des flux CSV : une chaîne d'appels du catalogue rejouée pour chaque ligne d'un
 * fichier CSV.
 *
 * Le fichier lui-même n'apparaît nulle part ici : il est lu dans le navigateur, et seules les
 * LIGNES (déjà découpées en valeurs) transitent au moment de l'exécution.
 */

export const STEP_TARGET_KINDS = ["request", "sequence", "capability"] as const;
export const STEP_ERROR_POLICIES = ["stopRow", "continue"] as const;

/**
 * Cible d'une étape : une requête ou une séquence précise, ou une CLÉ de capability.
 * Le ciblage par capability rend le flux portable : la Solution fournit l'implémentation.
 */
export const stepTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("request"), id: z.string().trim().min(1) }),
  z.object({ kind: z.literal("sequence"), id: z.string().trim().min(1) }),
  z.object({ kind: z.literal("capability"), key: z.string().trim().min(1) }),
]);

/**
 * Ce qui alimente un paramètre déclaré : une COLONNE du CSV, la SORTIE d'une étape
 * précédente (par son alias), ou une valeur FIXE identique pour toutes les lignes.
 *
 * Correspondance explicite, jamais une égalité de noms : un extrait métier garde ses
 * intitulés de colonnes.
 */
export const stepMappingSchema = z.object({
  param: z.string().trim().min(1),
  source: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("column"), name: z.string().trim().min(1) }),
    z.object({ kind: z.literal("output"), alias: z.string().trim().min(1) }),
    z.object({ kind: z.literal("constant"), value: z.string() }),
  ]),
});

/**
 * `alias ← chemin dans la réponse` : rend une valeur de l'étape disponible aux étapes
 * suivantes de la MÊME ligne (`{id_cree}`).
 */
export const stepOutputSchema = z.object({
  as: z
    .string()
    .trim()
    .min(1)
    .regex(/^[a-zA-Z0-9_]+$/, "Alias invalide (lettres, chiffres et _ uniquement)"),
  fromPath: z.string().trim().min(1),
});

export const csvFlowStepSchema = z.object({
  nom: z.string().trim().min(1).optional(),
  target: stepTargetSchema,
  mappings: z.array(stepMappingSchema).default([]),
  outputs: z.array(stepOutputSchema).default([]),
  // `stopRow` par défaut : sur une opération de masse, poursuivre une ligne dont une étape a
  // échoué enchaînerait des appels sur un état incertain.
  onError: z.enum(STEP_ERROR_POLICIES).default("stopRow"),
});

export type CsvFlowStep = z.infer<typeof csvFlowStepSchema>;

const stepsSchema = z
  .array(csvFlowStepSchema)
  .min(1, "Un flux doit comporter au moins une étape")
  .superRefine((steps, ctx) => {
    const alias = new Set<string>();
    steps.forEach((step, index) => {
      for (const output of step.outputs) {
        if (alias.has(output.as)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Alias de sortie en double : ${output.as}`,
            path: [index, "outputs"],
          });
        }
        alias.add(output.as);
      }
      const params = step.mappings.map((m) => m.param);
      const doublons = params.filter((p, i) => params.indexOf(p) !== i);
      if (doublons.length > 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Paramètre alimenté deux fois : ${[...new Set(doublons)].join(", ")}`,
          path: [index, "mappings"],
        });
      }
    });
  });

export const createCsvFlowSchema = z.object({
  solutionId: z.string().trim().min(1),
  nom: z.string().trim().min(1, "Le nom est obligatoire"),
  description: z.string().trim().nullable().optional(),
  steps: stepsSchema,
});

export const updateCsvFlowSchema = z.object({
  nom: z.string().trim().min(1).optional(),
  description: z.string().trim().nullable().optional(),
  steps: stepsSchema.optional(),
});

export const reorderCsvFlowsSchema = z.object({
  items: z.array(z.object({ id: z.string().trim().min(1) })).min(1),
});

/** Une ligne du CSV : colonnes → valeurs, telles que lues dans le navigateur. */
export const csvRowSchema = z.record(z.string(), z.string());

/**
 * Exécution d'un flux. Les lignes arrivent par lots ; `simulate` résout tout sans rien
 * envoyer ; `pilotRows` limite le lot aux N premières lignes (exécution pilote).
 */
export const runCsvFlowSchema = z.object({
  flowId: z.string().trim().min(1),
  environnementIds: z.array(z.string().trim().min(1)).min(1),
  rows: z.array(csvRowSchema).min(1),
  simulate: z.boolean().default(false),
  confirmed: z.boolean().default(false),
  pilotRows: z.number().int().positive().nullable().optional(),
  /** Arrêt après N échecs consécutifs (coupe-circuit) ; `null` = pas de coupe-circuit. */
  stopAfterConsecutiveErrors: z.number().int().positive().nullable().optional(),
});

/** Validation d'en-têtes : ce que l'écran d'exécution envoie avant de proposer le lancement. */
export const validateCsvFlowSchema = z.object({
  flowId: z.string().trim().min(1),
  columns: z.array(z.string()).default([]),
});
