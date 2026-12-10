import { z } from "zod";
import { DATE_FORMATS, DATE_OPERATORS, isDateOperator, resoudreReference } from "../lib/dateCriteria";

/**
 * Dashboards : composition de widgets rattachée à une Solution.
 *
 * Un widget consomme une CAPABILITY par sa clé (jamais un id de requête ni de séquence) —
 * même principe que les autres features. Il ne contient que de la configuration d'affichage :
 * aucune donnée d'exécution n'est persistée.
 */

export const WIDGET_TYPES = ["stat", "gauge", "pie", "bar", "table"] as const;
export type WidgetType = (typeof WIDGET_TYPES)[number];

/**
 * Correspondance d'affichage : la valeur brute renvoyée par l'API n'est pas toujours
 * lisible (`1`/`0`, `ACTIVE`/`DISABLED`). On la traduit en libellé + couleur au rendu,
 * sans jamais altérer la donnée sous-jacente.
 */
export const valueMappingSchema = z.object({
  field: z.string().trim().min(1),
  entries: z
    .array(
      z.object({
        // Comparée en chaîne : les API renvoient indifféremment 1, "1" ou true.
        value: z.string(),
        label: z.string().trim().min(1),
        // Rôle de statut (sévérité) : good | neutral | warning | serious | critical.
        color: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Sévérité de la valeur : good, neutral, warning, serious ou critical."),
      })
    )
    .default([]),
});

/** Comment transformer les lignes d'une capability en données affichables. */
export const aggregationSchema = z.discriminatedUnion("mode", [
  // Nombre de lignes (après filtre) — tuile.
  z.object({ mode: z.literal("count") }),
  // Groupé par champ → une part / une barre par valeur distincte.
  z.object({ mode: z.literal("countBy"), field: z.string().trim().min(1) }),
  // Somme d'un champ numérique, éventuellement groupée.
  z.object({
    mode: z.literal("sum"),
    field: z.string().trim().min(1),
    groupBy: z.string().trim().min(1).nullable().optional(),
  }),
  // Part des lignes dont `field` vaut `equals`, sur le total — jauge / taux.
  z.object({ mode: z.literal("ratio"), field: z.string().trim().min(1), equals: z.string() }),
  // Lignes brutes, colonnes choisies — tableau.
  z.object({ mode: z.literal("raw"), fields: z.array(z.string().trim().min(1)).default([]) }),
]);

export type Aggregation = z.infer<typeof aggregationSchema>;

/**
 * Critères de filtrage des lignes AVANT agrégation. Permet une analyse fine des données de
 * réponse : « sources dont `deleteThreshold` > 40 », « connecteurs dont un attribut ne contient
 * pas `statusColumn` », etc. `is_null`/`is_not_null` ignorent la valeur.
 */
export const FILTER_OPERATORS = [
  "equals",
  "not_equals",
  "contains",
  "not_contains",
  "gt",
  "lt",
  "gte",
  "lte",
  "is_null",
  "is_not_null",
  // Opérateurs de date (cf. lib/dateCriteria) : distincts de gt/lt, qui restent numériques.
  ...DATE_OPERATORS,
] as const;

const filterConditionSchema = z
  .object({
    field: z.string().trim().min(1),
    operator: z.enum(FILTER_OPERATORS),
    value: z.string().default(""),
    // Format de lecture des dates de la donnée. Ne sert qu'aux opérateurs de date ; absent = `auto`.
    dateFormat: z.enum(DATE_FORMATS).optional(),
  })
  .superRefine((condition, ctx) => {
    // Une référence illisible est refusée à l'enregistrement : à l'exécution, elle ne ferait
    // qu'exclure silencieusement toutes les lignes.
    if (isDateOperator(condition.operator) && !resoudreReference(condition.value, condition.dateFormat ?? "auto", new Date())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["value"],
        message: `Date ou expression de date invalide pour « ${condition.field} » : « ${condition.value} » (exemples : today - 30d, now - 12h, 2026-01-31)`,
      });
    }
  });

export type FilterCondition = z.infer<typeof filterConditionSchema>;

/**
 * Critère portant sur une LISTE d'objets (`conditions`, `actions`…).
 *
 * Ses sous-critères s'évaluent sur le MÊME élément. Sans ce regroupement, « attribute =
 * statuskey » et « condition = EQUALS » écrits comme deux critères indépendants pourraient
 * être satisfaits par deux éléments différents, et le widget compterait une règle qui ne
 * répond pas à la question posée.
 *
 * - `any`  : au moins un élément satisfait les sous-critères ;
 * - `all`  : tous les éléments les satisfont — et la liste n'est pas vide (« tous les
 *   propriétaires sont actifs » ne doit pas être vrai quand il n'y a aucun propriétaire) ;
 * - `none` : aucun élément ne les satisfait.
 *
 * Sans sous-critère, `any` signifie « liste non vide » et `none` « liste vide ». Un sous-critère
 * sur le champ `.` vise l'élément lui-même (liste de valeurs simples).
 */
export const LIST_QUANTIFIERS = ["any", "all", "none"] as const;

const listConditionGroupSchema = z.object({
  kind: z.literal("list"),
  array: z.string().trim().min(1),
  quantifier: z.enum(LIST_QUANTIFIERS).default("any"),
  match: z.enum(["all", "any"]).default("all"),
  conditions: z.array(filterConditionSchema).default([]),
});

export type ListConditionGroup = z.infer<typeof listConditionGroupSchema>;

/**
 * Filtre d'un widget. Rétrocompatible : l'ancien format `{ field, equals }` est normalisé en
 * une condition `equals` unique, pour que les widgets et packages déjà enregistrés restent valides.
 */
export const filterSchema = z.preprocess(
  (val) => {
    if (val && typeof val === "object" && "equals" in val && !("conditions" in val)) {
      const ancien = val as { field: string; equals: string };
      return { match: "all", conditions: [{ field: ancien.field, operator: "equals", value: ancien.equals }] };
    }
    return val;
  },
  z.object({
    // "all" = toutes les conditions (ET), "any" = au moins une (OU).
    match: z.enum(["all", "any"]).default("all"),
    // Le groupe d'abord : son `kind` littéral le distingue sans ambiguïté. Un critère simple,
    // seule forme connue avant la v10, passe par la seconde branche inchangée.
    conditions: z.array(z.union([listConditionGroupSchema, filterConditionSchema])).default([]),
  })
);

export type WidgetFilter = z.infer<typeof filterSchema>;

/**
 * Niveau de conformité d'un widget : trois bandes déduites de SA valeur.
 *
 * `direction` est indispensable et n'est pas un raffinement : un décompte de violations est
 * conforme à 0 et alarmant en montant, tandis qu'un taux de couverture (« % de comptes avec
 * MFA ») est conforme à 100 et alarmant en descendant. Un modèle qui ne saurait dire que
 * « 0 c'est bien » serait faux pour toutes les jauges.
 *
 * Deux bornes, donc trois bandes — conforme / attention / critique. `serious` reste réservé
 * à la sévérité par LIGNE (`severityField`), qui répond à une autre question.
 */
export const COMPLIANCE_DIRECTIONS = ["lower_is_better", "higher_is_better"] as const;
export type ComplianceDirection = (typeof COMPLIANCE_DIRECTIONS)[number];

export const complianceSchema = z.object({
  direction: z.enum(COMPLIANCE_DIRECTIONS),
  /** Jusqu'à cette valeur incluse (ou à partir d'elle si higher_is_better) : conforme. */
  good: z.number(),
  /** Au-delà de `good` et jusqu'à cette valeur incluse : attention. Ensuite : critique. */
  warning: z.number(),
});

export type Compliance = z.infer<typeof complianceSchema>;

/**
 * Types de widget évaluables. Un camembert ou un histogramme montre une RÉPARTITION : il n'a
 * pas de valeur unique à juger, et afficher un vert rassurant sur un total que personne n'a
 * décidé d'évaluer serait pire que ne rien afficher.
 */
const COMPLIANCE_ELIGIBLE: readonly WidgetType[] = ["stat", "gauge", "table"];

export function supportsCompliance(type: WidgetType): boolean {
  return COMPLIANCE_ELIGIBLE.includes(type);
}

/** Agrégations acceptées par type de widget (contrôlé à l'enregistrement). */
const COMPATIBLE: Record<WidgetType, Aggregation["mode"][]> = {
  stat: ["count", "sum", "ratio"],
  gauge: ["ratio"],
  pie: ["countBy", "sum"],
  bar: ["countBy", "sum"],
  table: ["raw"],
};

/** Configuration d'affichage d'un widget, partagée par l'objet de catalogue et le runtime. */
const widgetConfigShape = {
  type: z.enum(WIDGET_TYPES),
  title: z.string().trim().min(1, "Le titre du widget est obligatoire"),
  capabilityKey: z.string().trim().min(1, "La source du widget est obligatoire"),
  aggregation: aggregationSchema,
  filter: filterSchema.nullable().optional(),
  valueMappings: z.array(valueMappingSchema).default([]),
  // Champ dont la correspondance (couleur good/warning/serious/critical) tinte les lignes
  // de la modale de détail — indépendant du champ d'agrégation, `null` = pas de tinte.
  severityField: z.string().trim().min(1).nullable().optional(),
  // Niveau de conformité déduit de la valeur du widget. `null`/absent = non évalué.
  compliance: complianceSchema.nullable().optional(),
  // Largeur en colonnes d'une grille de 4 ; la hauteur s'adapte au contenu.
  layout: z.object({ w: z.number().int().min(1).max(4) }).default({ w: 1 }),
};

/** Cohérence type↔agrégation, contrôlée à l'enregistrement (partagée par toutes les formes). */
function refineWidgetCompatibility(
  widget: { type: WidgetType; aggregation: Aggregation; compliance?: Compliance | null },
  ctx: z.RefinementCtx
): void {
  if (widget.compliance) {
    if (!supportsCompliance(widget.type)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Un widget « ${widget.type} » montre une répartition : il n'a pas de valeur unique à évaluer`,
        path: ["compliance"],
      });
    }
    // Les bornes doivent se suivre DANS LE SENS déclaré, sinon une bande est vide et une
    // partie des valeurs ne tombe dans aucun cas prévu.
    const { direction, good, warning } = widget.compliance;
    const ordonnees = direction === "lower_is_better" ? good <= warning : good >= warning;
    if (!ordonnees) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          direction === "lower_is_better"
            ? "Le seuil « conforme » doit être inférieur ou égal au seuil « attention »"
            : "Le seuil « conforme » doit être supérieur ou égal au seuil « attention »",
        path: ["compliance", "warning"],
      });
    }
  }
  if (!COMPATIBLE[widget.type].includes(widget.aggregation.mode)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `L'agrégation « ${widget.aggregation.mode} » n'est pas compatible avec un widget « ${widget.type} »`,
      path: ["aggregation", "mode"],
    });
  }
  const needsGroup = widget.type === "pie" || widget.type === "bar";
  if (needsGroup && widget.aggregation.mode === "sum" && !widget.aggregation.groupBy) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Une somme affichée en camembert ou en barres doit être groupée par un champ",
      path: ["aggregation", "groupBy"],
    });
  }
}

// Widget « runtime » : configuration + id. C'est la forme que consomme le calcul (computeWidgetData)
// et la persistance historique embarquée (packages v6, migration). Un objet de catalogue s'y
// convertit trivialement (id de la ligne + config).
export const widgetSchema = z.object({ id: z.string().trim().min(1), ...widgetConfigShape }).superRefine(refineWidgetCompatibility);

export type Widget = z.infer<typeof widgetSchema>;

// Widget de catalogue (entité) — création : config + solution + rang optionnel.
export const createDashboardWidgetSchema = z
  .object({ solutionId: z.string().trim().min(1), position: z.number().int().optional(), ...widgetConfigShape })
  .superRefine(refineWidgetCompatibility);

// Mise à jour : la config entière est renvoyée par l'éditeur (comme une requête), jamais un patch partiel.
export const updateDashboardWidgetSchema = z.object(widgetConfigShape).superRefine(refineWidgetCompatibility);

// Réordonnancement des widgets de catalogue (glisser-déposer).
export const reorderDashboardWidgetsSchema = z.object({
  items: z.array(z.object({ id: z.string().trim().min(1) })).min(1),
});

export const createDashboardSchema = z.object({
  solutionId: z.string().trim().min(1),
  name: z.string().trim().min(1, "Le nom est obligatoire"),
  description: z.string().trim().nullable().optional(),
  // Références ORDONNÉES vers des widgets de catalogue (ids).
  widgetIds: z.array(z.string().trim().min(1)).default([]),
});

export const updateDashboardSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().trim().nullable().optional(),
  widgetIds: z.array(z.string().trim().min(1)).optional(),
});

// Réordonnancement des dashboards (glisser-déposer) — pilote leur ordre de rendu en Supervision.
export const reorderDashboardsSchema = z.object({
  items: z.array(z.object({ id: z.string().trim().min(1) })).min(1),
});

export const runDashboardSchema = z.object({
  environmentId: z.string().trim().min(1),
  confirmed: z.boolean().default(false),
});

/**
 * Supervision : la même exécution, éventuellement RESTREINTE à une capability.
 *
 * C'est le rafraîchissement d'un widget. On ne rejoue pas « ce widget » mais sa SOURCE : tous
 * les widgets qui consomment la même capability — fussent-ils dans d'autres dashboards — sont
 * recalculés ensemble, sur un seul appel. Rafraîchir widget par widget aurait appelé trois
 * fois la même API pour trois tuiles qui la partagent, et laissé les deux autres afficher
 * l'ancienne valeur à côté de la nouvelle.
 */
export const runSupervisionSchema = runDashboardSchema.extend({
  capabilityKey: z.string().trim().min(1).optional(),
});
