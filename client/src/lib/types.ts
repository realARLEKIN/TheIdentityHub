export type Champ = { key: string; label: string; secret: boolean };

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type BodyType = "none" | "json" | "form_urlencoded";

export type TokenRequest = {
  method: HttpMethod;
  path: string;
  headers: { name: string; value_template: string }[];
  body_type: BodyType;
  body_template?: string;
};

export type TokenExtraction = {
  token_path: string;
  expires_in_path?: string;
  default_ttl_seconds?: number;
};

export type HealthCheckConfig = {
  path: string;
  method: "GET" | "HEAD" | "POST";
  expected_status?: number;
};

export type AuthDefinition =
  | {
      mode: "token_request";
      fields: Champ[];
      token_request: TokenRequest;
      token_extraction: TokenExtraction;
      injection: { header: string; value_template: string };
      health_check?: HealthCheckConfig;
    }
  | {
      mode: "basic";
      fields: Champ[];
      injection: { header: string; value_template: string };
      health_check?: HealthCheckConfig;
    }
  | {
      mode: "custom";
      fields: Champ[];
      injection: { headers: { name: string; value_template: string }[] };
      health_check?: HealthCheckConfig;
    };

/**
 * Message émis par le serveur sous forme de clé i18n + paramètres : le serveur ignore la
 * langue de l'utilisateur, la traduction se fait ici via t(key, params).
 */
export type I18nMessage = { key: string; params?: Record<string, string | number> };

export type HealthStatus = "ok" | "auth_failed" | "unreachable" | "unverified" | "error";

export type HealthStep = { label: I18nMessage; ok: boolean; detail?: I18nMessage; durationMs?: number };

export type HealthResult = {
  status: HealthStatus;
  httpStatus?: number;
  durationMs: number;
  message: I18nMessage;
  steps: HealthStep[];
};

export type HealthReport = {
  environmentId: string;
  clientId: string | null;
  clientName: string | null;
  solutionName: string | null;
  classification: string;
  tenantName: string;
  result: HealthResult;
};

export type AuthMethod = {
  id: string;
  name: string;
  definition: AuthDefinition;
  createdAt: string;
  updatedAt: string;
  _count?: { solutions: number };
};

export type Solution = {
  id: string;
  name: string;
  logo: string | null;
  formatUrlTenant: string;
  formatUrlApi: string;
  authMethodId: string;
  authMethod?: AuthMethod;
  /** Visualiseur rattaché (ex. "isc-identity"), ou null. */
  visualizer?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Client = {
  id: string;
  name: string;
  logo: string | null;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: { environments: number };
  environments?: Environment[];
};

/** Détail des objets dépendants renvoyé par un DELETE refusé (409) — cf. routes DELETE côté serveur. */
export type DeleteDependents = Partial<{
  environments: number;
  flowMatrices: number;
  specifications: number;
  solutions: number;
  apiRequests: number;
  apiSequences: number;
  dashboards: number;
  procedures: number;
  comparatorTypes: number;
}>;

export type Environment = {
  id: string;
  clientId: string;
  solutionId: string;
  classification: string;
  tenantName: string;
  active: boolean;
  /** Tenant de démonstration : substitue `-demo` au marqueur {demo} des URL de la Solution. */
  demoTenant: boolean;
  createdAt: string;
  updatedAt: string;
  client?: Client;
  solution?: Solution;
  credentials: Record<string, string> | null;
};

/** Niveau de contraste global de l'interface (piloté depuis le Branding). */
export const UI_CONTRAST_LEVELS = ["flat", "soft", "strong"] as const;
export type UiContrast = (typeof UI_CONTRAST_LEVELS)[number];

export type AppSettings = {
  id: string;
  primaryColor: string;
  uiContrast: UiContrast;
  logo: string | null;
  /** Méthodes HTTP demandant confirmation avant exécution d'une requête du catalogue. */
  confirmMethods: ApiMethod[];
  /** Plafond du nombre d'items récupérés (pagination, itération de séquence) — 0 = pas de limite. */
  maxIterationItems: number;
  /** Nombre de lignes par page par défaut pour les tableaux paginés (modale de détail d'un widget, etc.). */
  defaultPageSize: number;
  /** Appels de capability menés en parallèle par une exécution de tableaux de bord (1 = séquentiel). */
  supervisionConcurrency: number;
  /** Lignes d'un fichier traitées en parallèle par une opération en masse (1 = l'une après l'autre). */
  bulkConcurrency: number;
  /** index.json du registre de packs (https), ou null. */
  packRegistryUrl: string | null;
  updatedAt: string;
};

export type ExportedAuthMethod = { ref: string; name: string; definition: AuthDefinition };
export type ExportedSolution = {
  ref: string;
  name: string;
  logo: string | null;
  formatUrlTenant: string;
  formatUrlApi: string;
  authMethodRef: string;
};
export type ExportedClient = { ref: string; name: string; logo: string | null; description: string | null; active: boolean };
// Intentionnellement sans champ credentials : les secrets ne sont jamais inclus dans un export.
export type ExportedEnvironnement = {
  ref: string;
  clientRef: string;
  solutionRef: string;
  classification: string;
  tenantName: string;
  active: boolean;
};

export type ExportPackage = {
  format: "identityhub-package";
  formatVersion: 1;
  exportedAt: string;
  authMethods: ExportedAuthMethod[];
  solutions: ExportedSolution[];
  clients: ExportedClient[];
  environments: ExportedEnvironnement[];
};

/** Procédure opératoire en Markdown, rattachée à une Solution. */
export type Procedure = {
  id: string;
  solutionId: string;
  solution?: { name: string } | null;
  name: string;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
};

/** Vocabulaire de tags réellement utilisé, avec son nombre d'occurrences. */
export type TagUsage = { tag: string; count: number };

export type ImportItemType =
  | "authMethod"
  | "solution"
  | "client"
  | "environment"
  | "apiCapability"
  | "apiRequest"
  | "apiSequence"
  | "dashboard"
  | "procedure"
  | "bulkScenario";

export type ImportPreviewItem = {
  type: ImportItemType;
  ref: string;
  name: string;
  status: "new" | "conflict";
  existingId?: string;
};

export type ImportDecision = "skip" | "overwrite" | "duplicate";
export type ImportDecisions = Record<string, ImportDecision>;

export type ImportApplyResult = { created: number; updated: number; skipped: number; duplicated: number };

export type FlowMatrix = {
  id: string;
  clientId: string;
  classification: string;
  createdAt: string;
  updatedAt: string;
  client?: Client;
  _count?: { zones: number; systems: number };
};

export type Zone = {
  id: string;
  matrixId: string;
  name: string;
  color: string;
  /** Zone contenante, ou `null` pour une zone de premier niveau. */
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type System = {
  id: string;
  matrixId: string;
  zoneId: string | null;
  zone?: Zone | null;
  name: string;
  description: string | null;
  ip: string | null;
  domain: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Connection = {
  id: string;
  sourceId: string;
  destinationId: string;
  source?: System;
  destination?: System;
  protocol: string;
  port: string;
  createdAt: string;
  updatedAt: string;
};

export type FlowMatrixImportResult = { zones: number; systems: number; connections: number };

/**
 * Modèle de matrice de flux — architecture type réapplicable.
 *
 * Miroir de `flowMatrixTemplate.schema.ts` côté serveur. Tout s'y désigne par NOM (le système
 * cite sa zone, la connexion ses extrémités) : un modèle ne contient aucun identifiant de
 * base, c'est ce qui lui permet de s'appliquer à n'importe quelle matrice et de voyager dans
 * un package d'export.
 */
/** `parent` désigne une autre zone du contenu PAR SON NOM (jamais un identifiant). */
export type TemplateZone = { name: string; color: string; parent: string | null };
export type TemplateSysteme = {
  name: string;
  description: string | null;
  ip: string | null;
  domain: string | null;
  /** Nom d'une zone du modèle, ou null hors zone. */
  zone: string | null;
};
export type TemplateConnexion = { source: string; destination: string; protocol: string; port: string };

export type TemplateContenu = {
  zones: TemplateZone[];
  systems: TemplateSysteme[];
  connections: TemplateConnexion[];
};

export type FlowMatrixTemplate = {
  id: string;
  name: string;
  description: string | null;
  content: TemplateContenu;
  counts: { zones: number; systems: number; connections: number };
  createdAt: string;
  updatedAt: string;
};

export const CONTENU_TEMPLATE_VIDE: TemplateContenu = { zones: [], systems: [], connections: [] };

// ---------------------------------------------------------------------------
// Catalogue d'appels API
// ---------------------------------------------------------------------------

/** Doit rester aligné sur API_METHODS côté serveur (apiCatalog.schema.ts). */
export const API_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"] as const;
export type ApiMethod = (typeof API_METHODS)[number];
export type CapabilityKind = "collection" | "item" | "scalar";
/** `multipart` : form-data à champs texte, édité en paires comme `form_urlencoded`. */
export type ApiBodyType = "none" | "json" | "form_urlencoded" | "multipart";
/** `file` : fichier fourni à l'exécution, valeur entière d'un champ de corps multipart. */
export type ApiParamType = "string" | "number" | "boolean" | "file" | "json";

/** Fichier transmis avec une exécution (base64), jamais stocké. */
export type FileInput = { name: string; type?: string; base64: string };

/** Valeur saisie pour un paramètre au moment d'exécuter. */
export type ParamInputValue = string | boolean | FileInput;

export type CapabilityContractField = {
  key: string;
  label?: string;
  type: "string" | "number" | "boolean" | "object" | "array";
  required: boolean;
};

export type CapabilityContract = { fields: CapabilityContractField[] };

/**
 * Requête OU séquence (avec sa solution) qui implémente une capability — pour l'échantillonnage.
 * `type` indique quoi envoyer à la détection (`requestId` vs `sequenceId`) ; une séquence n'a
 * pas de méthode HTTP unique.
 */
export type CapabilityImplementer = {
  id: string;
  name: string;
  type: "request" | "sequence";
  method: ApiMethod | null;
  solutionId: string;
  solutionName: string;
};

/** Un champ découvert par un échantillonnage : nom + type inféré, sans aucune valeur. */
export type DetectedField = {
  key: string;
  type: CapabilityContractField["type"];
  /** Présent dans tous les éléments échantillonnés — indice de champ obligatoire. */
  presentInAll: boolean;
};

export type FieldDetection = {
  fields: DetectedField[];
  sampledItems: number;
  rootPathUsed: string;
  shape: "array" | "object" | "none";
};

export type ApiCapability = {
  id: string;
  key: string;
  label: string;
  description: string | null;
  kind: CapabilityKind;
  contract: CapabilityContract;
  /** Renseigné par la liste : nombre de requêtes qui implémentent la capability. */
  requestCount?: number;
};

export type ApiRequestFolder = {
  id: string;
  solutionId: string;
  /** Dossier parent, `null` à la racine du catalogue de la Solution. */
  parentId: string | null;
  name: string;
  position: number;
};

export type ApiRequestHeader = { name: string; valueTemplate: string };
export type ApiRequestQueryParam = { key: string; valueTemplate: string };
export type ApiRequestParam = {
  key: string;
  label: string;
  type: ApiParamType;
  required: boolean;
  defaultValue?: string;
};

export type ApiPagination =
  | { mode: "none" }
  | {
      mode: "offset_limit";
      offsetParam: string;
      limitParam: string;
      pageSize: number;
      startOffset: number;
      /** Offset et limite en paramètres de requête (défaut) ou dans le corps JSON. */
      location?: "query" | "body";
    }
  | { mode: "next_link"; nextPath: string; nextParam?: string };

export type ApiExtraction = { rootPath: string; mapping: Record<string, string> };

export type ApiRequest = {
  id: string;
  solutionId: string;
  folderId: string | null;
  capabilityId: string | null;
  capability?: ApiCapability | null;
  name: string;
  description: string | null;
  /** Rang manuel dans son dossier (classement par glisser-déposer). */
  position: number;
  method: ApiMethod;
  pathTemplate: string;
  headers: ApiRequestHeader[];
  queryParams: ApiRequestQueryParam[];
  bodyType: ApiBodyType;
  bodyTemplate: string | null;
  params: ApiRequestParam[];
  pagination: ApiPagination;
  extraction: ApiExtraction;
  /** Tri-état : `null` = suivre la config globale des méthodes à confirmer. */
  requiresConfirmation: boolean | null;
  /** Statut HTTP attendu (optionnel) : si absent, tout 2xx vaut succès. */
  expectedStatus: number | null;
  createdAt: string;
  updatedAt: string;
};

/** Corps commun accepté par POST/PUT /requests (cf. apiCatalog.schema.ts côté serveur). */
export type ApiRequestPayload = {
  folderId?: string | null;
  capabilityId?: string | null;
  name: string;
  description?: string | null;
  method: ApiMethod;
  pathTemplate: string;
  headers: ApiRequestHeader[];
  queryParams: ApiRequestQueryParam[];
  bodyType: ApiBodyType;
  bodyTemplate?: string | null;
  params: ApiRequestParam[];
  pagination: ApiPagination;
  extraction: ApiExtraction;
  expectedStatus?: number | null;
};

/**
 * Définition exécutable envoyée à la volée au runner (mode brouillon).
 * Miroir du `requestDraft` accepté par POST /api-catalog/run (requestCoreShape
 * côté serveur) : ni `nom`, ni `description`, ni `folderId`, ni `solutionId`.
 */
export type ApiRequestDraft = {
  method: ApiMethod;
  pathTemplate: string;
  headers: ApiRequestHeader[];
  queryParams: ApiRequestQueryParam[];
  bodyType: ApiBodyType;
  bodyTemplate?: string | null;
  params: ApiRequestParam[];
  pagination: ApiPagination;
  extraction: ApiExtraction;
  requiresConfirmation?: boolean | null;
  expectedStatus?: number | null;
  capabilityId?: string | null;
};

// ---------------------------------------------------------------------------
// Séquences (chaînage / itération)
// ---------------------------------------------------------------------------

export type SequenceStepRole = "source" | "iterate";

/** Alimente un paramètre déclaré de la requête de l'étape depuis un chemin de la ligne courante. */
export type SequenceInputBinding = { param: string; fromPath: string };

/** Une étape référence une requête du catalogue ; l'étape itérée la rejoue par ligne. */
export type SequenceStep = {
  role: SequenceStepRole;
  requestId: string;
  inputBindings: SequenceInputBinding[];
};

export type ApiSequence = {
  id: string;
  solutionId: string;
  capabilityId: string | null;
  capability?: ApiCapability | null;
  name: string;
  description: string | null;
  /** Rang manuel dans la liste (classement par glisser-déposer). */
  position: number;
  steps: SequenceStep[];
  createdAt: string;
  updatedAt: string;
};

export type ApiSequencePayload = {
  name: string;
  description?: string | null;
  capabilityId?: string | null;
  steps: SequenceStep[];
};

// ---------------------------------------------------------------------------
// Dashboards
// ---------------------------------------------------------------------------

export const WIDGET_TYPES = ["stat", "gauge", "pie", "bar", "table"] as const;
export type WidgetType = (typeof WIDGET_TYPES)[number];

export type ValueMapping = {
  field: string;
  entries: { value: string; label: string; color?: string }[];
};

export type WidgetAggregation =
  | { mode: "count" }
  | { mode: "countBy"; field: string }
  | { mode: "sum"; field: string; groupBy?: string | null }
  | { mode: "ratio"; field: string; equals: string }
  | { mode: "raw"; fields: string[] };

/** Opérateurs de date — miroir de `server/src/lib/dateCriteria.ts`. `gt`/`lt` restent numériques. */
export const DATE_OPERATORS = ["date_before", "date_after", "date_on_or_before", "date_on_or_after", "date_on"] as const;
export type DateOperator = (typeof DATE_OPERATORS)[number];

/** Format de lecture des dates de la donnée (par critère) ; absent = `auto`. */
export const DATE_FORMATS = ["auto", "dmy", "mdy", "ymd", "unix_s", "unix_ms"] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

export function isDateOperator(operator: string): operator is DateOperator {
  return (DATE_OPERATORS as readonly string[]).includes(operator);
}

/** Opérateurs de critère d'un widget (filtrage des lignes avant agrégation). */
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
  ...DATE_OPERATORS,
] as const;
export type FilterOperator = (typeof FILTER_OPERATORS)[number];
/** `is_null`/`is_not_null` ignorent `value` ; `dateFormat` ne sert qu'aux opérateurs de date. */
export type FilterCondition = { field: string; operator: FilterOperator; value: string; dateFormat?: DateFormat };

/**
 * Marqueur de traversée de liste dans un chemin de champ : `conditions[].attribute`.
 * Miroir de `LIST_MARKER` côté serveur (lib/objectPath.ts).
 */
export const LIST_MARKER = "[]";

/** Quantificateurs d'un critère sur une liste — miroir de dashboard.schema.ts. */
export const LIST_QUANTIFIERS = ["any", "all", "none"] as const;
export type ListQuantifier = (typeof LIST_QUANTIFIERS)[number];

/**
 * Critère sur une liste d'objets : ses sous-critères s'évaluent sur le MÊME élément. `all`
 * exige au moins un élément ; un sous-champ `.` désigne l'élément lui-même.
 */
export type ListConditionGroup = {
  kind: "list";
  array: string;
  quantifier: ListQuantifier;
  match: "all" | "any";
  conditions: FilterCondition[];
};

export type FilterEntry = FilterCondition | ListConditionGroup;
export type WidgetFilter = { match: "all" | "any"; conditions: FilterEntry[] };

export function isListGroup(entry: FilterEntry): entry is ListConditionGroup {
  return "kind" in entry && entry.kind === "list";
}

export type Widget = {
  id: string;
  type: WidgetType;
  title: string;
  capabilityKey: string;
  aggregation: WidgetAggregation;
  filter?: WidgetFilter | null;
  valueMappings: ValueMapping[];
  /** Champ (parmi les correspondances) dont la couleur tinte les lignes de la modale de détail. */
  severityField?: string | null;
  /** Niveau de conformité déduit de la valeur du widget. `null` = widget non évalué. */
  compliance?: Compliance | null;
  layout: { w: number };
};

/**
 * Niveau de conformité — miroir de `dashboard.schema.ts` côté serveur.
 *
 * La DIRECTION est le cœur du modèle : un décompte de violations est conforme à 0 et
 * alarmant en montant, un taux de couverture est conforme à 100 et alarmant en descendant.
 * Deux bornes, donc trois bandes : conforme, attention, critique.
 */
export const COMPLIANCE_DIRECTIONS = ["lower_is_better", "higher_is_better"] as const;
export type ComplianceDirection = (typeof COMPLIANCE_DIRECTIONS)[number];

export type Compliance = { direction: ComplianceDirection; good: number; warning: number };

/** Types de widget évaluables : ceux qui exposent UNE valeur (ou un nombre de lignes). */
export const COMPLIANCE_ELIGIBLE_TYPES: readonly WidgetType[] = ["stat", "gauge", "table"];

/** Verdict calculé par le serveur et renvoyé avec le résultat du widget. */
export type ComplianceVerdict = {
  level: "good" | "warning" | "critical";
  /** Valeur réellement jugée : le pourcentage pour un ratio, le nombre de lignes pour un tableau. */
  value: number;
  unit: "count" | "percent";
};

export type Dashboard = {
  id: string;
  solutionId: string;
  name: string;
  description: string | null;
  /** Références ORDONNÉES vers des widgets de catalogue (voir DashboardWidget). */
  widgetIds: string[];
  /** Rang d'affichage (glisser-déposer) — pilote l'ordre de rendu en Supervision. */
  position: number;
  createdAt: string;
  updatedAt: string;
};

export type DashboardPayload = {
  name: string;
  description?: string | null;
  widgetIds: string[];
};

/** Widget de catalogue réutilisable : configuration d'affichage + métadonnées d'entité. */
export type DashboardWidget = Widget & { solutionId: string; position: number };

/** Corps accepté par POST/PUT /dashboard-widgets (config, sans id ni métadonnées serveur). */
export type DashboardWidgetPayload = Omit<Widget, "id">;

export type SeriesPoint = { key: string; label: string; value: number; color?: string };

/** Données déjà agrégées côté serveur : la réponse brute de l'API cible ne transite jamais. */
export type WidgetData =
  | { kind: "scalar"; value: number; total?: number; label?: string; color?: string }
  | { kind: "series"; points: SeriesPoint[] }
  | { kind: "rows"; columns: string[]; rows: Record<string, unknown>[] };

/** Détail ligne à ligne d'un widget (tous types) — donnée de la modale ouverte au clic sur une tuile. */
export type WidgetDetailData = {
  columns: string[];
  rows: Record<string, unknown>[];
  /** Même index que `rows` : couleur/libellé de statut de chaque ligne, si `severityField` est déclaré. */
  severities?: ({ label: string; color?: string } | null)[];
};

export type DashboardSource = {
  capabilityKey: string;
  covered: boolean;
  status?: string;
  itemCount?: number;
  itemErrors?: number;
  durationMs?: number;
  message?: I18nMessage;
};

export type DashboardWidgetResult = {
  id: string;
  title: string;
  type: WidgetType;
  capabilityKey: string;
  /** Largeur en colonnes (1-4) déclarée à la configuration. */
  width: number;
  covered: boolean;
  data?: WidgetData;
  detail?: WidgetDetailData;
  error?: I18nMessage;
  /** Verdict calculé par le serveur, absent si le widget n'est pas évalué. */
  compliance?: ComplianceVerdict;
};

export type DashboardRunResult = {
  dashboardId: string;
  name: string;
  sources: DashboardSource[];
  widgets: DashboardWidgetResult[];
};

/** Aperçu d'un seul widget de catalogue sur un environnement. */
export type WidgetRunResult = {
  sources: DashboardSource[];
  widget: DashboardWidgetResult | null;
};

/**
 * Supervision : tous les dashboards de la solution d'un environnement, exécutés d'un bloc.
 * `sources` est commun au lot — une capability partagée n'y figure qu'une fois, preuve que
 * l'appel n'a été fait qu'une fois pour l'ensemble.
 */
export type SupervisionResult = {
  sources: DashboardSource[];
  dashboards: { id: string; name: string; widgets: DashboardWidgetResult[] }[];
};

export type ApiExecutionStep = {
  label: I18nMessage;
  ok: boolean;
  method: string;
  url: string;
  httpStatus?: number;
  durationMs: number;
  detail?: I18nMessage;
};

export type ApiExecutionStatus = "ok" | "http_error" | "unreachable" | "error";

export type ApiExecutionResult = {
  status: ApiExecutionStatus;
  httpStatus?: number;
  durationMs: number;
  rawBody: unknown;
  extracted: unknown;
  itemCount?: number;
  /** Plafond de pagination atteint : la sortie est tronquée. */
  truncated: boolean;
  message: I18nMessage;
  steps: ApiExecutionStep[];
  method: string;
  url: string;
};

/**
 * Résultat d'exécution d'une séquence : même forme qu'une exécution de requête, plus le
 * nombre d'items en erreur. `extracted` est un tableau de lignes ; chaque ligne porte
 * `__status` ("ok"|"error") et, en erreur, `__error`.
 */
export type SequenceRunResult = Omit<ApiExecutionResult, "method" | "url"> & { itemErrors?: number };

/**
 * Charge d'une réponse 428 : c'est le serveur, et lui seul, qui décide qu'une
 * confirmation est nécessaire. Le frontend ne fait que l'afficher.
 */
export type RunConfirmation = {
  error: string;
  confirmationRequired: true;
  method: string;
  url: string;
  environment: { id: string; name: string; classification: string; tenant: string };
};

// ---------------------------------------------------------------------------
// Consommateurs de capabilities (Lot 5) — les features ne référencent qu'une
// clé de capability, jamais un id de requête.
// ---------------------------------------------------------------------------

/** Identité d'un environnement, partagée par les agrégats de capabilities. */
export type CapabilityEnvIdentity = {
  environmentId: string;
  clientId: string | null;
  clientName: string | null;
  solutionName: string | null;
  classification: string;
  tenantName: string;
};

/** Ligne « couverte » du widget Santé des sources : agrégat n sources / m en erreur. */
export type SourcesHealthEntry = CapabilityEnvIdentity & {
  requestName?: string;
  status: ApiExecutionStatus;
  total: number;
  errored: number;
  itemCount: number;
  truncated: boolean;
  durationMs: number;
  message: I18nMessage;
  steps: ApiExecutionStep[];
};

export type SourcesHealthResponse = {
  capabilityKey: string;
  covered: SourcesHealthEntry[];
  uncovered: CapabilityEnvIdentity[];
};

/** Résultat d'exécution sans le corps brut (les agrégats ne renvoient jamais le rawBody). */
export type LeanExecutionResult = Omit<ApiExecutionResult, "rawBody" | "method" | "url">;


// ---------------------------------------------------------------------------
// Opérations en masse — un SCÉNARIO est une chaîne d'appels rejouée pour chaque
// ligne d'un fichier. Miroir manuel de server/src/schemas/bulkScenario.schema.ts
// et de server/src/services/bulk/{plan,runner}.service.ts.
// ---------------------------------------------------------------------------

export const BULK_STEP_ERROR_POLICIES = ["stopRow", "continue"] as const;
export type BulkStepErrorPolicy = (typeof BULK_STEP_ERROR_POLICIES)[number];

/**
 * Cible d'une étape. Une requête ou une séquence désigne sa solution par elle-même ; une
 * capability est servie par la solution du lot qui l'implémente, `solutionId` permettant de
 * l'épingler quand plusieurs le pourraient.
 */
export type BulkStepTarget =
  | { kind: "request"; id: string }
  | { kind: "sequence"; id: string }
  | { kind: "capability"; key: string; solutionId?: string | null }
  /** Pause de la ligne avant l'étape suivante (1 à 300 s) : rien n'est appelé. */
  | { kind: "wait"; seconds: number }
  /** Une règle `left operator right` : la ligne suit `then` ou `else`, puis les branches se rejoignent. */
  | {
      kind: "condition";
      left: string;
      operator: BulkConditionOperator;
      right: string;
      then: BulkStep[];
      else: BulkStep[];
    }
  /** Rejoue `steps` pour chaque élément de `items` (gabarit découpé sur `separator`), exposé sous `as`. */
  | { kind: "forEach"; items: string; separator: string; as: string; steps: BulkStep[] }
  /** Calcule une valeur (gabarit) exposée sous l'alias `as`, sans appel. */
  | { kind: "set"; as: string; value: string }
  /** Termine la ligne : ignorée ou en échec. */
  | { kind: "stop"; outcome: "skipped" | "failed" };

export const BULK_CONDITION_OPERATORS = [
  "isEmpty",
  "isNotEmpty",
  "equals",
  "notEquals",
  "contains",
  "matches",
  "greaterThan",
  "lessThan",
] as const;
export type BulkConditionOperator = (typeof BULK_CONDITION_OPERATORS)[number];

/** Ce qui alimente un paramètre : une colonne du fichier, une sortie précédente, ou une constante. */
export type BulkStepSource =
  | { kind: "column"; name: string }
  | { kind: "output"; alias: string }
  | { kind: "constant"; value: string };

export type BulkStepMapping = { param: string; source: BulkStepSource };
export type BulkStepOutput = { as: string; fromPath: string };

export type BulkStep = {
  name?: string;
  target: BulkStepTarget;
  mappings: BulkStepMapping[];
  outputs: BulkStepOutput[];
  onError: BulkStepErrorPolicy;
};

/** Ce qui empêche un scénario de tourner chez un client donné (listing annoté par `clientId`). */
export type BulkAvailability = {
  runnable: boolean;
  missingSolutions: string[];
  missingCapabilities: string[];
};

export type BulkScenario = {
  id: string;
  name: string;
  description: string | null;
  steps: BulkStep[];
  position: number;
  createdAt: string;
  updatedAt: string;
  /** Présent seulement quand la liste est demandée pour un client. */
  availability?: BulkAvailability;
};

export type BulkScenarioPayload = {
  name: string;
  description?: string | null;
  steps: BulkStep[];
};

/** Un paramètre attendu par une étape, et ce qui l'alimente (`null` = rien). */
export type BulkParamNeed = {
  key: string;
  label: string;
  type: string;
  required: boolean;
  fedBy:
    | { kind: "column"; name: string }
    | { kind: "output"; alias: string }
    | { kind: "constant"; value?: string }
    | { kind: "default" }
    | null;
};

export type BulkStepPlan = {
  index: number;
  /** Chemin de l'étape dans l'arbre (`2`, `2.then.0`…). */
  path: string;
  depth: number;
  label: string;
  target: BulkStepTarget;
  resolved: boolean;
  /** Solution qui sert l'étape, et environnement du lot retenu pour elle. */
  solution?: { id: string; name: string };
  environmentId?: string;
  request?: { id: string; name: string };
  sequence?: { id: string; name: string };
  method?: string;
  requiresConfirmation: boolean;
  params: BulkParamNeed[];
  missing: { key: string; label: string }[];
  unknownColumns: string[];
  /** Solution exigée par la cible, mais dont aucun environnement n'est retenu. */
  missingSolution?: { id: string; name: string };
  /** Capability servie par plusieurs solutions du lot : à épingler dans le scénario. */
  ambiguousSolutions?: { id: string; name: string }[];
  outputs: BulkStepOutput[];
  onError: BulkStepErrorPolicy;
};

export type BulkPlan = {
  steps: BulkStepPlan[];
  runnable: boolean;
  requiredColumns: string[];
  methods: string[];
  confirmationRequired: boolean;
  solutions: { id: string; name: string }[];
};

export type BulkStepStats = { ok: number; failed: number; then?: number; else?: number };

export type BulkRunStatus = "running" | "done" | "cancelled";

export type BulkRowFailure = {
  /** Numéro de ligne du fichier tel que l'utilisateur le voit (1 = première ligne de données). */
  row: number;
  stepIndex: number;
  /** Chemin de l'étape qui a échoué : la situe sur le schéma du scénario. */
  path?: string;
  stepLabel: string;
  solutionName?: string;
  httpStatus?: number;
  /** Message à plat, tel qu'écrit dans le CSV téléchargé. */
  message: string;
  /** Même motif, traduisible : c'est celui qu'affiche l'écran. */
  i18n?: I18nMessage;
};

export type BulkRunProgress = {
  runId: string;
  status: BulkRunStatus;
  simulate: boolean;
  totalRows: number;
  processedRows: number;
  okRows: number;
  failedRows: number;
  /** Lignes terminées par une étape « arrêt » en mode ignoré. */
  skippedRows: number;
  /** Passages réussis / en échec par étape (clé : chemin), et branches prises par une condition. */
  stepStats: Record<string, BulkStepStats>;
  /** Appels réellement émis, et appels évités par la mémoïsation des recherches. */
  callsMade: number;
  callsSaved: number;
  throttled: number;
  startedAt: number;
  finishedAt?: number;
  failures: BulkRowFailure[];
  stoppedByCircuitBreaker: boolean;
};

/** Une ligne traitée, telle que l'écran la lit (le CSV téléchargé reste, lui, exhaustif). */
export type BulkRowResult = {
  row: number;
  source: Record<string, string>;
  outputs: Record<string, string>;
  ok: boolean;
  failure?: BulkRowFailure;
  /** Mode simulation : l'appel résolu, sans AUCUNE valeur d'en-tête (elles peuvent porter un secret). */
  simulated?: { step: string; method: string; url: string; headerNames: string[]; body?: string }[];
};

/** Pack du marché : un manifeste autour d'un package d'export (voir server/src/schemas/pack.schema.ts). */
export type PackManifest = {
  key: string;
  name: string;
  version: string;
  publisher: string;
  description: string;
  platform?: string;
  tags: string[];
};
export type Pack = { format: "identityhub-pack"; manifest: PackManifest; package: ExportPackage };
export type PackIndexEntry = PackManifest & {
  path: string;
  sha256: string;
  contents: { solutions: number; requests: number; dashboards: number; procedures: number; bulkScenarios: number };
};
export type PackRegistry = {
  url: string | null;
  packs: PackIndexEntry[];
  installed: { key: string; name: string; version: string; installedAt: string }[];
};
