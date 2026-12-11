import { z } from "zod";
import { FILE_INPUTS_MAX_TOTAL_BYTES, fileInputSchema } from "./apiCatalog.schema";

/**
 * Schémas des scénarios d'opérations en masse : une chaîne d'appels du catalogue rejouée pour
 * chaque ligne d'un fichier.
 *
 * Le fichier lui-même n'apparaît nulle part ici : il est lu dans le navigateur, et seules les
 * LIGNES (déjà découpées en valeurs) transitent au moment de l'exécution.
 *
 * Un scénario n'appartient à AUCUNE solution : chaque étape porte sa cible, donc sa solution.
 * C'est ce qui permet d'enchaîner deux plateformes sur la même ligne.
 */

export const STEP_TARGET_KINDS = [
  "request",
  "sequence",
  "capability",
  "wait",
  "condition",
  "forEach",
  "set",
  "stop",
] as const;
/** Opérateurs d'une condition : une seule règle, gauche OPÉRATEUR droite. */
export const CONDITION_OPERATORS = [
  "isEmpty",
  "isNotEmpty",
  "equals",
  "notEquals",
  "contains",
  "matches",
  "greaterThan",
  "lessThan",
] as const;
/** Profondeur maximale d'imbrication (condition dans une boucle dans une condition…). */
export const MAX_STEP_DEPTH = 5;
/** Pause maximale d'une étape « attente » : au-delà, c'est un autre lot qu'il faut planifier. */
export const WAIT_MAX_SECONDS = 300;
export const STEP_ERROR_POLICIES = ["stopRow", "continue"] as const;

/**
 * Cible d'une étape : une requête ou une séquence précise (qui désignent leur solution par
 * elles-mêmes), ou une CLÉ de capability — portable, servie par la solution qui l'implémente.
 *
 * `solutionId` épingle facultativement la solution qui doit servir la capability : utile quand
 * plusieurs environnements du lot l'implémentent, cas qui serait sinon ambigu (cf. plan).
 *
 * `wait` n'appelle rien : il met la LIGNE en pause, le temps qu'un changement asynchrone de la
 * plateforme prenne effet avant l'étape suivante.
 */
export const aliasSchema = z
  .string()
  .trim()
  .min(1)
  .regex(/^[a-zA-Z0-9_]+$/, "Alias invalide (lettres, chiffres et _ uniquement)");

/** Étapes imbriquées : une condition porte deux branches, une boucle son corps. */
const nestedSteps = () => z.array(z.lazy(() => bulkStepSchema)).default([]);

/*
 * Étapes de FLUX : elles n'appellent rien.
 * - `condition` : chaque ligne suit `then` ou `else`, puis les deux branches se rejoignent ;
 * - `forEach` : rejoue `steps` pour chaque élément d'une liste (gabarit découpé sur `separator`),
 *   l'élément courant étant exposé sous l'alias `as` ;
 * - `set` : calcule une valeur (gabarit) exposée sous l'alias `as` ;
 * - `stop` : termine la ligne, comptée ignorée (`skipped`) ou en échec (`failed`).
 * Un gabarit cite `{nom}` : une sortie précédente de ce nom, sinon la colonne du fichier.
 */
export const stepTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("request"), id: z.string().trim().min(1) }),
  z.object({ kind: z.literal("sequence"), id: z.string().trim().min(1) }),
  z.object({
    kind: z.literal("capability"),
    key: z.string().trim().min(1),
    solutionId: z.string().trim().min(1).nullable().optional(),
  }),
  z.object({ kind: z.literal("wait"), seconds: z.number().int().min(1).max(WAIT_MAX_SECONDS) }),
  z.object({
    kind: z.literal("condition"),
    left: z.string(),
    operator: z.enum(CONDITION_OPERATORS),
    right: z.string().default(""),
    then: nestedSteps(),
    else: nestedSteps(),
  }),
  z.object({
    kind: z.literal("forEach"),
    items: z.string().trim().min(1),
    separator: z.string().min(1).default(","),
    as: aliasSchema,
    steps: nestedSteps(),
  }),
  z.object({ kind: z.literal("set"), as: aliasSchema, value: z.string() }),
  z.object({ kind: z.literal("stop"), outcome: z.enum(["skipped", "failed"]).default("skipped") }),
]);

/**
 * Ce qui alimente un paramètre déclaré : une COLONNE du fichier, la SORTIE d'une étape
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
  as: aliasSchema,
  fromPath: z.string().trim().min(1),
});

export type BulkStepTarget =
  | { kind: "request"; id: string }
  | { kind: "sequence"; id: string }
  | { kind: "capability"; key: string; solutionId?: string | null }
  | { kind: "wait"; seconds: number }
  | {
      kind: "condition";
      left: string;
      operator: (typeof CONDITION_OPERATORS)[number];
      right: string;
      then: BulkStep[];
      else: BulkStep[];
    }
  | { kind: "forEach"; items: string; separator: string; as: string; steps: BulkStep[] }
  | { kind: "set"; as: string; value: string }
  | { kind: "stop"; outcome: "skipped" | "failed" };

export type BulkStep = {
  name?: string;
  target: BulkStepTarget;
  mappings: z.infer<typeof stepMappingSchema>[];
  outputs: z.infer<typeof stepOutputSchema>[];
  onError: (typeof STEP_ERROR_POLICIES)[number];
};

// Type explicite : le schéma est récursif (une étape peut en contenir d'autres).
export const bulkStepSchema: z.ZodType<BulkStep> = z.object({
  name: z.string().trim().min(1).optional(),
  target: stepTargetSchema,
  mappings: z.array(stepMappingSchema).default([]),
  outputs: z.array(stepOutputSchema).default([]),
  // `stopRow` par défaut : sur une opération de masse, poursuivre une ligne dont une étape a
  // échoué enchaînerait des appels sur un état incertain.
  onError: z.enum(STEP_ERROR_POLICIES).default("stopRow"),
});


const stepsSchema = z
  .array(bulkStepSchema)
  .min(1, "Un scénario doit comporter au moins une étape")
  .superRefine((steps, ctx) => {
    // Un alias est unique dans TOUT l'arbre : une sortie de branche reste lisible après la jonction.
    const alias = new Set<string>();
    const ajouterAlias = (as: string, path: (string | number)[]) => {
      if (alias.has(as)) {
        ctx.addIssue({ code: "custom", message: `Alias de sortie en double : ${as}`, path });
      }
      alias.add(as);
    };
    const visiter = (liste: BulkStep[], path: (string | number)[], depth: number) => {
      if (depth > MAX_STEP_DEPTH) {
        ctx.addIssue({ code: "custom", message: `Imbrication trop profonde (max ${MAX_STEP_DEPTH})`, path });
        return;
      }
      liste.forEach((step, index) => {
        const ici = [...path, index];
        for (const output of step.outputs) ajouterAlias(output.as, [...ici, "outputs"]);
        const t = step.target;
        if (t.kind === "set" || t.kind === "forEach") ajouterAlias(t.as, [...ici, "target", "as"]);
        const params = step.mappings.map((m) => m.param);
        const doublons = params.filter((p, i) => params.indexOf(p) !== i);
        if (doublons.length > 0) {
          ctx.addIssue({
            code: "custom",
            message: `Paramètre alimenté deux fois : ${[...new Set(doublons)].join(", ")}`,
            path: [...ici, "mappings"],
          });
        }
        if (t.kind === "condition") {
          visiter(t.then, [...ici, "target", "then"], depth + 1);
          visiter(t.else, [...ici, "target", "else"], depth + 1);
        } else if (t.kind === "forEach") {
          visiter(t.steps, [...ici, "target", "steps"], depth + 1);
        }
      });
    };
    visiter(steps, [], 1);
  });

export const createBulkScenarioSchema = z.object({
  name: z.string().trim().min(1, "Le nom est obligatoire"),
  description: z.string().trim().nullable().optional(),
  steps: stepsSchema,
});

export const updateBulkScenarioSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().trim().nullable().optional(),
  steps: stepsSchema.optional(),
});

export const reorderBulkScenariosSchema = z.object({
  items: z.array(z.object({ id: z.string().trim().min(1) })).min(1),
});

/** Une ligne du fichier : colonnes → valeurs, telles que lues dans le navigateur. */
export const bulkRowSchema = z.record(z.string(), z.string());

/**
 * Exécution d'un scénario. Les environnements ciblés sont fournis d'abord (ils décident quelle
 * solution sert quelle étape) ; `simulate` résout tout sans rien envoyer ; `pilotRows` limite
 * le lot aux N premières lignes.
 */
export const runBulkScenarioSchema = z.object({
  scenarioId: z.string().trim().min(1),
  // Vide pour un scénario sans appel (uniquement des étapes de flux) : rien à servir.
  environmentIds: z.array(z.string().trim().min(1)).default([]),
  /**
   * Lignes du fichier. VIDE = pas de fichier : le scénario s'exécute UNE fois. Admis seulement
   * pour un scénario qui ne lit aucune colonne — le plan le refuse sinon.
   */
  rows: z.array(bulkRowSchema).default([]),
  simulate: z.boolean().default(false),
  confirmed: z.boolean().default(false),
  pilotRows: z.number().int().positive().nullable().optional(),
  /** Arrêt après N échecs consécutifs (coupe-circuit) ; `null` = pas de coupe-circuit. */
  stopAfterConsecutiveErrors: z.number().int().positive().nullable().optional(),
  /**
   * Fichiers joints au lot, lus dans le navigateur. Un paramètre `file` alimenté par une
   * colonne ou une valeur fixe y désigne un fichier PAR SON NOM : une colonne donne un fichier
   * par ligne, une valeur fixe le même fichier pour toutes. Gardés en mémoire le temps du lot.
   */
  files: z
    .array(fileInputSchema)
    .max(1000)
    .default([])
    .refine((files) => files.reduce((n, f) => n + Math.floor((f.base64.length * 3) / 4), 0) <= FILE_INPUTS_MAX_TOTAL_BYTES, {
      message: "Fichiers joints trop volumineux",
    })
    .refine((files) => new Set(files.map((f) => f.name)).size === files.length, { message: "Deux fichiers joints portent le même nom" }),
});

/**
 * Plan d'exécution : ce que l'écran demande avant de proposer le lancement.
 *
 * `columns` est facultatif — l'aperçu des étapes est affiché AVANT le choix du fichier, et ne
 * demande donc que les environnements.
 */
export const planBulkScenarioSchema = z.object({
  scenarioId: z.string().trim().min(1),
  environmentIds: z.array(z.string().trim().min(1)).default([]),
  columns: z.array(z.string()).default([]),
});
