import type { ApiRequestDefinition, CapabilityContract } from "../../schemas/apiCatalog.schema";
import { ISC_STARTER_PACK } from "../visualizers/isc/starterPack";

/**
 * Starter packs du comparateur : les appels du catalogue (lecture et, quand l'API le permet,
 * écriture) et les types d'objets qui s'en servent.
 *
 * Statut d'écriture, d'après la documentation des éditeurs au moment de l'écrire :
 *   - `supported` : l'API le documente (ISC sources, transforms) ;
 *   - `toVerify`  : à confirmer sur votre version avant d'activer l'alignement ;
 *   - `unsupported` : pas d'API d'écriture connue (Saviynt, règles de mise à jour d'utilisateur).
 * L'alignement est toujours DÉSACTIVÉ à l'installation : l'administrateur l'active type par type.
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
      "isc.workflows.update",
      "ISC — Update a workflow",
      req("ISC - Update workflow", "Replaces a workflow definition — to verify against the current SailPoint documentation before enabling align.", "PUT", "/beta/workflows/{id}", {
        params: [idParam, bodyParam],
        bodyType: "json",
        bodyTemplate: "{body}",
        mapping: { raw: "." },
      })
    ),
    write(
      "isc.workflows.create",
      "ISC — Create a workflow",
      req("ISC - Create workflow", "Creates a workflow — to verify before enabling align.", "POST", "/beta/workflows", {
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
      writeStatus: "supported",
      note: "PATCH /v3/sources/{id} with JSON Patch. Protected fields (type, connector, authoritative) stay compare-only. Secrets are never read nor copied.",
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
      writeStatus: "supported",
      note: "PUT /v3/transforms/{id}: only the attributes can change; name and type are fixed.",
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
      writeStatus: "toVerify",
      note: "Write calls to confirm in the SailPoint documentation before enabling align. Enabled / disabled state is compared like any field.",
    },
  ],
};

/* ─── Saviynt EIC ─── */

const savList = (cle: string, label: string, nom: string, path: string, root: string, nameField: string, description: string): CatalogEntry => ({
  capability: { cle, label, description, kind: "collection", contract: { fields: [f(nameField, "string", true), f("raw", "object")] } },
  request: req(nom, description, "POST", path, {
    bodyType: "json",
    bodyTemplate: "{}",
    requiresConfirmation: false,
    rootPath: root,
    mapping: { [nameField]: nameField, raw: "." },
  }),
});

export const SAVIYNT_COMPARATOR_PACK: ComparatorPack = {
  key: "saviynt",
  label: "Saviynt EIC",
  folder: "Environment comparator",
  catalog: [
    savList("sav.connections.list", "Saviynt — Connections", "Saviynt - List connections", "/ECM/api/v5/getConnections", "connectionList", "connectionname", "All connections (name, type)."),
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
    write(
      "sav.connections.save",
      "Saviynt — Save a connection",
      req("Saviynt - Save connection", "Creates or updates a connection through testConnection with saveconnection=Y. Fields depend on the connection type.", "POST", "/ECM/api/v5/testConnection", {
        params: [bodyParam],
        bodyType: "json",
        bodyTemplate: "{body}",
        mapping: { raw: "." },
      })
    ),
    savList("sav.securitySystems.list", "Saviynt — Security systems", "Saviynt - List security systems", "/ECM/api/v5/getSecuritySystems", "securitySystemDetails", "systemname", "All security systems."),
    write(
      "sav.securitySystems.update",
      "Saviynt — Update a security system",
      req("Saviynt - Update security system", "Updates a security system (by name).", "PUT", "/ECM/api/v5/updateSecuritySystem", { params: [bodyParam], bodyType: "json", bodyTemplate: "{body}", mapping: { raw: "." } })
    ),
    write(
      "sav.securitySystems.create",
      "Saviynt — Create a security system",
      req("Saviynt - Create security system", "Creates a security system; its connection must exist first.", "POST", "/ECM/api/v5/createSecuritySystem", { params: [bodyParam], bodyType: "json", bodyTemplate: "{body}", mapping: { raw: "." } })
    ),
    savList("sav.endpoints.list", "Saviynt — Endpoints", "Saviynt - List endpoints", "/ECM/api/v5/getEndpoints", "endpoints", "endpointname", "All endpoints with their account and entitlement settings."),
    write(
      "sav.endpoints.update",
      "Saviynt — Update an endpoint",
      req("Saviynt - Update endpoint", "Updates an endpoint (by name).", "PUT", "/ECM/api/v5/updateEndpoint", { params: [bodyParam], bodyType: "json", bodyTemplate: "{body}", mapping: { raw: "." } })
    ),
    write(
      "sav.endpoints.create",
      "Saviynt — Create an endpoint",
      req("Saviynt - Create endpoint", "Creates an endpoint; its security system must exist first.", "POST", "/ECM/api/v5/createEndpoint", { params: [bodyParam], bodyType: "json", bodyTemplate: "{body}", mapping: { raw: "." } })
    ),
    savList("sav.technicalRules.list", "Saviynt — Technical rules", "Saviynt - List technical rules", "/ECM/api/v5/getTechnicalRules", "rules", "rulename", "Technical rules — check the path against your Saviynt API reference."),
    {
      capability: {
        cle: "sav.userUpdateRules.list",
        label: "Saviynt — User update rules",
        description: "User update rules — no officially supported REST API; check the path on your version.",
        kind: "collection",
        contract: { fields: [f("name", "string", true), f("raw", "object")] },
      },
      request: req("Saviynt - List user update rules", "Unverified path (/ECM/api/v5/rules/userUpdate); Saviynt staff stated in 2024 that this API is not supported.", "GET", "/ECM/api/v5/rules/userUpdate", {
        requiresConfirmation: false,
        mapping: { name: "name", raw: "." },
      }),
    },
  ],
  types: [
    {
      cle: "connections",
      label: "Connections",
      listCapability: "sav.connections.list",
      detailCapability: "sav.connections.get",
      matchPath: "connectionname",
      idPath: "connectionkey",
      ignore: ["updatedate", "updateuser", "createdate", "createdby", "errorCode", "msg"],
      secrets: ["connectionattributes.PASSWORD", "connectionattributes.CLIENT_SECRET", "connectionattributes.ACCESS_TOKEN"],
      updateCapability: "sav.connections.save",
      updateMode: "changedFields",
      alwaysInclude: ["connectiontype"],
      writeExtras: { saveconnection: "Y" },
      createCapability: "sav.connections.save",
      writeStatus: "toVerify",
      note: "Saved through testConnection (saveconnection=Y); fields depend on the connection type, and your version may expect the connection attributes as top-level fields: check one write before enabling align. Secrets come back masked and must be typed on the target.",
    },
    {
      cle: "securitysystems",
      label: "Security systems",
      listCapability: "sav.securitySystems.list",
      matchPath: "systemname",
      idPath: "securitysystemkey",
      ignore: ["updateDate", "updatedBy", "createdDate", "createdBy"],
      updateCapability: "sav.securitySystems.update",
      updateMode: "changedFields",
      createCapability: "sav.securitySystems.create",
      writeStatus: "toVerify",
      note: "A security system refers to its connection by name: align the connection first.",
    },
    {
      cle: "endpoints",
      label: "Endpoints",
      listCapability: "sav.endpoints.list",
      matchPath: "endpointname",
      idPath: "endpointkey",
      ignore: ["updateDate", "updatedBy", "createdDate", "createdBy"],
      updateCapability: "sav.endpoints.update",
      updateMode: "changedFields",
      alwaysInclude: ["securitysystem"],
      createCapability: "sav.endpoints.create",
      writeStatus: "toVerify",
      note: "Account and entitlement mapping JSON is compared as JSON, ignoring formatting.",
    },
    {
      cle: "userupdaterules",
      label: "User update rules",
      listCapability: "sav.userUpdateRules.list",
      matchPath: "name",
      idPath: "id",
      ignore: ["updatedate", "updateuser"],
      updateMode: "changedFields",
      writeStatus: "unsupported",
      note: "No officially supported REST API (Saviynt, 2024): compare-only, and the read path is to verify on your version.",
    },
    {
      cle: "technicalrules",
      label: "Technical rules",
      listCapability: "sav.technicalRules.list",
      matchPath: "rulename",
      idPath: "id",
      ignore: ["updatedate", "updateuser"],
      updateMode: "changedFields",
      writeStatus: "toVerify",
      note: "Documented in the API reference: read path to check, write calls to add once confirmed.",
    },
  ],
};

export const COMPARATOR_PACKS = { isc: ISC_COMPARATOR_PACK, saviynt: SAVIYNT_COMPARATOR_PACK } as const;
