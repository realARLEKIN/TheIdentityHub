import type { ApiRequestDefinition, CapabilityContract } from "../../schemas/apiCatalog.schema";
import { ISC_STARTER_PACK } from "../visualizers/isc/starterPack";

/**
 * Starter packs du comparateur : les appels du catalogue (lecture et, quand l'API le permet,
 * écriture) et les types d'objets qui s'en servent.
 *
 * Statut d'écriture, d'après la documentation des éditeurs au moment de l'écrire :
 *   - `supported` : l'API le documente (ISC sources, transforms) ;
 *   - `toVerify`  : à confirmer sur votre version avant d'activer l'alignement ;
 *   - `unsupported` : pas d'API d'écriture connue (connexions Saviynt : le secret est exigé).
 * À l'installation, l'alignement est PRÉSÉLECTIONNÉ pour les types qui ont un appel de mise à jour
 * (hors `unsupported`) ; l'administrateur peut le couper type par type. Une mise à jour du pack
 * garde le choix fait sur chaque type.
 */

export type CatalogEntry = {
  capability: { cle: string; label: string; description: string; kind: "collection" | "item" | "scalar"; contract: CapabilityContract };
  request: Omit<ApiRequestDefinition, "requiresConfirmation"> & { nom: string; description: string; requiresConfirmation: boolean | null };
};

export type TypeSeed = {
  cle: string;
  label: string;
  listCapability: string;
  detailCapability?: string;
  matchPath: string;
  idPath: string;
  listKey?: string;
  ignore: string[];
  resolve?: { id: string; name: string }[];
  secrets?: string[];
  protectedPaths?: string[];
  updateCapability?: string;
  updateMode: "jsonPatch" | "fullObject" | "changedFields";
  writableFields?: string[];
  createCapability?: string;
  /** Suppression sur la cible d'un objet absent de la source (paramètres `id`, `name`). */
  deleteCapability?: string;
  writeExtras?: Record<string, unknown>;
  alwaysInclude?: string[];
  writeStatus: "supported" | "toVerify" | "unsupported";
  note: string;
};

export type ComparatorPack = { key: "isc" | "saviynt"; label: string; folder: string; catalog: CatalogEntry[]; types: TypeSeed[] };

const f = (cle: string, type: CapabilityContract["fields"][number]["type"] = "string", required = false) => ({ cle, label: cle, type, required });
const json = [{ nom: "Accept", valueTemplate: "application/json" }];
const none = { mode: "none" as const };
const paged = { mode: "offset_limit" as const, offsetParam: "offset", limitParam: "limit", pageSize: 250, startOffset: 0 };
const idParam = { cle: "id", label: "Object id", type: "string" as const, required: true };
const nameParam = { cle: "name", label: "Object name", type: "string" as const, required: true };
const bodyParam = { cle: "body", label: "Request body (JSON)", type: "json" as const, required: true };
/** Contrat minimal d'une écriture : l'objet renvoyé. */
const writeContract: CapabilityContract = { fields: [f("raw", "object")] };

function req(
  nom: string,
  description: string,
  method: ApiRequestDefinition["method"],
  pathTemplate: string,
  o: Partial<CatalogEntry["request"]> & { mapping: Record<string, string>; rootPath?: string }
): CatalogEntry["request"] {
  const { mapping, rootPath = "", ...rest } = o;
  return {
    nom,
    description,
    method,
    pathTemplate,
    headers: json,
    queryParams: [],
    bodyType: "none",
    bodyTemplate: null,
    params: [],
    pagination: none,
    extraction: { rootPath, mapping },
    expectedStatus: null,
    requiresConfirmation: null,
    ...rest,
  };
}
const write = (cle: string, label: string, r: CatalogEntry["request"]): CatalogEntry => ({
  capability: { cle, label, description: r.description, kind: "item", contract: writeContract },
  request: r,
});
const fromVisualizer = (cle: string): CatalogEntry => {
  const e = ISC_STARTER_PACK.find((x) => x.capability.cle === cle)!;
  return { capability: e.capability, request: e.request };
};

/* ─── SailPoint ISC ─── */

export const ISC_COMPARATOR_PACK: ComparatorPack = {
  key: "isc",
  label: "SailPoint ISC",
  folder: "Environment comparator",
  catalog: [
    fromVisualizer("isc.sources.list"),
    fromVisualizer("isc.transforms.list"),
    {
      capability: {
        cle: "isc.workflows.list",
        label: "ISC — Workflows",
        description: "Workflows of the tenant, with their full definition.",
        kind: "collection",
        contract: { fields: [f("id", "string", true), f("name", "string", true), f("raw", "object")] },
      },
      request: req("ISC - List workflows", "All workflows (beta API; switch to a dated version if your tenant prefers).", "GET", "/beta/workflows", {
        mapping: { id: "id", name: "name", raw: "." },
      }),
    },
    write(
      "isc.sources.patch",
      "ISC — Patch a source",
      req("ISC - Patch source", "JSON Patch on a source (comparator align). Protected fields (type, connector, authoritative…) are refused by ISC.", "PATCH", "/v3/sources/{id}", {
        headers: [...json, { nom: "Content-Type", valueTemplate: "application/json-patch+json" }],
        params: [idParam, bodyParam],
        bodyType: "json",
        bodyTemplate: "{body}",
        mapping: { raw: "." },
      })
    ),
    write(
      "isc.sources.create",
      "ISC — Create a source",
      req("ISC - Create source", "Creates a source (comparator align). Secrets must be set afterwards on the target.", "POST", "/v3/sources", {
        params: [bodyParam],
        bodyType: "json",
        bodyTemplate: "{body}",
        mapping: { raw: "." },
      })
    ),
    write(
      "isc.transforms.update",
      "ISC — Update a transform",
      req("ISC - Update transform", "Replaces a transform; only its attributes can change (name and type are fixed).", "PUT", "/v3/transforms/{id}", {
        params: [idParam, bodyParam],
        bodyType: "json",
        bodyTemplate: "{body}",
        mapping: { raw: "." },
      })
    ),
    write(
      "isc.transforms.create",
      "ISC — Create a transform",
      req("ISC - Create transform", "Creates a transform (comparator align).", "POST", "/v3/transforms", {
        params: [bodyParam],
        bodyType: "json",
        bodyTemplate: "{body}",
        mapping: { raw: "." },
      })
    ),
    write(
      "isc.sources.delete",
      "ISC — Delete a source",
      req("ISC - Delete source", "Deletes a source and everything attached to it (accounts, entitlements). Asynchronous: ISC answers 202 with a task.", "DELETE", "/v3/sources/{id}", {
        params: [idParam],
        requiresConfirmation: true,
        mapping: { raw: "." },
      })
    ),
    write(
      "isc.transforms.delete",
      "ISC — Delete a transform",
      req("ISC - Delete transform", "Deletes a transform; ISC refuses while an identity profile or another transform still uses it.", "DELETE", "/v3/transforms/{id}", {
        params: [idParam],
        requiresConfirmation: true,
        mapping: { raw: "." },
      })
    ),
    write(
      "isc.workflows.delete",
      "ISC — Delete a workflow",
      req("ISC - Delete workflow", "Deletes a workflow (beta API); ISC refuses an enabled workflow: disable it first.", "DELETE", "/beta/workflows/{id}", {
        params: [idParam],
        requiresConfirmation: true,
        mapping: { raw: "." },
      })
    ),
    write(
      "isc.workflows.update",
      "ISC — Update a workflow",
      req("ISC - Update workflow", "Replaces a workflow definition — to verify against the current SailPoint documentation.", "PUT", "/beta/workflows/{id}", {
        params: [idParam, bodyParam],
        bodyType: "json",
        bodyTemplate: "{body}",
        mapping: { raw: "." },
      })
    ),
    write(
      "isc.workflows.create",
      "ISC — Create a workflow",
      req("ISC - Create workflow", "Creates a workflow — to verify against the current SailPoint documentation.", "POST", "/beta/workflows", {
        params: [bodyParam],
        bodyType: "json",
        bodyTemplate: "{body}",
        mapping: { raw: "." },
      })
    ),
  ],
  types: [
    {
      cle: "sources",
      label: "Sources",
      listCapability: "isc.sources.list",
      matchPath: "name",
      idPath: "id",
      ignore: ["created", "modified", "healthy", "status", "since", "connectorId", "cloudExternalId", "**.lastUpdated"],
      resolve: [
        { id: "owner.id", name: "owner.name" },
        { id: "cluster.id", name: "cluster.name" },
        { id: "accountCorrelationConfig.id", name: "accountCorrelationConfig.name" },
        { id: "accountCorrelationRule.id", name: "accountCorrelationRule.name" },
        { id: "managerCorrelationRule.id", name: "managerCorrelationRule.name" },
        { id: "beforeProvisioningRule.id", name: "beforeProvisioningRule.name" },
        { id: "passwordPolicies.id", name: "passwordPolicies.name" },
      ],
      protectedPaths: ["type", "connector", "connectorClass", "authoritative", "connectionType"],
      updateCapability: "isc.sources.patch",
      updateMode: "jsonPatch",
      createCapability: "isc.sources.create",
      deleteCapability: "isc.sources.delete",
      writeStatus: "supported",
      note: "PATCH /v3/sources/{id} with JSON Patch. Protected fields (type, connector, authoritative) stay compare-only. Secrets are never read nor copied. DELETE /v3/sources/{id} removes the source with its accounts and entitlements (asynchronous).",
    },
    {
      cle: "transforms",
      label: "Transforms",
      listCapability: "isc.transforms.list",
      matchPath: "name",
      idPath: "id",
      ignore: ["internal"],
      resolve: [{ id: "**.sourceId", name: "**.sourceName" }],
      updateCapability: "isc.transforms.update",
      updateMode: "fullObject",
      writableFields: ["name", "type", "attributes"],
      protectedPaths: ["name", "type"],
      createCapability: "isc.transforms.create",
      deleteCapability: "isc.transforms.delete",
      writeStatus: "supported",
      note: "PUT /v3/transforms/{id}: only the attributes can change; name and type are fixed. DELETE /v3/transforms/{id} is refused while an identity profile or another transform uses it.",
    },
    {
      cle: "workflows",
      label: "Workflows",
      listCapability: "isc.workflows.list",
      matchPath: "name",
      idPath: "id",
      ignore: ["created", "modified", "executionCount", "failureCount", "creator"],
      resolve: [{ id: "owner.id", name: "owner.name" }],
      updateCapability: "isc.workflows.update",
      updateMode: "fullObject",
      writableFields: ["name", "description", "definition", "enabled", "trigger", "owner"],
      createCapability: "isc.workflows.create",
      deleteCapability: "isc.workflows.delete",
      writeStatus: "toVerify",
      note: "Write calls to confirm against the SailPoint documentation (align is preselected: turn it off here if in doubt). Enabled / disabled state is compared like any field. A workflow must be disabled before ISC deletes it.",
    },
  ],
};

/* ─── Saviynt EIC ───
 * Vérifié contre la spécification OpenAPI officielle publiée par Saviynt avec son client Go
 * (github.com/saviynt/saviynt-api-go-client, v0.9.83 : connections, securitysystems, endpoints).
 * Points qui comptent :
 * - getSecuritySystems est un GET (paramètres de requête), les deux autres listes des POST (corps) ;
 * - getConnections renvoie `ConnectionList` (C majuscule) et des champs en MAJUSCULES
 *   (CONNECTIONNAME…) ; le détail (getConnectionDetails) les renvoie en minuscules ;
 * - aucune liste ne porte de clé technique, sauf `id` côté endpoints : les écritures désignent
 *   l'objet par son NOM (systemname, endpointname) ;
 * - pagination portée par le corps (max/offset) que le moteur ne déroule pas : on demande 1000
 *   éléments, et le comparateur signale un `totalCount` supérieur à ce qui a été lu ;
 * - une erreur métier peut revenir en HTTP 200 avec `errorCode` ≠ "0" : le comparateur la traite
 *   comme un échec, avec le `msg` de Saviynt.
 */
const SAV_MAX = "1000";

const savList = (
  cle: string,
  label: string,
  nom: string,
  method: "GET" | "POST",
  path: string,
  root: string,
  nameField: string,
  sourceField: string,
  description: string
): CatalogEntry => ({
  capability: { cle, label, description, kind: "collection", contract: { fields: [f(nameField, "string", true), f("raw", "object")] } },
  request: req(nom, description, method, path, {
    ...(method === "GET"
      ? { queryParams: [{ cle: "max", valueTemplate: SAV_MAX }] }
      : { bodyType: "json" as const, bodyTemplate: `{ "max": "${SAV_MAX}" }` }),
    requiresConfirmation: false,
    rootPath: root,
    mapping: { [nameField]: sourceField, raw: "." },
  }),
});

/** Champs acceptés par createSecuritySystem / updateSecuritySystem (spécification officielle). */
const SAV_SECURITY_SYSTEM_WRITABLE = ["accessAddWorkflow", "accessRemoveWorkflow", "addServiceAccountWorkflow", "automatedProvisioning", "connectionname", "connectionparameters", "defaultSystem", "displayName", "externalRiskConnectionJson", "firefighteridRequestAccessWorkflow", "firefighteridWorkflow", "hostname", "inherentSODReportFields", "instantprovision", "policyRule", "policyRuleServiceAccount", "port", "proposedAccountOwnersworkflow", "provisioningConnection", "provisioningTries", "provisioningcomments", "reconApplication", "removeServiceAccountWorkflow", "serviceDeskConnection", "systemname", "useopenconnector"];
/** Champs acceptés par createEndpoint / updateEndpoint (spécification officielle). */
const SAV_ENDPOINT_WRITABLE = ["accessquery", "accountNameRule", "accountNameValidatorRegex", "accountTypeNoPasswordChange", "allowChangePassword_sqlquery", "allowRemoveAllRoleOnRequest", "blockInflightRequest", "changePasswordAccessQuery", "connectionconfig", "createEntTaskforRemoveAcc", "createEntTaskforRemoveAccEnd", "customproperty1", "customproperty10", "customproperty10Label", "customproperty11", "customproperty11Label", "customproperty12", "customproperty12Label", "customproperty13", "customproperty13Label", "customproperty14", "customproperty14Label", "customproperty15", "customproperty15Label", "customproperty16", "customproperty16Label", "customproperty17", "customproperty17Label", "customproperty18", "customproperty18Label", "customproperty19", "customproperty19Label", "customproperty1Label", "customproperty2", "customproperty20", "customproperty20Label", "customproperty21", "customproperty21Label", "customproperty22", "customproperty22Label", "customproperty23", "customproperty23Label", "customproperty24", "customproperty24Label", "customproperty25", "customproperty25Label", "customproperty26", "customproperty26Label", "customproperty27", "customproperty27Label", "customproperty28", "customproperty28Label", "customproperty29", "customproperty29Label", "customproperty2Label", "customproperty3", "customproperty30", "customproperty30Label", "customproperty31", "customproperty31Label", "customproperty32", "customproperty32Label", "customproperty33", "customproperty33Label", "customproperty34", "customproperty34Label", "customproperty35", "customproperty35Label", "customproperty36", "customproperty36Label", "customproperty37", "customproperty37Label", "customproperty38", "customproperty38Label", "customproperty39", "customproperty39Label", "customproperty3Label", "customproperty4", "customproperty40", "customproperty40Label", "customproperty41", "customproperty41Label", "customproperty42", "customproperty42Label", "customproperty43", "customproperty43Label", "customproperty44", "customproperty44Label", "customproperty45", "customproperty45Label", "customproperty46Label", "customproperty47Label", "customproperty48Label", "customproperty49Label", "customproperty4Label", "customproperty5", "customproperty50Label", "customproperty51Label", "customproperty52Label", "customproperty53Label", "customproperty54Label", "customproperty55Label", "customproperty56Label", "customproperty57Label", "customproperty58Label", "customproperty59Label", "customproperty5Label", "customproperty6", "customproperty60Label", "customproperty6Label", "customproperty7", "customproperty7Label", "customproperty8", "customproperty8Label", "customproperty9", "customproperty9Label", "description", "disableModifyAccount", "disableNewAccountRequestIfAccountExists", "disableRemoveAccount", "displayName", "enableCopyAccess", "endpointConfig", "endpointname", "mappedEndpoints", "outofbandaction", "owner", "ownerType", "parentAccountPattern", "pluginConfigs", "primaryAccountType", "requestable", "requestableRoleType", "resourceOwner", "resourceOwnerType", "securitysystem", "serviceAccountAccessQuery", "serviceAccountNameRule", "statusConfig", "taskemailtemplates", "userAccountCorrelationRule"];

/* Règles (dossier « Policies » de la référence Postman de Saviynt, v23.11+ pour les règles
 * techniques, v24.5+ pour les règles de mise à jour d'utilisateur) :
 * - GET    /rules/{technical|userUpdate}         → { data: [...], page: { limit, offset, count, total } }
 * - POST   même chemin, corps = la règle          → { msg: "Rule Inserted Successfully" }
 * - PUT    même chemin, corps = la règle complète → { msg: "Rule Updated Successfully" }
 * - DELETE même chemin ?id={ruleId}               → seule une règle INACTIVE se supprime (ROLE_ADMIN).
 * La liste est appelée SANS paramètre de pagination : un `limit=1000` est refusé par Saviynt
 * (HTTP 400). Saviynt renvoie alors sa page par défaut, et le comparateur signale un `page.total`
 * supérieur à ce qui a été lu (lecture partielle). */
const savRules = (kind: "technical" | "userUpdate", key: string, label: string): CatalogEntry[] => {
  const path = `/ECM/api/v5/rules/${kind}`;
  const what = kind === "technical" ? "technical rule" : "user update rule";
  return [
    {
      capability: { cle: `sav.${key}.list`, label: `Saviynt — ${label}`, description: `All ${what}s, with conditions, actions and owners.`, kind: "collection", contract: { fields: [f("ruleName", "string", true), f("raw", "object")] } },
      request: req(`Saviynt - List ${what}s`, `All ${what}s (GET ${path}, no paging parameter: Saviynt returns its default page; a list longer than that page is flagged as a partial read).`, "GET", path, {
        requiresConfirmation: false,
        rootPath: "data",
        mapping: { ruleName: "ruleName", raw: "." },
      }),
    },
    write(`sav.${key}.create`, `Saviynt — Create a ${what}`, req(`Saviynt - Create ${what}`, `Creates a ${what} (ruleName, conditions and actions required).`, "POST", path, { params: [bodyParam], bodyType: "json", bodyTemplate: "{body}", mapping: { raw: "." } })),
    write(`sav.${key}.update`, `Saviynt — Update a ${what}`, req(`Saviynt - Update ${what}`, `Replaces a ${what}: the whole rule is sent, designated by ruleId and ruleName.`, "PUT", path, { params: [bodyParam], bodyType: "json", bodyTemplate: "{body}", mapping: { raw: "." } })),
    write(
      `sav.${key}.delete`,
      `Saviynt — Delete a ${what}`,
      // Exemple de la documentation pour les règles de mise à jour : `/rules/userupdate?id=` (minuscules).
      req(`Saviynt - Delete ${what}`, `Deletes an INACTIVE ${what}, by ruleId (ROLE_ADMIN required).`, "DELETE", kind === "technical" ? path : "/ECM/api/v5/rules/userupdate", {
        params: [idParam],
        queryParams: [{ cle: "id", valueTemplate: "{id}" }],
        requiresConfirmation: true,
        mapping: { raw: "." },
      })
    ),
  ];
};
const SAV_TECHNICAL_RULE_WRITABLE = ["ruleId", "ruleName", "ruleType", "ruleDescription", "detective", "birthright", "removeBirthrightAccess", "status", "conditions", "actions", "owners"];
const SAV_USER_UPDATE_RULE_WRITABLE = ["ruleId", "ruleName", "ruleType", "ruleDescription", "invokeByDetective", "triggerEvent", "status", "conditions", "actions", "owners"];

export const SAVIYNT_COMPARATOR_PACK: ComparatorPack = {
  key: "saviynt",
  label: "Saviynt EIC",
  folder: "Environment comparator",
  catalog: [
    savList("sav.connections.list", "Saviynt — Connections", "Saviynt - List connections", "POST", "/ECM/api/v5/getConnections", "ConnectionList", "connectionname", "CONNECTIONNAME", "All connections (name, type). The list returns upper-case fields; details come from getConnectionDetails."),
    {
      capability: {
        cle: "sav.connections.get",
        label: "Saviynt — Connection details",
        description: "Attributes of one connection. Parameter: name.",
        kind: "item",
        contract: { fields: [f("connectionname"), f("raw", "object")] },
      },
      request: req("Saviynt - Connection details", "Details of a connection; secrets come back masked.", "POST", "/ECM/api/v5/getConnectionDetails", {
        params: [nameParam],
        bodyType: "json",
        bodyTemplate: '{ "connectionname": "{name}" }',
        requiresConfirmation: false,
        mapping: { connectionname: "connectionname", raw: "." },
      }),
    },
    savList("sav.securitySystems.list", "Saviynt — Security systems", "Saviynt - List security systems", "GET", "/ECM/api/v5/getSecuritySystems", "securitySystemDetails", "systemname", "systemname", "All security systems."),
    write(
      "sav.securitySystems.update",
      "Saviynt — Update a security system",
      req("Saviynt - Update security system", "Updates a security system, designated by systemname (displayName is required too).", "PUT", "/ECM/api/v5/updateSecuritySystem", { params: [bodyParam], bodyType: "json", bodyTemplate: "{body}", mapping: { raw: "." } })
    ),
    write(
      "sav.securitySystems.create",
      "Saviynt — Create a security system",
      req("Saviynt - Create security system", "Creates a security system (systemname and displayName required); its connection must exist first.", "POST", "/ECM/api/v5/createSecuritySystem", { params: [bodyParam], bodyType: "json", bodyTemplate: "{body}", mapping: { raw: "." } })
    ),
    savList("sav.endpoints.list", "Saviynt — Endpoints", "Saviynt - List endpoints", "POST", "/ECM/api/v5/getEndpoints", "endpoints", "endpointname", "endpointname", "All endpoints with their account and entitlement settings."),
    write(
      "sav.endpoints.update",
      "Saviynt — Update an endpoint",
      req("Saviynt - Update endpoint", "Updates an endpoint, designated by endpointname.", "PUT", "/ECM/api/v5/updateEndpoint", { params: [bodyParam], bodyType: "json", bodyTemplate: "{body}", mapping: { raw: "." } })
    ),
    write(
      "sav.endpoints.create",
      "Saviynt — Create an endpoint",
      req("Saviynt - Create endpoint", "Creates an endpoint (endpointname, displayName and securitysystem required); its security system must exist first.", "POST", "/ECM/api/v5/createEndpoint", { params: [bodyParam], bodyType: "json", bodyTemplate: "{body}", mapping: { raw: "." } })
    ),
    ...savRules("technical", "rules.technical", "Technical rules"),
    ...savRules("userUpdate", "rules.userUpdate", "User update rules"),
  ],
  types: [
    {
      cle: "connections",
      label: "Connections",
      listCapability: "sav.connections.list",
      detailCapability: "sav.connections.get",
      matchPath: "connectionname",
      idPath: "connectionkey",
      // Champs en majuscules de la liste (le détail les redonne en minuscules) et champs de service de la réponse.
      ignore: ["CONNECTIONNAME", "CONNECTIONTYPE", "CONNECTIONDESCRIPTION", "CREATEDBY", "CREATEDON", "UPDATEDBY", "UPDATEDON", "STATUS", "createdon", "createdby", "updatedby", "updatedon", "errorcode", "errorCode", "msg", "status"],
      secrets: ["connectionattributes.PASSWORD", "connectionattributes.CLIENT_SECRET", "connectionattributes.ACCESS_TOKEN"],
      updateMode: "changedFields",
      writeStatus: "unsupported",
      note: "Compare only. Saviynt saves a connection through testConnection, which requires the PASSWORD (and connector secrets) in every call; the comparator never reads nor copies secrets, so connections are aligned by hand in Saviynt.",
    },
    {
      cle: "securitysystems",
      label: "Security systems",
      listCapability: "sav.securitySystems.list",
      // Aucune clé technique dans la liste : le nom désigne l'objet, y compris pour les écritures.
      matchPath: "systemname",
      idPath: "systemname",
      ignore: ["createDate", "createdBy", "createdFrom", "updateDate", "updatedBy", "endpoints"],
      updateCapability: "sav.securitySystems.update",
      updateMode: "changedFields",
      writableFields: SAV_SECURITY_SYSTEM_WRITABLE,
      alwaysInclude: ["displayName"],
      createCapability: "sav.securitySystems.create",
      writeStatus: "toVerify",
      note: "updateSecuritySystem (PUT) and createSecuritySystem (POST), designated by systemname; displayName is always sent because Saviynt requires it. A security system refers to its connection by name: create the connection first. The endpoints list is ignored here (compared under Endpoints).",
    },
    {
      cle: "endpoints",
      label: "Endpoints",
      listCapability: "sav.endpoints.list",
      matchPath: "endpointname",
      idPath: "id",
      ignore: ["createDate", "createdBy", "createdFrom", "updateDate", "updatedBy", "connectionconfig_as_json"],
      updateCapability: "sav.endpoints.update",
      updateMode: "changedFields",
      writableFields: SAV_ENDPOINT_WRITABLE,
      alwaysInclude: [],
      createCapability: "sav.endpoints.create",
      writeStatus: "toVerify",
      note: "updateEndpoint (PUT) and createEndpoint (POST), designated by endpointname. The list labels custom properties \"Custom Property 1\"… while writes expect customproperty1…: those fields are compared but not copied.",
    },
    {
      cle: "technicalrules",
      label: "Technical rules",
      listCapability: "sav.rules.technical.list",
      matchPath: "ruleName",
      idPath: "ruleId",
      ignore: [],
      updateCapability: "sav.rules.technical.update",
      updateMode: "fullObject",
      writableFields: SAV_TECHNICAL_RULE_WRITABLE,
      protectedPaths: ["ruleName"],
      createCapability: "sav.rules.technical.create",
      deleteCapability: "sav.rules.technical.delete",
      writeStatus: "toVerify",
      note: "GET / POST / PUT / DELETE /rules/technical (Saviynt v23.11+). An update sends the whole rule with the target's ruleId. Conditions and actions name endpoints and entitlements: they must exist on the target. Saviynt only deletes an INACTIVE rule: set its status to INACTIVE first.",
    },
    {
      cle: "userupdaterules",
      label: "User update rules",
      listCapability: "sav.rules.userUpdate.list",
      matchPath: "ruleName",
      idPath: "ruleId",
      ignore: [],
      updateCapability: "sav.rules.userUpdate.update",
      updateMode: "fullObject",
      writableFields: SAV_USER_UPDATE_RULE_WRITABLE,
      protectedPaths: ["ruleName"],
      createCapability: "sav.rules.userUpdate.create",
      deleteCapability: "sav.rules.userUpdate.delete",
      writeStatus: "toVerify",
      note: "GET / POST / PUT / DELETE /rules/userUpdate (Saviynt v24.5+). An update sends the whole rule with the target's ruleId. Actions name roles and endpoints: they must exist on the target. Saviynt only deletes an INACTIVE rule: set its status to INACTIVE first.",
    },
  ],
};

/**
 * Clés d'appels et de types que d'anciennes versions du pack installaient, sans API officielle derrière.
 * Les règles (technicalrules, userupdaterules) y figuraient avant que la référence Postman de Saviynt
 * ne les documente : les types reviennent sous les mêmes clés (réécrits à la mise à jour du pack),
 * leurs appels sous de nouvelles clés (`sav.rules.*`), le contrat des anciennes étant différent.
 */
export const RETIRED_PACK_ITEMS: Record<string, { types: string[]; calls: string[] }> = {
  saviynt: { types: [], calls: ["sav.userUpdateRules.list", "sav.technicalRules.list", "sav.connections.save"] },
};

export const COMPARATOR_PACKS = { isc: ISC_COMPARATOR_PACK, saviynt: SAVIYNT_COMPARATOR_PACK } as const;
