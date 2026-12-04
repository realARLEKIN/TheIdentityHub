import type { ReferenceSpec } from "./references";
import type { ListDelta } from "./engine";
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
  /** Objets lus parent par parent (voir ParentSpec) ; les appels du type reçoivent l'id du parent dans `param`. */
  parent?: { listCapability: string; param: string; matchPath: string; idPath: string; label: string };
  /** Listes écrites par ajouts / retraits (voir ListDelta). */
  listDeltas?: ListDelta[];
  /** Références rebranchées par leur nom sur la cible avant une écriture (voir references.ts). */
  referenceLookup?: ReferenceSpec;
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


/* ─── SailPoint ISC : ressources de l'Identity Security API ───
 * Vérifiées contre la spécification officielle (github.com/sailpoint-oss/api-specs,
 * idn/sailpoint-api.yaml, chemins `/<ressource>/v1`). Une ressource = sa liste et ses écritures :
 * POST (création), PATCH en JSON Patch ou PUT (objet complet), DELETE.
 */
const pagedBy = (pageSize: number) => ({ ...paged, pageSize });
const jsonPatch = [...json, { nom: "Content-Type", valueTemplate: "application/json-patch+json" }];

type IscResource = {
  /** Préfixe des clés de capability, ex. `isc.roles`. */
  key: string;
  /** Libellés : « Role » → « ISC — Roles », « ISC — Update a role »… */
  one: string;
  many: string;
  /** Chemin de la collection, ex. `/roles/v1` ; l'objet est `${path}/{id}`. */
  path: string;
  /** Paramètre de chemin du parent, pour une ressource rangée sous un parent. */
  parentParam?: { cle: string; label: string };
  list?: { pagination?: CatalogEntry["request"]["pagination"]; rootPath?: string; queryParams?: CatalogEntry["request"]["queryParams"]; description: string };
  update: { method: "PATCH" | "PUT"; headers?: CatalogEntry["request"]["headers"]; description: string };
  create: string;
  remove: string;
};

/** Liste, mise à jour, création et suppression d'une ressource ISC (liste omise quand elle vient d'un autre pack). */
function iscResource(r: IscResource): CatalogEntry[] {
  const parent = r.parentParam ? [{ ...r.parentParam, type: "string" as const, required: true }] : [];
  const out: CatalogEntry[] = [];
  if (r.list) {
    out.push({
      capability: {
        cle: `${r.key}.list`,
        label: `ISC — ${r.many}`,
        description: r.list.description,
        kind: "collection",
        contract: { fields: [f("id", "string", true), f("name", "string", true), f("raw", "object")] },
      },
      request: req(`ISC - List ${r.many.toLowerCase()}`, r.list.description, "GET", r.path, {
        pagination: r.list.pagination ?? paged,
        queryParams: r.list.queryParams ?? [],
        params: parent,
        rootPath: r.list.rootPath ?? "",
        mapping: { id: "id", name: "name", raw: "." },
      }),
    });
  }
  const lower = r.one.toLowerCase();
  out.push(
    write(
      `${r.key}.${r.update.method === "PATCH" ? "patch" : "update"}`,
      `ISC — ${r.update.method === "PATCH" ? "Patch" : "Update"} a ${lower}`,
      req(`ISC - ${r.update.method === "PATCH" ? "Patch" : "Update"} ${lower}`, r.update.description, r.update.method, `${r.path}/{id}`, {
        headers: r.update.headers ?? (r.update.method === "PATCH" ? jsonPatch : json),
        params: [...parent, idParam, bodyParam],
        bodyType: "json",
        bodyTemplate: "{body}",
        mapping: { raw: "." },
      })
    ),
    write(
      `${r.key}.create`,
      `ISC — Create a ${lower}`,
      req(`ISC - Create ${lower}`, r.create, "POST", r.path, { params: [...parent, bodyParam], bodyType: "json", bodyTemplate: "{body}", mapping: { raw: "." } })
    ),
    write(
      `${r.key}.delete`,
      `ISC — Delete a ${lower}`,
      req(`ISC - Delete ${lower}`, r.remove, "DELETE", `${r.path}/{id}`, { params: [...parent, idParam], requiresConfirmation: true, mapping: { raw: "." } })
    )
  );
  return out;
}

/** Recherche par nom (filtre SailPoint `name eq`) et lecture par id, pour les sortes trop nombreuses pour être listées. */
function iscLookup(key: string, many: string, path: string, extra: Record<string, string> = {}): CatalogEntry[] {
  const fields = [f("id", "string", true), f("name", "string", true), ...Object.keys(extra).map((k) => f(k))];
  const mapping = { id: "id", name: "name", ...extra };
  return [
    {
      capability: { cle: `${key}.findByName`, label: `ISC — Find ${many.toLowerCase()} by name`, description: `${many} whose name is exactly the given one (comparator: references matched by name on the target).`, kind: "collection", contract: { fields } },
      request: req(`ISC - Find ${many.toLowerCase()} by name`, `${many} filtered on name eq "{name}".`, "GET", path, {
        queryParams: [{ cle: "filters", valueTemplate: 'name eq "{name}"' }],
        params: [nameParam],
        mapping,
      }),
    },
    {
      capability: { cle: `${key}.get`, label: `ISC — Get one of the ${many.toLowerCase()}`, description: `One of the ${many.toLowerCase()} by id (comparator: name of a reference read on the source).`, kind: "item", contract: { fields } },
      request: req(`ISC - Get ${many.toLowerCase().replace(/s$/, "")}`, `One of the ${many.toLowerCase()}, by id.`, "GET", `${path}/{id}`, { params: [idParam], mapping }),
    },
  ];
}

/**
 * Références ISC rebranchées par leur nom avant une écriture sur la cible : objets `{ type, id, name }`
 * (propriétaire, source, entitlements, access profiles, rôles, governance groups, workflow d'un
 * launcher) et listes d'ids (`accessProfileIds`, `sourceIds`…). Les segments, clusters et règles
 * n'ont pas de recherche : ils restent protégés là où ils apparaissent.
 */
export const ISC_REFERENCES: ReferenceSpec = {
  kinds: {
    IDENTITY: { label: "Identity", find: "isc.identities.findByName", get: "isc.identities.get" },
    SOURCE: { label: "Source", list: "isc.sources.list" },
    ENTITLEMENT: { label: "Entitlement", find: "isc.entitlements.findByName", get: "isc.entitlements.get" },
    ACCESS_PROFILE: { label: "Access profile", list: "isc.accessProfiles.list" },
    ROLE: { label: "Role", list: "isc.roles.list" },
    GOVERNANCE_GROUP: { label: "Governance group", list: "isc.governanceGroups.list" },
    WORKFLOW: { label: "Workflow", list: "isc.workflows.list" },
  },
  keys: [
    { key: "accessProfileIds", kind: "ACCESS_PROFILE" },
    { key: "sourceIds", kind: "SOURCE" },
    { key: "excludeSourceIds", kind: "SOURCE" },
    { key: "sourceId", kind: "SOURCE", nameKey: "sourceName" },
  ],
};

/** Références d'un objet à un autre ({ type, id, name }) : comparées par nom, l'id étant propre à chaque tenant. */
const byName = [{ id: "**.id", name: "**.name" }];
const ownerRef = [{ id: "owner.id", name: "owner.name" }];

const ISC_RESOURCES: CatalogEntry[] = [
  ...iscResource({
    key: "isc.identityAttributes",
    one: "Identity attribute",
    many: "Identity attributes",
    path: "/identity-attributes/v1",
    update: { method: "PUT", description: "Replaces an identity attribute, designated by its name (PUT /identity-attributes/v1/{name})." },
    create: "Creates an identity attribute (comparator align).",
    remove: "Deletes an identity attribute by name; ISC refuses while it is `system` or `standard`.",
  }),
  ...iscResource({
    key: "isc.identityProfiles",
    one: "Identity profile",
    many: "Identity profiles",
    path: "/identity-profiles/v1",
    update: { method: "PATCH", description: "JSON Patch on an identity profile. id, created, modified, identityCount and identityRefreshRequired are read-only; the authoritative source and the attribute configuration cannot change in the same call." },
    create: "Creates an identity profile (comparator align). Its owner and authoritative source are matched by name on the target.",
    remove: "Deletes an identity profile. Asynchronous: ISC answers 202 with a reference to the delete task.",
  }),
  ...iscResource({
    key: "isc.lifecycleStates",
    one: "Lifecycle state",
    many: "Lifecycle states",
    path: "/identity-profiles/v1/{identityProfileId}/lifecycle-states",
    parentParam: { cle: "identityProfileId", label: "Identity profile id" },
    list: { description: "Lifecycle states of one identity profile (paginated, 250 per page)." },
    update: { method: "PATCH", description: "JSON Patch on a lifecycle state of an identity profile." },
    create: "Creates a lifecycle state under an identity profile (comparator align).",
    remove: "Deletes a lifecycle state of an identity profile. Asynchronous: ISC answers 202.",
  }),
  ...iscResource({
    key: "isc.governanceGroups",
    one: "Governance group",
    many: "Governance groups",
    path: "/workgroups/v1",
    list: { description: "Governance groups (workgroups), paginated, 250 per page. Members are not part of the object." },
    update: { method: "PATCH", description: "JSON Patch on a governance group: name, description and owner can change." },
    create: "Creates a governance group (comparator align), without its members.",
    remove: "Deletes a governance group.",
  }),
  ...iscResource({
    key: "isc.accessProfiles",
    one: "Access profile",
    many: "Access profiles",
    path: "/access-profiles/v1",
    list: { description: "Access profiles, paginated, 250 per page." },
    update: { method: "PATCH", description: "JSON Patch on an access profile. Changing its source requires its entitlements in the same call." },
    create: "Creates an access profile (comparator align). Owner, source and entitlements are matched by name on the target.",
    remove: "Deletes an access profile; ISC refuses (400) while an application, a lifecycle state or a role uses it.",
  }),
  ...iscResource({
    key: "isc.roles",
    one: "Role",
    many: "Roles",
    path: "/roles/v1",
    list: { pagination: pagedBy(50), description: "Roles, paginated, 50 per page (the most ISC returns at once)." },
    update: { method: "PATCH", description: "JSON Patch on a role." },
    create: "Creates a role (comparator align). Owner, access profiles and entitlements are matched by name on the target.",
    remove: "Deletes a role.",
  }),
  ...iscResource({
    key: "isc.forms",
    one: "Custom form",
    many: "Custom forms",
    path: "/form-definitions/v1",
    list: { rootPath: "results", description: "Custom form definitions, paginated, 250 per page." },
    // Corps JSON Patch, mais la spécification déclare application/json pour cette ressource.
    update: { method: "PATCH", headers: json, description: "JSON Patch on a form definition (sent as application/json, as SailPoint documents it)." },
    create: "Creates a form definition (comparator align).",
    remove: "Deletes a form definition.",
  }),
  ...iscResource({
    key: "isc.launchers",
    one: "Launcher",
    many: "Launchers",
    path: "/launchers/v1",
    list: {
      pagination: { mode: "next_link" as const, nextPath: "next", nextParam: "next" },
      queryParams: [{ cle: "limit", valueTemplate: "100" }],
      rootPath: "items",
      description: "Launchers, 100 per page (the most ISC returns at once), following the `next` marker.",
    },
    update: { method: "PUT", description: "Replaces a launcher (name, description, type, disabled, reference, config)." },
    create: "Creates a launcher (comparator align). Its workflow reference is matched by name on the target.",
    remove: "Deletes a launcher.",
  }),
  ...iscLookup("isc.identities", "Identities", "/identities/v1"),
  ...iscLookup("isc.entitlements", "Entitlements", "/entitlements/v1", { sourceName: "source.name" }),
];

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
      request: req("ISC - List workflows", "All workflows (paginated, 250 per page).", "GET", "/workflows/v1", {
        pagination: paged,
        mapping: { id: "id", name: "name", raw: "." },
      }),
    },
    write(
      "isc.sources.patch",
      "ISC — Patch a source",
      req("ISC - Patch source", "JSON Patch on a source (comparator align). Protected fields (type, connector, authoritative…) are refused by ISC.", "PATCH", "/sources/v1/{id}", {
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
      req("ISC - Create source", "Creates a source (comparator align). Secrets must be set afterwards on the target.", "POST", "/sources/v1", {
        params: [bodyParam],
        bodyType: "json",
        bodyTemplate: "{body}",
        mapping: { raw: "." },
      })
    ),
    write(
      "isc.transforms.update",
      "ISC — Update a transform",
      req("ISC - Update transform", "Replaces a transform; only its attributes can change (name and type are fixed).", "PUT", "/transforms/v1/{id}", {
        params: [idParam, bodyParam],
        bodyType: "json",
        bodyTemplate: "{body}",
        mapping: { raw: "." },
      })
    ),
    write(
      "isc.transforms.create",
      "ISC — Create a transform",
      req("ISC - Create transform", "Creates a transform (comparator align).", "POST", "/transforms/v1", {
        params: [bodyParam],
        bodyType: "json",
        bodyTemplate: "{body}",
        mapping: { raw: "." },
      })
    ),
    write(
      "isc.sources.delete",
      "ISC — Delete a source",
      req("ISC - Delete source", "Deletes a source and everything attached to it (accounts, entitlements). Asynchronous: ISC answers 202 with a task.", "DELETE", "/sources/v1/{id}", {
        params: [idParam],
        requiresConfirmation: true,
        mapping: { raw: "." },
      })
    ),
    write(
      "isc.transforms.delete",
      "ISC — Delete a transform",
      req("ISC - Delete transform", "Deletes a transform; ISC refuses while an identity profile or another transform still uses it.", "DELETE", "/transforms/v1/{id}", {
        params: [idParam],
        requiresConfirmation: true,
        mapping: { raw: "." },
      })
    ),
    write(
      "isc.workflows.delete",
      "ISC — Delete a workflow",
      req("ISC - Delete workflow", "Deletes a workflow; ISC refuses an enabled workflow: disable it first.", "DELETE", "/workflows/v1/{id}", {
        params: [idParam],
        requiresConfirmation: true,
        mapping: { raw: "." },
      })
    ),
    write(
      "isc.workflows.update",
      "ISC — Update a workflow",
      req("ISC - Update workflow", "Replaces a workflow definition — to verify against the current SailPoint documentation.", "PUT", "/workflows/v1/{id}", {
        params: [idParam, bodyParam],
        bodyType: "json",
        bodyTemplate: "{body}",
        mapping: { raw: "." },
      })
    ),
    write(
      "isc.workflows.create",
      "ISC — Create a workflow",
      req("ISC - Create workflow", "Creates a workflow — to verify against the current SailPoint documentation.", "POST", "/workflows/v1", {
        params: [bodyParam],
        bodyType: "json",
        bodyTemplate: "{body}",
        mapping: { raw: "." },
      })
    ),
    // Listes partagées avec le modèle d'identité : la même requête sert les deux fonctionnalités.
    fromVisualizer("isc.identityProfiles.list"),
    fromVisualizer("isc.identityAttributes.list"),
    ...ISC_RESOURCES,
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
      referenceLookup: ISC_REFERENCES,
      note: "PATCH /sources/v1/{id} with JSON Patch. Protected fields (type, connector, authoritative) stay compare-only. Secrets are never read nor copied. DELETE /sources/v1/{id} removes the source with its accounts and entitlements (asynchronous).",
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
      note: "PUT /transforms/v1/{id}: only the attributes can change; name and type are fixed. DELETE /transforms/v1/{id} is refused while an identity profile or another transform uses it.",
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
      referenceLookup: ISC_REFERENCES,
      note: "Write calls to confirm against the SailPoint documentation (align is preselected: turn it off here if in doubt). Enabled / disabled state is compared like any field. A workflow must be disabled before ISC deletes it.",
    },
    {
      cle: "identityattributes",
      label: "Identity attributes",
      listCapability: "isc.identityAttributes.list",
      matchPath: "name",
      idPath: "name",
      ignore: [],
      protectedPaths: ["name"],
      updateCapability: "isc.identityAttributes.update",
      updateMode: "fullObject",
      writableFields: ["name", "displayName", "standard", "type", "multi", "searchable", "system", "sources"],
      createCapability: "isc.identityAttributes.create",
      deleteCapability: "isc.identityAttributes.delete",
      writeStatus: "supported",
      note: "PUT /identity-attributes/v1/{name}: designated by its name, which cannot change. DELETE is refused by ISC while the attribute is system or standard.",
    },
    {
      cle: "identityprofiles",
      label: "Identity profiles",
      listCapability: "isc.identityProfiles.list",
      matchPath: "name",
      idPath: "id",
      ignore: ["created", "modified", "identityCount", "identityRefreshRequired", "hasTimeBasedAttr", "identityExceptionReportReference"],
      resolve: [...ownerRef, { id: "authoritativeSource.id", name: "authoritativeSource.name" }, { id: "**.sourceId", name: "**.sourceName" }, ...byName],
      updateCapability: "isc.identityProfiles.patch",
      updateMode: "jsonPatch",
      createCapability: "isc.identityProfiles.create",
      deleteCapability: "isc.identityProfiles.delete",
      writeStatus: "supported",
      note: "PATCH /identity-profiles/v1/{id} with JSON Patch; attribute mappings (identityAttributeConfig) align like any field. Owner, authoritative source and the sources of attribute mappings are matched by name on the target. ISC refuses to change the authoritative source and the attribute configuration in the same call: align them one after the other.",
      referenceLookup: ISC_REFERENCES,
    },
    {
      cle: "lifecyclestates",
      label: "Lifecycle states",
      listCapability: "isc.lifecycleStates.list",
      parent: { listCapability: "isc.identityProfiles.list", param: "identityProfileId", matchPath: "name", idPath: "id", label: "Identity profile" },
      matchPath: "name",
      idPath: "id",
      ignore: ["created", "modified", "identityCount"],
      updateCapability: "isc.lifecycleStates.patch",
      updateMode: "jsonPatch",
      createCapability: "isc.lifecycleStates.create",
      deleteCapability: "isc.lifecycleStates.delete",
      writeStatus: "supported",
      note: "Read identity profile by identity profile and matched as « profile › state ». A creation goes under the target's identity profile of the same name. Access profiles (accessProfileIds) and sources of account actions are matched by name on the target.",
      referenceLookup: ISC_REFERENCES,
    },
    {
      cle: "governancegroups",
      label: "Governance groups",
      listCapability: "isc.governanceGroups.list",
      matchPath: "name",
      idPath: "id",
      ignore: ["created", "modified", "memberCount", "connectionCount"],
      resolve: ownerRef,
      updateCapability: "isc.governanceGroups.patch",
      updateMode: "jsonPatch",
      createCapability: "isc.governanceGroups.create",
      deleteCapability: "isc.governanceGroups.delete",
      writeStatus: "supported",
      note: "PATCH /workgroups/v1/{id}: name, description and owner align; the owner is matched by name on the target. Members are not compared.",
      referenceLookup: ISC_REFERENCES,
    },
    {
      cle: "accessprofiles",
      label: "Access profiles",
      listCapability: "isc.accessProfiles.list",
      matchPath: "name",
      idPath: "id",
      ignore: ["created", "modified"],
      resolve: [...ownerRef, { id: "source.id", name: "source.name" }, ...byName],
      protectedPaths: ["segments"],
      updateCapability: "isc.accessProfiles.patch",
      updateMode: "jsonPatch",
      createCapability: "isc.accessProfiles.create",
      deleteCapability: "isc.accessProfiles.delete",
      writeStatus: "supported",
      note: "PATCH /access-profiles/v1/{id}. Owner, source and entitlements are matched by name on the target (an entitlement by its name and its source). Segments stay compare-only. ISC refuses to delete an access profile in use.",
      referenceLookup: ISC_REFERENCES,
    },
    {
      cle: "roles",
      label: "Roles",
      listCapability: "isc.roles.list",
      matchPath: "name",
      idPath: "id",
      ignore: ["created", "modified"],
      resolve: [...ownerRef, ...byName],
      protectedPaths: ["segments", "dimensionRefs"],
      updateCapability: "isc.roles.patch",
      updateMode: "jsonPatch",
      createCapability: "isc.roles.create",
      deleteCapability: "isc.roles.delete",
      writeStatus: "supported",
      note: "PATCH /roles/v1/{id}. Owner, access profiles, entitlements and the identities and sources of the membership are matched by name on the target. Segments and dimensions stay compare-only.",
      referenceLookup: ISC_REFERENCES,
    },
    {
      cle: "customforms",
      label: "Custom forms",
      listCapability: "isc.forms.list",
      matchPath: "name",
      idPath: "id",
      ignore: ["created", "modified", "usedBy"],
      resolve: [...ownerRef, ...byName],
      updateCapability: "isc.forms.patch",
      updateMode: "jsonPatch",
      createCapability: "isc.forms.create",
      deleteCapability: "isc.forms.delete",
      writeStatus: "supported",
      note: "PATCH /form-definitions/v1/{id} with JSON Patch. The owner is matched by name on the target; usedBy (workflows using the form) is ignored.",
      referenceLookup: ISC_REFERENCES,
    },
    {
      cle: "launchers",
      label: "Launchers",
      listCapability: "isc.launchers.list",
      matchPath: "name",
      idPath: "id",
      ignore: ["created", "modified"],
      resolve: [...ownerRef, ...byName],
      updateCapability: "isc.launchers.update",
      updateMode: "fullObject",
      writableFields: ["name", "description", "type", "disabled", "reference", "config"],
      createCapability: "isc.launchers.create",
      deleteCapability: "isc.launchers.delete",
      writeStatus: "supported",
      note: "PUT /launchers/v1/{id}. The owner and the launched workflow are matched by name on the target.",
      referenceLookup: ISC_REFERENCES,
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

/* Organisations (dossier « Organization » de la référence Postman) :
 * - GET  getOrganization (max, offset)  → { organizations: [...], totalcount }
 * - POST createOrganization             → organizationname, startdate, enddate (MM-DD-YYYY) requis
 * - PUT  updateOrganization             → listes en ajouts / retraits (`updatetype: add | remove`)
 * - POST deleteOrganization             → { organizationname, username }
 * `username` (l'utilisateur qui écrit) est obligatoire quand api.token.usercontext=false : il vient de la
 * valeur d'environnement {{saviyntUser}} de la cible. */
const SAV_ORG_WRITABLE = [
  "organizationname", "parentorganization", "primarycontact", "comments", "status", "organizationtype", "location", "description", "startdate", "enddate",
  ...Array.from({ length: 20 }, (_, i) => `customproperty${i + 1}`),
  "endpoints", "roles", "entitlements", "organizationowners",
];
const SAV_ORG_DELTAS: ListDelta[] = [
  { path: "endpoints", match: ["endpointname"], fields: { endpointname: "endpointname", cp1: "cp1", cp2: "cp2", cp3: "cp3", cp4: "cp4", cp5: "cp5" } },
  { path: "roles", match: ["rolename"], fields: { rolename: "rolename" } },
  { path: "entitlements", match: ["entitlementvalue", "entitlementtypekey", "systemname"], fields: { entitlementvalue: "entitlementvalue", entitlementtypekey: "entitlementtype", systemname: "endpoint" } },
  { path: "organizationowners", writeKey: "owners", match: ["username", "rank"], fields: { username: "owner", rank: "rank", policy: "policy" } },
];

/* Jeux de données et politiques de mot de passe : la référence Postman n'a AUCUN appel qui les liste
 * (createDataset / updateDataset / deleteDataset / getDatasetValues, createSavPasswordPolicy seulement).
 * Ils se lisent par un contrôle d'analytique SQL créé une fois sur chaque tenant, dont le résultat
 * (fetchControlDetailsES, dernière exécution) donne une ligne par objet, colonnes nommées comme l'API. */
const savAnalyticsList = (cle: string, label: string, control: string, nameField: string, what: string): CatalogEntry => ({
  capability: { cle, label, description: `All ${what}, read from the SQL analytics control “${control}” (Saviynt has no list API for them).`, kind: "collection", contract: { fields: [f(nameField, "string", true), f("raw", "object")] } },
  request: req(`Saviynt - List ${what} (analytics “${control}”)`, `Rows of the last run of the SQL analytics control “${control}”, one per ${what.replace(/s$/, "")}, columns named as the API fields. Create the control on each tenant and run it before comparing.`, "POST", "/ECM/api/v5/fetchControlDetailsES", {
    bodyType: "json",
    bodyTemplate: `{ "analyticsname": "${control}", "max": "500" }`,
    requiresConfirmation: false,
    rootPath: "result",
    mapping: { [nameField]: nameField, raw: "." },
  }),
});
/** Colonnes d'une ligne de résultat d'analytique qui ne viennent pas de la requête SQL. */
const SAV_ANALYTICS_ROW_FIELDS = ["updateDate", "comments", "usercontext", "status"];
const SAV_DATASET_WRITABLE = ["datasetname", "displayname", "description", "attributeConfig", "datasetowner"];
const SAV_PASSWORD_POLICY_WRITABLE = ["policyname", "description", "scope", "regex", "maxrepetedcharacters", "minimumnumericcharacters", "minimumspecialcharacter", "minimumalphanumericcharacters", "minimumuniquecharacters", "minimumalphabetcharacters", "minimumuppercasecharacters", "minimumlowercasecharacters", "disallowlastpassword", "useblacklistdictionary", "blacklistedattributes", "minimumage", "regexdescription", "expireafter", "sendnotification", "notificationemailtemplate", "daystonotify", "primaryidentificationattr", "secondaryidentificationattr", "resetpasswordnotification"];

/* Rôles d'entreprise (référence Saviynt « Create Role Request » / « Update Role Request ») :
 * - POST createEnterpriseRoleRequest : role_name, roletype "ENTERPRISE", requestor, owner [{ ownerName, rank }]
 * - POST updateEnterpriseRoleRequest : role_name, roletype, requestor ; owner (et entitlements) en ADD / REMOVE
 *   (updateType), à condition que le paramètre « Role Modification Workflow » soit réglé sur le tenant.
 * Les deux créent une DEMANDE, qui suit le workflow d'approbation de Saviynt. Pas d'appel de suppression. */
const SAV_ROLE_WRITABLE = [
  "role_name", "description", "displayname", "glossary", "risk", "level", "soxcritical", "syscritical", "priviliged", "confidentiality", "requestable", "showDynamicAttrs", "endpointname", "defaulttimeframe", "owner",
  ...Array.from({ length: 60 }, (_, i) => `customproperty${i + 1}`),
];
const SAV_ROLE_DELTAS: ListDelta[] = [{ path: "owner", match: ["ownername", "rank"], fields: { ownername: "ownerName", rank: "rank" }, opKey: "updateType", add: "ADD", remove: "REMOVE" }];

const savWrite = (cle: string, label: string, nom: string, description: string, method: "POST" | "PUT", path: string): CatalogEntry =>
  write(cle, label, req(nom, description, method, path, { params: [bodyParam], bodyType: "json", bodyTemplate: "{body}", mapping: { raw: "." } }));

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
    {
      capability: { cle: "sav.roles.list", label: "Saviynt — Roles", description: "All roles with their owners, custom properties and entitlements.", kind: "collection", contract: { fields: [f("role_name", "string", true), f("raw", "object")] } },
      request: req("Saviynt - List roles", "All roles (POST getRoles, max 1000, entitlements included; members are not requested).", "POST", "/ECM/api/v5/getRoles", {
        bodyType: "json",
        bodyTemplate: `{ "max": "${SAV_MAX}", "requestedObject": "entitlements" }`,
        requiresConfirmation: false,
        rootPath: "Roledetails",
        mapping: { role_name: "role_name", raw: "." },
      }),
    },
    savWrite("sav.roles.create", "Saviynt — Create an enterprise role", "Saviynt - Create enterprise role request", "Requests the creation of an enterprise role (role_name, roletype ENTERPRISE, requestor; owners optional). The request follows the role approval workflow.", "POST", "/ECM/api/v5/createEnterpriseRoleRequest"),
    savWrite("sav.roles.update", "Saviynt — Update an enterprise role", "Saviynt - Update enterprise role request", "Requests a change to an enterprise role, designated by role_name (roletype and requestor required; owners as ADD / REMOVE). Needs the Role Modification Workflow setting.", "POST", "/ECM/api/v5/updateEnterpriseRoleRequest"),
    savList("sav.analytics.list", "Saviynt — Analytics", "Saviynt - List analytics", "POST", "/ECM/api/v5/fetchControlListES", "result", "analyticsName", "analyticsName", "All analytics controls (fetchControlListES): type, category, risk, status, actions."),
    savList("sav.organizations.list", "Saviynt — Organizations", "Saviynt - List organizations", "GET", "/ECM/api/v5/getOrganization", "organizations", "organizationname", "organizationname", "All organizations with their endpoints, roles, entitlements and owners."),
    savWrite("sav.organizations.create", "Saviynt — Create an organization", "Saviynt - Create organization", "Creates an organization (organizationname, startdate and enddate in MM-DD-YYYY required).", "POST", "/ECM/api/v5/createOrganization"),
    savWrite("sav.organizations.update", "Saviynt — Update an organization", "Saviynt - Update organization", "Updates an organization, designated by organizationname; endpoints, roles, entitlements and owners are sent as add / remove.", "PUT", "/ECM/api/v5/updateOrganization"),
    write(
      "sav.organizations.delete",
      "Saviynt — Delete an organization",
      req("Saviynt - Delete organization", "Deletes an organization by name; username is the user performing the deletion.", "POST", "/ECM/api/v5/deleteOrganization", {
        params: [nameParam, { cle: "username", label: "Acting username", type: "string" as const, required: true }],
        bodyType: "json",
        bodyTemplate: '{ "organizationname": "{name}", "username": "{username}" }',
        requiresConfirmation: true,
        mapping: { raw: "." },
      })
    ),
    savAnalyticsList("sav.datasets.list", "Saviynt — Datasets", "TIH - Datasets", "datasetname", "datasets"),
    savWrite("sav.datasets.create", "Saviynt — Create a dataset", "Saviynt - Create dataset", "Creates a dataset (datasetname, displayname and attributeConfig required).", "POST", "/ECM/api/v5/createDataset"),
    savWrite("sav.datasets.update", "Saviynt — Update a dataset", "Saviynt - Update dataset", "Updates a dataset, designated by datasetname (displayname, description, datasetowner).", "POST", "/ECM/api/v5/updateDataset"),
    write(
      "sav.datasets.delete",
      "Saviynt — Delete a dataset",
      req("Saviynt - Delete dataset", "Deletes a dataset by name.", "POST", "/ECM/api/v5/deleteDataset", {
        params: [nameParam],
        bodyType: "json",
        bodyTemplate: '{ "datasetname": "{name}" }',
        requiresConfirmation: true,
        mapping: { raw: "." },
      })
    ),
    savAnalyticsList("sav.passwordPolicies.list", "Saviynt — Password policies", "TIH - Password policies", "policyname", "password policies"),
    savWrite("sav.passwordPolicies.create", "Saviynt — Create a password policy", "Saviynt - Create password policy", "Creates a password policy (policyname and expireafter required).", "POST", "/ECM/api/v5/createSavPasswordPolicy"),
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
    {
      cle: "roles",
      label: "Roles",
      listCapability: "sav.roles.list",
      matchPath: "role_name",
      idPath: "roleKey",
      // Membres (données, pas configuration) et champs tenus par Saviynt.
      ignore: ["UserDetails", "userAccounts", "users", "updatedate", "updateuser", "version", "lastReviewedCampaignName", "lastReviewedDate", "createdate", "createuser"],
      updateCapability: "sav.roles.update",
      updateMode: "changedFields",
      writableFields: SAV_ROLE_WRITABLE,
      listDeltas: SAV_ROLE_DELTAS,
      createCapability: "sav.roles.create",
      writeExtras: { roletype: "ENTERPRISE", requestor: "{{saviyntUser}}" },
      writeStatus: "toVerify",
      note: "Enterprise roles only (roletype 4 in getRoles): createEnterpriseRoleRequest and updateEnterpriseRoleRequest, designated by role_name, with roletype ENTERPRISE and requestor = the environment value {{saviyntUser}} of the target. Both submit a REQUEST that goes through Saviynt's role approval workflow: the change shows on the target once approved. An update needs the Role Modification Workflow setting. Owners are sent as ADD / REMOVE; entitlements, child roles and members are compared but not copied; custom properties read with their labels (\"Custom Property 1\"…) are not copied. No delete API: a role only on the target is removed by hand.",
    },
    {
      cle: "analytics",
      label: "Analytics",
      listCapability: "sav.analytics.list",
      matchPath: "analyticsName",
      idPath: "analyticsid",
      ignore: ["createDate", "lastRun", "conflictCount", "baseCount"],
      updateMode: "changedFields",
      writeStatus: "unsupported",
      note: "Compare only: the Saviynt reference reads analytics (fetchControlListES) but has no call to create or change an analytics control.",
    },
    {
      cle: "organizations",
      label: "Organizations",
      listCapability: "sav.organizations.list",
      // Aucune clé technique fiable dans la liste : le nom désigne l'organisation, y compris pour les écritures.
      matchPath: "organizationname",
      idPath: "organizationname",
      // Membres (données de chaque tenant), règles (validées mais jamais enregistrées par Saviynt), champs calculés.
      // Dans la liste des entitlements, leurs propres attributs (description, glossaire, propriétés) : seule l'appartenance compte.
      ignore: ["organizationkey", "users", "rules", "createdate", "updatedate", "savCreateDate", "savUpdateDate", "createuser", "updateuser", "eventsource", "score", "risk", "totalcount", "entitlements[].description", "entitlements[].entitlement_glossary", ...Array.from({ length: 5 }, (_, i) => `entitlements[].customproperty${i + 1}`)],
      updateCapability: "sav.organizations.update",
      updateMode: "changedFields",
      writableFields: SAV_ORG_WRITABLE,
      listDeltas: SAV_ORG_DELTAS,
      createCapability: "sav.organizations.create",
      deleteCapability: "sav.organizations.delete",
      writeExtras: { username: "{{saviyntUser}}" },
      writeStatus: "toVerify",
      note: "createOrganization (POST), updateOrganization (PUT) and deleteOrganization (POST), designated by organizationname. Endpoints, roles, entitlements and owners are sent as add / remove (updatetype). Every write sends username = the environment value {{saviyntUser}} of the target (set it in the Environment values tab). Members and rules are not compared. To verify: startdate and enddate are copied as Saviynt reads them (YYYY-MM-DD HH:mm:ss) while the reference documents MM-DD-YYYY for writes; owner policy is sent as policy.",
    },
    {
      cle: "datasets",
      label: "Datasets",
      listCapability: "sav.datasets.list",
      matchPath: "datasetname",
      idPath: "datasetname",
      ignore: SAV_ANALYTICS_ROW_FIELDS,
      updateCapability: "sav.datasets.update",
      updateMode: "changedFields",
      writableFields: SAV_DATASET_WRITABLE,
      createCapability: "sav.datasets.create",
      deleteCapability: "sav.datasets.delete",
      writeStatus: "toVerify",
      note: "Saviynt has no API that lists datasets. On each tenant, create a SQL analytics control named “TIH - Datasets” whose query returns one row per dataset, with columns named datasetname, displayname, description, attributeConfig and datasetowner, and run it: the comparator reads its last result (fetchControlDetailsES). Writes: createDataset, updateDataset, deleteDataset, by datasetname. The control name is in the call “Saviynt - List datasets”.",
    },
    {
      cle: "passwordpolicies",
      label: "Password policies",
      listCapability: "sav.passwordPolicies.list",
      matchPath: "policyname",
      idPath: "policyname",
      ignore: SAV_ANALYTICS_ROW_FIELDS,
      updateMode: "changedFields",
      writableFields: SAV_PASSWORD_POLICY_WRITABLE,
      createCapability: "sav.passwordPolicies.create",
      writeStatus: "toVerify",
      note: "Saviynt has no API that lists password policies. On each tenant, create a SQL analytics control named “TIH - Password policies” whose query returns one row per policy, with columns named as the createSavPasswordPolicy fields (policyname, expireafter, scope, regex, minimum…), and run it: the comparator reads its last result. Saviynt can only create a policy by API (createSavPasswordPolicy): a policy that differs is changed by hand.",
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
