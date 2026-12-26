import type { Specification, SpecificationContent, SpecificationDraft, SpecificationSummary, SpecLanguage, SpecPlatform, TenantFacts } from "./specifications/types";
import type { ApiRequestDefinitionDraft } from "./apiCatalog/postman";
import type {
  Pack,
  PackManifest,
  PackRegistry,
  FileInput,
  ApiCapability,
  ApiExecutionResult,
  ApiRequest,
  ApiRequestDraft,
  ApiRequestFolder,
  ApiRequestPayload,
  ApiSequence,
  ApiSequencePayload,
  SequenceRunResult,
  Dashboard,
  CapabilityImplementer,
  FieldDetection,
  Procedure,
  TagUsage,
  DashboardPayload,
  DashboardRunResult,
  DashboardWidget,
  DashboardWidgetPayload,
  WidgetRunResult,
  SupervisionResult,
  AppSettings,
  UiContrast,
  AuthDefinition,
  ApiMethod,
  AuthMethod,
  CapabilityContract,
  CapabilityKind,
  Client,
  Connection,
  DeleteDependents,
  RunConfirmation,
  Environment,
  I18nMessage,
  SourcesHealthResponse,
  ExportPackage,
  FlowMatrix,
  FlowMatrixImportResult,
  HealthReport,
  HealthResult,
  ImportApplyResult,
  ImportDecisions,
  ImportPreviewItem,
  Solution,
  System,
  Zone,
  FlowMatrixTemplate,
  TemplateContenu,
  BulkScenario,
  BulkScenarioPayload,
  BulkPlan,
  BulkRunProgress,
  BulkRowResult,
} from "./types";

export class ApiError extends Error {
  status: number;
  /** Renseigné sur un 409 de suppression : détail des objets qui bloquent (cf. DeleteDependents). */
  dependents?: DeleteDependents;
  /**
   * Renseigné sur un 428 du runner : la confirmation d'une requête mutante est
   * décidée par le serveur, jamais par le client. Cette charge sert uniquement à
   * afficher ce que l'utilisateur s'apprête à exécuter.
   */
  confirmation?: RunConfirmation;
  /** Clé i18n + paramètres, quand le serveur en fournit une (cf. lib/i18nMessage.ts côté serveur). */
  i18n?: I18nMessage;
  constructor(
    status: number,
    message: string,
    extra?: { dependents?: DeleteDependents; confirmation?: RunConfirmation; i18n?: I18nMessage }
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.dependents = extra?.dependents;
    this.confirmation = extra?.confirmation;
    this.i18n = extra?.i18n;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? "Erreur inattendue", {
      dependents: body.dependents,
      confirmation: body.confirmationRequired ? (body as RunConfirmation) : undefined,
      i18n: body.i18n,
    });
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

// Clients
export const listClients = () => request<Client[]>("/clients");
export const getClient = (id: string) => request<Client>(`/clients/${id}`);
export const createClient = (data: { name: string; description?: string; logo?: string }) =>
  request<Client>("/clients", { method: "POST", body: JSON.stringify(data) });
export const updateClient = (
  id: string,
  data: Partial<{ name: string; description: string | null; logo: string | null }>
) => request<Client>(`/clients/${id}`, { method: "PATCH", body: JSON.stringify(data) });
export const deleteClient = (id: string, cascade = false) =>
  request<void>(`/clients/${id}${cascade ? "?cascade=true" : ""}`, { method: "DELETE" });

// Solutions
export const listSolutions = () => request<Solution[]>("/solutions");
export const getSolution = (id: string) => request<Solution>(`/solutions/${id}`);
export const createSolution = (data: {
  name: string;
  logo?: string;
  formatUrlTenant: string;
  formatUrlApi: string;
  authMethodId: string;
  visualizer?: string | null;
}) => request<Solution>("/solutions", { method: "POST", body: JSON.stringify(data) });
export const updateSolution = (
  id: string,
  data: Partial<{
    name: string;
    logo: string | null;
    formatUrlTenant: string;
    formatUrlApi: string;
    authMethodId: string;
    visualizer: string | null;
  }>
) => request<Solution>(`/solutions/${id}`, { method: "PATCH", body: JSON.stringify(data) });
/**
 * Copie d'une Solution et de tout ce qui la décrit (catalogue, séquences, tableaux de bord,
 * widgets, procédures) — jamais ses environnements. `authMethod` : partager la méthode de
 * l'original (`reuse`) ou en emporter une copie (`duplicate`).
 */
export const duplicateSolution = (id: string, data: { suffix: string; authMethod: "reuse" | "duplicate" }) =>
  request<{
    solution: Solution;
    authMethodDuplicated: boolean;
    copied: { folders: number; requests: number; sequences: number; widgets: number; dashboards: number; procedures: number };
  }>(`/solutions/${id}/duplicate`, { method: "POST", body: JSON.stringify(data) });
export const deleteSolution = (id: string, cascade = false) =>
  request<void>(`/solutions/${id}${cascade ? "?cascade=true" : ""}`, { method: "DELETE" });

// Auth methods
export const listAuthMethods = () => request<AuthMethod[]>("/auth-methods");
export const getAuthMethod = (id: string) => request<AuthMethod>(`/auth-methods/${id}`);
export const createAuthMethod = (data: { name: string; definition: AuthDefinition }) =>
  request<AuthMethod>("/auth-methods", { method: "POST", body: JSON.stringify(data) });
export const updateAuthMethod = (id: string, data: Partial<{ name: string; definition: AuthDefinition }>) =>
  request<AuthMethod>(`/auth-methods/${id}`, { method: "PATCH", body: JSON.stringify(data) });
export const duplicateAuthMethod = (id: string, suffix: string) =>
  request<AuthMethod>(`/auth-methods/${id}/duplicate`, { method: "POST", body: JSON.stringify({ suffix }) });
export const deleteAuthMethod = (id: string, cascade = false) =>
  request<void>(`/auth-methods/${id}${cascade ? "?cascade=true" : ""}`, { method: "DELETE" });

// Environnements
export const listEnvironnements = (params?: { clientId?: string }) =>
  request<Environment[]>(`/environments${params?.clientId ? `?clientId=${params.clientId}` : ""}`);
export const getEnvironnement = (id: string) => request<Environment>(`/environments/${id}`);
export const createEnvironnement = (data: {
  clientId: string;
  solutionId: string;
  classification: string;
  tenantName: string;
  demoTenant?: boolean;
  credentials: Record<string, string>;
}) => request<Environment>("/environments", { method: "POST", body: JSON.stringify(data) });
export const updateEnvironnement = (
  id: string,
  data: Partial<{
    classification: string;
    tenantName: string;
    active: boolean;
    demoTenant: boolean;
    credentials: Record<string, string>;
  }>
) => request<Environment>(`/environments/${id}`, { method: "PATCH", body: JSON.stringify(data) });
export const deleteEnvironnement = (id: string) =>
  request<void>(`/environments/${id}`, { method: "DELETE" });

/**
 * Test d'authentification AVANT création. Rien n'est écrit côté serveur : un échec ne
 * laisse aucun environnement derrière lui, l'utilisateur revient corriger sa saisie.
 */
export const testEnvironnementConnection = (data: {
  solutionId: string;
  tenantName: string;
  demoTenant: boolean;
  credentials: Record<string, string>;
}) => request<HealthResult>("/environments/test-connection", { method: "POST", body: JSON.stringify(data) });

// Health check
export const runEnvHealthCheck = (id: string) =>
  request<HealthReport>(`/environments/${id}/healthcheck`, { method: "POST" });
export const runGlobalHealthCheck = (clientId?: string) =>
  request<HealthReport[]>(`/healthcheck${clientId ? `?clientId=${clientId}` : ""}`, { method: "POST" });

// App settings (branding)
export const getSettings = () => request<AppSettings>("/settings");
export const updateSettings = (
  data: Partial<{
    primaryColor: string;
    uiContrast: UiContrast;
    logo: string | null;
    confirmMethods: ApiMethod[];
    maxIterationItems: number;
    defaultPageSize: number;
    supervisionConcurrency: number;
    packRegistryUrl: string | null;
    bulkConcurrency: number;
  }>
) =>
  request<AppSettings>("/settings", { method: "PATCH", body: JSON.stringify(data) });
export const resetSettings = () => request<AppSettings>("/settings/reset", { method: "POST" });

// Export / Import
export const exportPackage = (selection: {
  authMethodIds: string[];
  solutionIds: string[];
  clientIds: string[];
  dashboardIds: string[];
  flowMatrixTemplateIds: string[];
  bulkScenarioIds: string[];
}) =>
  request<ExportPackage>("/export", { method: "POST", body: JSON.stringify(selection) });
export const previewImport = (pkg: ExportPackage) =>
  request<ImportPreviewItem[]>("/import/preview", { method: "POST", body: JSON.stringify({ package: pkg }) });
export const applyImport = (pkg: ExportPackage, decisions: ImportDecisions, pack?: Pick<PackManifest, "key" | "name" | "version">) =>
  request<ImportApplyResult>("/import/apply", { method: "POST", body: JSON.stringify({ package: pkg, decisions, pack }) });

// Registre de packs (marché) : lu et vérifié par le serveur.
export const getPackRegistry = () => request<PackRegistry>("/packs/registry");
export const getRegistryPack = (key: string) => request<Pack>(`/packs/registry/${encodeURIComponent(key)}`);

// Matrices de flux
export const listFlowMatrices = (clientId: string) => request<FlowMatrix[]>(`/flow-matrices?clientId=${clientId}`);
export const getFlowMatrix = (id: string) => request<FlowMatrix>(`/flow-matrices/${id}`);
export const createFlowMatrix = (data: { clientId: string; classification: string }) =>
  request<FlowMatrix>("/flow-matrices", { method: "POST", body: JSON.stringify(data) });
export const updateFlowMatrix = (id: string, data: Partial<{ classification: string }>) =>
  request<FlowMatrix>(`/flow-matrices/${id}`, { method: "PATCH", body: JSON.stringify(data) });
export const deleteFlowMatrix = (id: string) => request<void>(`/flow-matrices/${id}`, { method: "DELETE" });

// Spécifications
export const listSpecifications = () => request<SpecificationSummary[]>("/specifications");
export const getSpecification = (id: string) => request<Specification>(`/specifications/${id}`);
export const readSpecificationTenant = (environmentId: string) =>
  request<TenantFacts>("/specifications/read-tenant", { method: "POST", body: JSON.stringify({ environmentId }) });
export const createSpecification = (data: SpecificationDraft & { clientId: string; platform: SpecPlatform; language: SpecLanguage; classification: string }) =>
  request<Specification & { matrixKept: boolean }>("/specifications", { method: "POST", body: JSON.stringify(data) });
export const updateSpecification = (id: string, data: { content?: SpecificationContent; matrixId?: string | null }) =>
  request<Specification>(`/specifications/${id}`, { method: "PATCH", body: JSON.stringify(data) });
export const addSpecificationAppliances = (id: string, clusterId: string, appliances: { name: string; ip: string }[]) =>
  request<Specification>(`/specifications/${id}/clusters/${clusterId}/appliances`, { method: "POST", body: JSON.stringify({ appliances }) });
export const deleteSpecification = (id: string) => request<void>(`/specifications/${id}`, { method: "DELETE" });

// Modèles de matrice de flux
export const listFlowMatrixTemplates = () => request<FlowMatrixTemplate[]>("/flow-matrix-templates");
export const getFlowMatrixTemplate = (id: string) => request<FlowMatrixTemplate>(`/flow-matrix-templates/${id}`);
export const createFlowMatrixTemplate = (data: {
  name: string;
  description?: string | null;
  content?: TemplateContenu;
  /** Capture le contenu d'une matrice existante (« Définir comme modèle »). */
  fromMatrixId?: string;
}) => request<FlowMatrixTemplate>("/flow-matrix-templates", { method: "POST", body: JSON.stringify(data) });
export const updateFlowMatrixTemplate = (
  id: string,
  data: Partial<{ name: string; description: string | null; content: TemplateContenu }>
) => request<FlowMatrixTemplate>(`/flow-matrix-templates/${id}`, { method: "PATCH", body: JSON.stringify(data) });
export const deleteFlowMatrixTemplate = (id: string) =>
  request<void>(`/flow-matrix-templates/${id}`, { method: "DELETE" });
/**
 * Duplications : la copie est faite côté serveur, à partir de la version ENREGISTRÉE.
 * `suffixe` est le libellé « copie » dans la langue de l'écran ; le serveur le rend unique.
 */
export const duplicateFlowMatrixTemplate = (id: string, suffix: string) =>
  request<FlowMatrixTemplate>(`/flow-matrix-templates/${id}/duplicate`, {
    method: "POST",
    body: JSON.stringify({ suffix }),
  });
/** Remplace INTÉGRALEMENT le contenu d'une matrice par celui d'un modèle. */
export const applyFlowMatrixTemplate = (matrixId: string, templateId: string) =>
  request<FlowMatrixImportResult>(`/flow-matrices/${matrixId}/apply-template`, {
    method: "POST",
    body: JSON.stringify({ templateId }),
  });

// Matrice de flux : Zones
export const listZones = (matrixId: string) => request<Zone[]>(`/zones?matrixId=${matrixId}`);
export const createZone = (data: { matrixId: string; name: string; color?: string; parentId?: string | null }) =>
  request<Zone>("/zones", { method: "POST", body: JSON.stringify(data) });
export const updateZone = (id: string, data: Partial<{ name: string; color: string; parentId: string | null }>) =>
  request<Zone>(`/zones/${id}`, { method: "PATCH", body: JSON.stringify(data) });
export const deleteZone = (id: string) => request<void>(`/zones/${id}`, { method: "DELETE" });

// Matrice de flux : Systèmes
export const listSystemes = (matrixId: string) => request<System[]>(`/systems?matrixId=${matrixId}`);
export const createSysteme = (data: {
  matrixId: string;
  zoneId?: string | null;
  name: string;
  description?: string;
  ip?: string;
  domain?: string;
}) => request<System>("/systems", { method: "POST", body: JSON.stringify(data) });
export const updateSysteme = (
  id: string,
  data: Partial<{
    zoneId: string | null;
    name: string;
    description: string | null;
    ip: string | null;
    domain: string | null;
  }>
) => request<System>(`/systems/${id}`, { method: "PATCH", body: JSON.stringify(data) });
export const deleteSysteme = (id: string) => request<void>(`/systems/${id}`, { method: "DELETE" });

// Matrice de flux : Connexions
export const listConnexions = (matrixId: string) => request<Connection[]>(`/connections?matrixId=${matrixId}`);
export const createConnexion = (data: { sourceId: string; destinationId: string; protocol: string; port: string }) =>
  request<Connection>("/connections", { method: "POST", body: JSON.stringify(data) });
export const updateConnexion = (
  id: string,
  data: Partial<{ sourceId: string; destinationId: string; protocol: string; port: string }>
) => request<Connection>(`/connections/${id}`, { method: "PATCH", body: JSON.stringify(data) });
export const deleteConnexion = (id: string) => request<void>(`/connections/${id}`, { method: "DELETE" });

// Matrice de flux : import / export Excel
export async function exportFlowMatrix(matrixId: string): Promise<Blob> {
  const res = await fetch(`/api/flow-matrices/${matrixId}/export`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? "Échec de l'export");
  }
  return res.blob();
}

export async function importFlowMatrix(matrixId: string, file: File): Promise<FlowMatrixImportResult> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await fetch(`/api/flow-matrices/${matrixId}/import`, { method: "POST", body: formData });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? "Échec de l'import");
  }
  return res.json();
}

// Modèles de matrice : MÊME classeur, même format. Un modèle est un contenu de matrice, il n'y
// avait pas de raison que l'aller-retour Excel ne serve que du côté client.
export async function exportFlowMatrixTemplate(templateId: string): Promise<Blob> {
  const res = await fetch(`/api/flow-matrix-templates/${templateId}/export`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? "Échec de l'export");
  }
  return res.blob();
}

export async function importFlowMatrixTemplate(templateId: string, file: File): Promise<FlowMatrixTemplate> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await fetch(`/api/flow-matrix-templates/${templateId}/import`, { method: "POST", body: formData });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? "Échec de l'import");
  }
  return res.json();
}

// Uploads
export async function uploadLogo(file: File): Promise<{ path: string }> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await fetch("/api/uploads/logo", { method: "POST", body: formData });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? "Échec de l'upload", { i18n: body.i18n });
  }
  return res.json();
}

// Catalogue d'appels API — Capabilities
export const listCapabilities = () => request<ApiCapability[]>("/api-catalog/capabilities");
export const createCapability = (data: {
  key: string;
  label: string;
  description?: string;
  kind: CapabilityKind;
  contract: CapabilityContract;
}) => request<ApiCapability>("/api-catalog/capabilities", { method: "POST", body: JSON.stringify(data) });
export const updateCapability = (
  id: string,
  data: Partial<{
    key: string;
    label: string;
    description: string | null;
    kind: CapabilityKind;
    contract: CapabilityContract;
  }>
) => request<ApiCapability>(`/api-catalog/capabilities/${id}`, { method: "PUT", body: JSON.stringify(data) });
export const deleteCapability = (id: string) =>
  request<void>(`/api-catalog/capabilities/${id}`, { method: "DELETE" });
/** Copie du contrat sous une nouvelle clé — sans ses implémentations. */
export const duplicateCapability = (id: string, suffix: string) =>
  request<ApiCapability>(`/api-catalog/capabilities/${id}/duplicate`, { method: "POST", body: JSON.stringify({ suffix }) });

// Catalogue d'appels API — Dossiers
export const listApiFolders = (solutionId: string) =>
  request<ApiRequestFolder[]>(`/api-catalog/folders?solutionId=${solutionId}`);
export const createApiFolder = (data: { solutionId: string; name: string; parentId?: string | null; position?: number }) =>
  request<ApiRequestFolder>("/api-catalog/folders", { method: "POST", body: JSON.stringify(data) });
export const updateApiFolder = (id: string, data: Partial<{ name: string; parentId: string | null; position: number }>) =>
  request<ApiRequestFolder>(`/api-catalog/folders/${id}`, { method: "PUT", body: JSON.stringify(data) });
export const deleteApiFolder = (id: string) => request<void>(`/api-catalog/folders/${id}`, { method: "DELETE" });
/**
 * Réordonne les dossiers : l'ordre du tableau `items` devient le rang persisté, et chaque item
 * porte son parent cible (`null` = racine) — un dépôt déplace et réordonne dans le même geste.
 */
export const reorderApiFolders = (items: { id: string; parentId: string | null }[]) =>
  request<void>("/api-catalog/folders/reorder", { method: "PUT", body: JSON.stringify({ items }) });

/**
 * Import d'une collection Postman : définitions DÉJÀ converties dans le navigateur (le fichier
 * n'est jamais téléversé), revalidées intégralement par le serveur, créées en tout ou rien.
 */
export const importPostmanCollection = (data: {
  solutionId: string;
  destinationFolderId: string | null;
  folders: { tempId: string; parentTempId: string | null; name: string }[];
  requests: { folderTempId: string | null; definition: ApiRequestDefinitionDraft }[];
}) =>
  request<{
    foldersCreated: number;
    foldersReused: number;
    requestsCreated: number;
    renamed: { from: string; to: string }[];
    requests: { id: string; name: string }[];
    arrivalFolderId: string | null;
  }>("/api-catalog/import/postman", { method: "POST", body: JSON.stringify(data) });

/**
 * Rattachement en lot de requêtes à des capabilities, existantes ou créées dans le même geste
 * (étape qui suit un import Postman). Tout ou rien côté serveur.
 */
export const attachCapabilities = (data: {
  solutionId: string;
  items: {
    requestId: string;
    capabilityId?: string;
    create?: { key: string; label: string; kind: CapabilityKind; contract: CapabilityContract };
    extraction: { rootPath: string; mapping: Record<string, string> };
  }[];
}) =>
  request<{ created: number; attached: number }>("/api-catalog/capabilities/attach", { method: "POST", body: JSON.stringify(data) });

// Catalogue d'appels API — Requêtes
/** Sans `solutionId`, renvoie le catalogue de TOUTES les solutions (choix d'une cible de scénario). */
export const listApiRequests = (solutionId?: string) =>
  request<ApiRequest[]>(`/api-catalog/requests${solutionId ? `?solutionId=${solutionId}` : ""}`);
export const getApiRequest = (id: string) => request<ApiRequest>(`/api-catalog/requests/${id}`);
export const createApiRequest = (data: ApiRequestPayload & { solutionId: string }) =>
  request<ApiRequest>("/api-catalog/requests", { method: "POST", body: JSON.stringify(data) });
export const updateApiRequest = (id: string, data: Partial<ApiRequestPayload>) =>
  request<ApiRequest>(`/api-catalog/requests/${id}`, { method: "PUT", body: JSON.stringify(data) });
export const deleteApiRequest = (id: string) => request<void>(`/api-catalog/requests/${id}`, { method: "DELETE" });
/** Copie de la requête enregistrée — sans capability liée (cf. route serveur). */
export const duplicateApiRequest = (id: string, suffix: string) =>
  request<ApiRequest>(`/api-catalog/requests/${id}/duplicate`, { method: "POST", body: JSON.stringify({ suffix }) });
/**
 * Réordonne les requêtes (glisser-déposer) : l'ordre du tableau devient le rang persisté et
 * `folderId` transporte un éventuel changement de dossier, enregistré dans le même appel.
 */
export const reorderApiRequests = (items: { id: string; folderId: string | null }[]) =>
  request<void>("/api-catalog/requests/reorder", { method: "PUT", body: JSON.stringify({ items }) });

/**
 * Exécution. On fournit EXACTEMENT l'un de `requestId` (requête enregistrée) ou
 * `requestDraft` (définition en cours d'édition, exécutée sans persistance) — le
 * XOR est imposé côté serveur. Le garde-fou anti-credential et la résolution de la
 * confirmation s'appliquent au brouillon comme à une requête enregistrée.
 *
 * Un 428 remonte sous forme d'ApiError porteuse de `confirmation` : c'est le
 * serveur qui exige la confirmation, le client ne la présume jamais.
 */
export type RunApiRequestInput = ({ requestId: string } | { requestDraft: ApiRequestDraft }) & {
  environmentId: string;
  inputs: Record<string, unknown>;
  confirmed?: boolean;
};

export const runApiRequest = (data: RunApiRequestInput) =>
  request<ApiExecutionResult>("/api-catalog/run", { method: "POST", body: JSON.stringify(data) });

// Détection des champs d'une capability : liste les requêtes qui l'implémentent, puis
// échantillonne l'une d'elles sur un environnement pour découvrir les colonnes renvoyées.
// Un 428 remonte en ApiError.confirmation (même garde-fou que le runner).
export const listCapabilityImplementers = (capabilityId: string) =>
  request<CapabilityImplementer[]>(`/api-catalog/capabilities/${capabilityId}/implementers`);
export const detectCapabilityFields = (
  data: { environmentId: string; inputs?: Record<string, unknown>; confirmed?: boolean } & (
    | { requestId: string }
    | { sequenceId: string }
  )
) => request<FieldDetection>("/api-catalog/detect-fields", { method: "POST", body: JSON.stringify(data) });

// Catalogue d'appels API — Séquences (chaînage / itération)
export const listApiSequences = (solutionId?: string) =>
  request<ApiSequence[]>(`/api-catalog/sequences${solutionId ? `?solutionId=${solutionId}` : ""}`);
export const getApiSequence = (id: string) => request<ApiSequence>(`/api-catalog/sequences/${id}`);
export const createApiSequence = (data: ApiSequencePayload & { solutionId: string }) =>
  request<ApiSequence>("/api-catalog/sequences", { method: "POST", body: JSON.stringify(data) });
export const updateApiSequence = (id: string, data: Partial<ApiSequencePayload>) =>
  request<ApiSequence>(`/api-catalog/sequences/${id}`, { method: "PUT", body: JSON.stringify(data) });
export const deleteApiSequence = (id: string) =>
  request<void>(`/api-catalog/sequences/${id}`, { method: "DELETE" });
/** Copie de la séquence enregistrée — mêmes étapes, sans capability liée. */
export const duplicateApiSequence = (id: string, suffix: string) =>
  request<ApiSequence>(`/api-catalog/sequences/${id}/duplicate`, { method: "POST", body: JSON.stringify({ suffix }) });
/** Réordonne les séquences : l'ordre du tableau `items` devient le rang persisté. */
export const reorderApiSequences = (items: { id: string }[]) =>
  request<void>("/api-catalog/sequences/reorder", { method: "PUT", body: JSON.stringify({ items }) });

export type RunSequenceInput = { sequenceId: string } & {
  environmentId: string;
  inputs: Record<string, unknown>;
  confirmed?: boolean;
};

export const runSequence = (data: RunSequenceInput) =>
  request<SequenceRunResult>("/api-catalog/sequences/run", { method: "POST", body: JSON.stringify(data) });

// Dashboards — la configuration est rattachée à une Solution ; l'exécution cible un
// Environnement et n'appelle chaque capability qu'une fois (déduplication côté serveur).
/** Sans `solutionId`, renvoie les tableaux de bord de toutes les solutions (sélection à l'export). */
export const listDashboards = (solutionId?: string) =>
  request<Dashboard[]>(solutionId ? `/dashboards?solutionId=${solutionId}` : "/dashboards");
export const createDashboard = (data: DashboardPayload & { solutionId: string }) =>
  request<Dashboard>("/dashboards", { method: "POST", body: JSON.stringify(data) });
export const updateDashboard = (id: string, data: Partial<DashboardPayload>) =>
  request<Dashboard>(`/dashboards/${id}`, { method: "PUT", body: JSON.stringify(data) });
export const deleteDashboard = (id: string) => request<void>(`/dashboards/${id}`, { method: "DELETE" });
/** Copie du tableau de bord — mêmes widgets (références partagées, pas de copie des widgets). */
export const duplicateDashboard = (id: string, suffix: string) =>
  request<Dashboard>(`/dashboards/${id}/duplicate`, { method: "POST", body: JSON.stringify({ suffix }) });
export const reorderDashboards = (items: { id: string }[]) =>
  request<void>("/dashboards/reorder", { method: "PUT", body: JSON.stringify({ items }) });

// Widgets de catalogue — objets réutilisables attachés aux dashboards par référence.
export const listDashboardWidgets = (solutionId: string) =>
  request<DashboardWidget[]>(`/dashboard-widgets?solutionId=${solutionId}`);
export const createDashboardWidget = (data: DashboardWidgetPayload & { solutionId: string }) =>
  request<DashboardWidget>("/dashboard-widgets", { method: "POST", body: JSON.stringify(data) });
export const updateDashboardWidget = (id: string, data: DashboardWidgetPayload) =>
  request<DashboardWidget>(`/dashboard-widgets/${id}`, { method: "PUT", body: JSON.stringify(data) });
export const deleteDashboardWidget = (id: string) =>
  request<void>(`/dashboard-widgets/${id}`, { method: "DELETE" });
/** Copie du widget enregistré — rattachée à aucun tableau de bord. */
export const duplicateDashboardWidget = (id: string, suffix: string) =>
  request<DashboardWidget>(`/dashboard-widgets/${id}/duplicate`, { method: "POST", body: JSON.stringify({ suffix }) });
/** Réordonne les widgets de catalogue : l'ordre du tableau devient le rang persisté. */
export const reorderDashboardWidgets = (items: { id: string }[]) =>
  request<void>("/dashboard-widgets/reorder", { method: "PUT", body: JSON.stringify({ items }) });
/** Aperçu d'un seul widget sur un environnement (un 428 remonte en ApiError.confirmation). */
export const runDashboardWidget = (id: string, data: { environmentId: string; confirmed?: boolean }) =>
  request<WidgetRunResult>(`/dashboard-widgets/${id}/run`, { method: "POST", body: JSON.stringify(data) });

// Procédures — documentation opératoire en Markdown, rattachée à une Solution.
export const listProcedures = (filtres?: { solutionId?: string; tag?: string }) => {
  const params = new URLSearchParams();
  if (filtres?.solutionId) params.set("solutionId", filtres.solutionId);
  if (filtres?.tag) params.set("tag", filtres.tag);
  const qs = params.toString();
  return request<Procedure[]>(`/procedures${qs ? `?${qs}` : ""}`);
};
export const listProcedureTags = () => request<TagUsage[]>("/procedures/tags");
export const createProcedure = (data: { solutionId: string; name: string; content: string; tags: string[] }) =>
  request<Procedure>("/procedures", { method: "POST", body: JSON.stringify(data) });
export const updateProcedure = (
  id: string,
  data: Partial<{ solutionId: string; name: string; content: string; tags: string[] }>
) => request<Procedure>(`/procedures/${id}`, { method: "PUT", body: JSON.stringify(data) });
export const deleteProcedure = (id: string) => request<void>(`/procedures/${id}`, { method: "DELETE" });
export const duplicateProcedure = (id: string, suffix: string) =>
  request<Procedure>(`/procedures/${id}/duplicate`, { method: "POST", body: JSON.stringify({ suffix }) });

/** Décomptes de la page d'accueil — un seul appel, cf. `server/src/routes/home.route.ts`. */
export type HomeSummary = {
  clients: number;
  environments: number;
  activeEnvironments: number;
  solutions: number;
  authMethods: number;
  apiRequests: number;
  apiSequences: number;
  capabilities: number;
  dashboards: number;
  widgets: number;
  procedures: number;
  flowMatrices: number;
  flowMatrixTemplates: number;
  bulkScenarios: number;
};
export const getHomeSummary = () => request<HomeSummary>("/home/summary");

export const runDashboard = (id: string, data: { environmentId: string; confirmed?: boolean }) =>
  request<DashboardRunResult>(`/dashboards/${id}/run`, { method: "POST", body: JSON.stringify(data) });

/**
 * Supervision : exécute TOUS les dashboards de la solution de l'environnement ciblé, en
 * mutualisant les appels à travers les dashboards (une capability partagée = un seul appel).
 */
export const runSupervision = (data: { environmentId: string; confirmed?: boolean; capabilityKey?: string }) =>
  request<SupervisionResult>("/dashboards/run", { method: "POST", body: JSON.stringify(data) });

// Catalogue d'appels API — Consommateurs de capabilities (Lot 5)
// Ces appels ciblent une CLÉ de capability, jamais un id de requête : le serveur résout
// l'implémentation de chaque Solution.

/** Widget « Santé des sources » : exécute `sources.list` sur les environnements actifs. */
export const runCapabilityAll = (capabilityKey: string, clientId?: string) =>
  request<SourcesHealthResponse>(
    `/api-catalog/capabilities/${encodeURIComponent(capabilityKey)}/run-all${clientId ? `?clientId=${clientId}` : ""}`,
    { method: "POST" }
  );


// ---------------------------------------------------------------------------
// Opérations en masse — scénarios (ce qui se conçoit) et runs (ce qui s'exécute).
//
// Le FICHIER ne monte jamais au serveur : il est lu dans le navigateur, et seules
// les lignes (déjà découpées) partent au lancement.
// ---------------------------------------------------------------------------

/**
 * Avec `clientId`, chaque scénario est annoté de ce qui l'empêche de tourner chez ce client :
 * l'écran d'exécution ne propose alors que ce qui est réellement exécutable.
 */
export const listBulkScenarios = (clientId?: string) =>
  request<BulkScenario[]>(`/bulk-operations/scenarios${clientId ? `?clientId=${clientId}` : ""}`);
export const createBulkScenario = (data: BulkScenarioPayload) =>
  request<BulkScenario>("/bulk-operations/scenarios", { method: "POST", body: JSON.stringify(data) });
export const updateBulkScenario = (id: string, data: Partial<BulkScenarioPayload>) =>
  request<BulkScenario>(`/bulk-operations/scenarios/${id}`, { method: "PATCH", body: JSON.stringify(data) });
export const deleteBulkScenario = (id: string) =>
  request<void>(`/bulk-operations/scenarios/${id}`, { method: "DELETE" });
export const duplicateBulkScenario = (id: string, suffix: string) =>
  request<BulkScenario>(`/bulk-operations/scenarios/${id}/duplicate`, {
    method: "POST",
    body: JSON.stringify({ suffix }),
  });
export const reorderBulkScenarios = (items: { id: string }[]) =>
  request<void>("/bulk-operations/scenarios/reorder", { method: "POST", body: JSON.stringify({ items }) });

/**
 * Plan du lot : sert l'aperçu des étapes (environnements choisis, pas encore de fichier) PUIS
 * la validation des en-têtes (fichier déposé) — la même réponse, enrichie.
 */
export const planBulkRun = (data: { scenarioId: string; environmentIds: string[]; columns?: string[] }) =>
  request<BulkPlan>("/bulk-operations/plan", { method: "POST", body: JSON.stringify(data) });

export type RunBulkInput = {
  scenarioId: string;
  environmentIds: string[];
  rows: Record<string, string>[];
  /** Fichiers joints, désignés par leur nom depuis une colonne ou une valeur fixe. */
  files?: FileInput[];
  simulate?: boolean;
  confirmed?: boolean;
  pilotRows?: number | null;
  stopAfterConsecutiveErrors?: number | null;
};

/** Environnement visé, tel que la confirmation l'annonce. */
export type BulkConfirmEnvironnement = {
  id: string;
  solutionName: string;
  classification: string;
  tenantName: string;
};

/**
 * Lancement. Les deux portillons du serveur — lot non lançable (400) et confirmation d'une
 * opération de masse (428) — sont des RÉPONSES ATTENDUES, pas des erreurs : elles remontent en
 * résultat typé, car l'écran doit afficher ce qui manque ou la demande de confirmation.
 */
export type BulkRunOutcome =
  | { kind: "started"; runId: string }
  | { kind: "blocked"; plan: BulkPlan }
  | { kind: "confirm"; methods: string[]; rows: number; environments: BulkConfirmEnvironnement[] };

export async function runBulkScenario(data: RunBulkInput): Promise<BulkRunOutcome> {
  const res = await fetch("/api/bulk-operations/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const body = await res.json().catch(() => ({}));

  if (res.status === 400 && body.plan) return { kind: "blocked", plan: body.plan as BulkPlan };
  if (res.status === 428 && body.confirmationRequired) {
    return {
      kind: "confirm",
      methods: body.methods ?? [],
      rows: body.rows ?? 0,
      environments: body.environments ?? [],
    };
  }
  if (!res.ok) throw new ApiError(res.status, body.error ?? "Échec du lancement", { i18n: body.i18n });
  return { kind: "started", runId: body.runId as string };
}

export const getBulkRunProgress = (runId: string) =>
  request<BulkRunProgress>(`/bulk-operations/runs/${runId}`);
export const cancelBulkRun = (runId: string) =>
  request<void>(`/bulk-operations/runs/${runId}/cancel`, { method: "POST" });
/** Lignes d'un run (plafonnées côté serveur) : aperçu de la simulation, détail des échecs. */
export const getBulkRunRows = (runId: string, failuresOnly = false) =>
  request<{ total: number; rows: BulkRowResult[] }>(
    `/bulk-operations/runs/${runId}/rows${failuresOnly ? "?failuresOnly=true" : ""}`
  );
/** Flux d'événements de progression (SSE) : le lot peut durer des minutes. */
export const bulkRunEventsUrl = (runId: string) => `/api/bulk-operations/runs/${runId}/events`;
/** Téléchargement du résultat complet, ou des seules lignes en échec (fichier de reprise). */
export const bulkRunFileUrl = (runId: string, fichier: "results" | "failures") =>
  `/api/bulk-operations/runs/${runId}/${fichier}.csv`;

// Kits de plateforme : Solution prête à l'emploi (authentification, appels, packs) en une action.
export type KitKey = "isc" | "saviynt";
export type KitSolutionStatus = { id: string; name: string; missingCalls: number; totalCalls: number; missingTypes: number; duplicates: number; legacyPackCalls: number; legacyOwnCalls: number };
export type PlatformKit = {
  key: KitKey;
  label: string;
  solutionName: string;
  authMethodName: string;
  authFields: string[];
  urlApi: string;
  features: { key: "visualizer" | "comparator"; folder: string; calls: number }[];
  sharedCalls: number;
  totalCalls: number;
  comparatorTypes: number;
  solutions: KitSolutionStatus[];
};
export type KitInstallResult = {
  kit: KitKey;
  solution: { id: string; name: string; created: boolean };
  authMethod: { id: string; name: string; created: boolean } | null;
  shared: { key: string; outcome: string; message?: string }[];
  features: { key: "visualizer" | "comparator"; created: number; already: number; updated: number; errors: string[]; types?: { created: number; updated: number } }[];
  refreshed: number;
  merged: { removed: string[]; moved: string[]; kept: string[] };
};
export const listPlatformKits = () => request<PlatformKit[]>("/kits");
export const installPlatformKit = (key: KitKey, body: { solutionId?: string; refresh?: boolean } = {}) =>
  request<KitInstallResult>(`/kits/${key}/install`, { method: "POST", body: JSON.stringify(body) });
