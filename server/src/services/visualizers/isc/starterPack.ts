import type { ApiRequestDefinition, CapabilityContract } from "../../../schemas/apiCatalog.schema";

/**
 * « Starter pack » du visualiseur SailPoint ISC : les capabilities qu'il consomme et les
 * requêtes du catalogue qui les implémentent.
 *
 * Le visualiseur n'appelle JAMAIS ISC directement : il consomme des capabilities, comme les
 * tableaux de bord. Ce pack les installe dans la Solution choisie (cf. install.service.ts), où
 * elles restent visibles, modifiables et testables dans le catalogue — changer une version
 * d'API ou un en-tête ne demande aucune modification de code.
 *
 * Les appels « par source » (schémas, politiques de provisioning, synchronisation d'attributs)
 * sont des requêtes paramétrées par `sourceId` : le visualiseur les rejoue pour chaque source.
 * Testables seules dans le catalogue en saisissant un id de source.
 *
 * Champ `raw` (chemin « . ») : l'objet ISC complet. Les structures (transforms imbriqués,
 * champs de politique) sont récursives ; leur analyse se fait côté serveur, pas en mapping.
 */

export const ISC_PACK_FOLDER = "Identity model (visualizer)";

/** Capability lue pour chaque source (paramètre `sourceId`). */
/** `onDemand` : appelée par l'onglet Identités à la demande, jamais au chargement du modèle. */
export type PackScope = "tenant" | "perSource" | "job" | "onDemand";

export type PackEntry = {
  capability: {
    key: string;
    label: string;
    description: string;
    kind: "collection" | "item" | "scalar";
    contract: CapabilityContract;
  };
  scope: PackScope;
  /** Absent → l'échec n'empêche pas le visualiseur de fonctionner (données d'appoint). */
  required: boolean;
  /** Rôle dans le visualiseur, affiché dans l'onglet « Appels API ». */
  usage: { fr: string; en: string };
  request: Omit<ApiRequestDefinition, "requiresConfirmation"> & {
    name: string;
    description: string;
    requiresConfirmation: boolean | null;
  };
};

export const f = (key: string, type: CapabilityContract["fields"][number]["type"] = "string", required = false) => ({
  key,
  label: key,
  type,
  required,
});

export const paged = { mode: "offset_limit" as const, offsetParam: "offset", limitParam: "limit", pageSize: 250, startOffset: 0 };
const none = { mode: "none" as const };
const sourceIdParam = { key: "sourceId", label: "Source ID", type: "string" as const, required: true };
const jobIdParam = { key: "jobId", label: "Export job ID", type: "string" as const, required: true };
const json = [{ name: "Accept", valueTemplate: "application/json" }];

export function req(
  name: string,
  description: string,
  method: ApiRequestDefinition["method"],
  pathTemplate: string,
  options: Partial<PackEntry["request"]> & { mapping: Record<string, string> }
): PackEntry["request"] {
  const { mapping, ...rest } = options;
  return {
    name,
    description,
    method,
    pathTemplate,
    headers: json,
    queryParams: [],
    bodyType: "none",
    bodyTemplate: null,
    params: [],
    pagination: none,
    extraction: { rootPath: "", mapping },
    expectedStatus: null,
    requiresConfirmation: null,
    ...rest,
  };
}

const queryParam = { key: "query", label: "Search query (ISC syntax)", type: "string" as const, required: true };
const limitParam = { key: "limit", label: "Page size (max 250)", type: "number" as const, required: false, defaultValue: "25" };
const offsetParam = { key: "offset", label: "Offset", type: "number" as const, required: false, defaultValue: "0" };
const filtersParam = { key: "filters", label: "Filter (ISC syntax)", type: "string" as const, required: true };

export const ISC_STARTER_PACK: PackEntry[] = [
  {
    capability: {
      key: "isc.sources.list",
      label: "ISC — Sources",
      description: "Sources of the tenant, with their connector and authoritative flag.",
      kind: "collection",
      contract: { fields: [f("id", "string", true), f("name", "string", true), f("type"), f("connectorName"), f("authoritative", "boolean"), f("raw", "object")] },
    },
    scope: "tenant",
    required: true,
    usage: { fr: "Sources et leur type, source autoritaire", en: "Sources and their type, authoritative flag" },
    request: req("ISC - List sources", "All sources of the tenant (paginated).", "GET", "/sources/v1", {
      pagination: paged,
      mapping: { id: "id", name: "name", type: "type", connectorName: "connectorName", authoritative: "authoritative", raw: "." },
    }),
  },
  {
    capability: {
      key: "isc.sources.schemas",
      label: "ISC — Source schemas",
      description: "Schemas of one source (account schema attributes). Parameter: sourceId.",
      kind: "collection",
      contract: { fields: [f("id"), f("name", "string", true), f("nativeObjectType"), f("raw", "object")] },
    },
    scope: "perSource",
    required: true,
    usage: { fr: "Attributs de compte de chaque source (contrôle de dérive)", en: "Account attributes of every source (drift check)" },
    request: req("ISC - Source schemas", "Schemas of a source; the account schema lists its attributes.", "GET", "/sources/v1/{sourceId}/schemas", {
      params: [sourceIdParam],
      mapping: { id: "id", name: "name", nativeObjectType: "nativeObjectType", raw: "." },
    }),
  },
  {
    capability: {
      key: "isc.identityProfiles.list",
      label: "ISC — Identity profiles",
      description: "Identity profiles with their authoritative source and attribute mappings.",
      kind: "collection",
      contract: {
        fields: [f("id", "string", true), f("name", "string", true), f("priority", "number"), f("authoritativeSourceId"), f("authoritativeSourceName"), f("raw", "object")],
      },
    },
    scope: "tenant",
    required: true,
    usage: { fr: "Profils d'identité et correspondances d'attributs", en: "Identity profiles and attribute mappings" },
    request: req("ISC - List identity profiles", "Identity profiles, including identityAttributeConfig.attributeTransforms.", "GET", "/identity-profiles/v1", {
      pagination: paged,
      mapping: {
        id: "id",
        name: "name",
        priority: "priority",
        authoritativeSourceId: "authoritativeSource.id",
        authoritativeSourceName: "authoritativeSource.name",
        raw: ".",
      },
    }),
  },
  {
    capability: {
      key: "isc.identityAttributes.list",
      label: "ISC — Identity attributes",
      description: "Identity attribute catalog (name, type, searchable, system).",
      kind: "collection",
      contract: {
        fields: [f("name", "string", true), f("displayName"), f("standard", "boolean"), f("type"), f("multi", "boolean"), f("searchable", "boolean"), f("system", "boolean"), f("raw", "object")],
      },
    },
    scope: "tenant",
    required: true,
    usage: { fr: "Catalogue des attributs d'identité", en: "Identity attribute catalog" },
    request: req(
      "ISC - List identity attributes",
      "Identity attribute catalog (Identity Security API, /identity-attributes/v1).",
      "GET",
      "/identity-attributes/v1",
      {
        mapping: {
          name: "name",
          displayName: "displayName",
          standard: "standard",
          type: "type",
          multi: "multi",
          searchable: "searchable",
          system: "system",
          raw: ".",
        },
      }
    ),
  },
  {
    capability: {
      key: "isc.transforms.list",
      label: "ISC — Transforms",
      description: "Every transform definition of the tenant.",
      kind: "collection",
      contract: { fields: [f("id", "string", true), f("name", "string", true), f("type"), f("internal", "boolean"), f("raw", "object")] },
    },
    scope: "tenant",
    required: true,
    usage: { fr: "Définitions des transforms, résolues par nom ou id", en: "Transform definitions, resolved by name or id" },
    request: req("ISC - List transforms", "All transforms (paginated).", "GET", "/transforms/v1", {
      pagination: paged,
      mapping: { id: "id", name: "name", type: "type", internal: "internal", raw: "." },
    }),
  },
  {
    capability: {
      key: "isc.provisioningPolicies.list",
      label: "ISC — Provisioning policies",
      description: "Provisioning policies of one source (every usage type). Parameter: sourceId.",
      kind: "collection",
      contract: { fields: [f("name"), f("usageType", "string", true), f("raw", "object")] },
    },
    scope: "perSource",
    required: true,
    usage: { fr: "Profils Create / Update / Enable / Disable… de chaque source", en: "Create / Update / Enable / Disable… profiles of every source" },
    request: req("ISC - Source provisioning policies", "Provisioning policies of a source.", "GET", "/sources/v1/{sourceId}/provisioning-policies", {
      params: [sourceIdParam],
      mapping: { name: "name", usageType: "usageType", raw: "." },
    }),
  },
  {
    capability: {
      key: "isc.attributeSync.get",
      label: "ISC — Attribute sync config",
      description: "Attribute synchronization configuration of one source. Parameter: sourceId.",
      kind: "item",
      contract: { fields: [f("sourceId"), f("sourceName"), f("attributes", "array", true), f("raw", "object")] },
    },
    scope: "perSource",
    required: true,
    usage: { fr: "Synchronisation attribut d'identité → attribut de compte", en: "Identity → account attribute sync" },
    request: req("ISC - Source attribute sync config", "Attribute sync configuration of a source (all attributes, enabled or not). Experimental in the Identity Security API: sent with X-SailPoint-Experimental.", "GET", "/sources/v1/{sourceId}/attribute-sync-config", {
      headers: [...json, { name: "X-SailPoint-Experimental", valueTemplate: "true" }],
      params: [sourceIdParam],
      mapping: { sourceId: "source.id", sourceName: "source.name", attributes: "attributes", raw: "." },
    }),
  },
  {
    capability: {
      key: "isc.connectorRules.list",
      label: "ISC — Connector rules",
      description: "Connector rules with their source code.",
      kind: "collection",
      contract: { fields: [f("id"), f("name", "string", true), f("type"), f("raw", "object")] },
    },
    scope: "tenant",
    required: false,
    usage: { fr: "Règles de connecteur et leur code source", en: "Connector rules with their source code" },
    request: req("ISC - List connector rules", "Connector rules (BeanShell source in sourceCode.script).", "GET", "/connector-rules/v1", {
      mapping: { id: "id", name: "name", type: "type", raw: "." },
    }),
  },
  {
    capability: {
      key: "isc.spConfig.exportStart",
      label: "ISC — Start rules export",
      description: "Starts an SP-Config export of the cloud rules. Read-only despite the POST.",
      kind: "item",
      contract: { fields: [f("jobId", "string", true), f("status"), f("raw", "object")] },
    },
    scope: "job",
    required: false,
    usage: { fr: "Démarre l'export des règles cloud (lecture seule)", en: "Starts the export of cloud rules (read-only)" },
    request: req(
      "ISC - Start rules export",
      "SP-Config export of RULE objects. Only reads the tenant, so it never asks for confirmation.",
      "POST",
      "/sp-config/v1/export",
      {
        bodyType: "json",
        bodyTemplate: JSON.stringify({ description: "Identity Hub - identity visualizer", includeTypes: ["RULE"] }, null, 2),
        requiresConfirmation: false,
        mapping: { jobId: "jobId", status: "status", raw: "." },
      }
    ),
  },
  {
    capability: {
      key: "isc.spConfig.exportStatus",
      label: "ISC — Rules export status",
      description: "Status of an SP-Config export job. Parameter: jobId.",
      kind: "item",
      contract: { fields: [f("jobId"), f("status", "string", true), f("raw", "object")] },
    },
    scope: "job",
    required: false,
    usage: { fr: "Suivi de l'export, jusqu'à COMPLETE", en: "Polled until the export is COMPLETE" },
    request: req("ISC - Rules export status", "Status of the SP-Config export job.", "GET", "/sp-config/v1/export/{jobId}", {
      params: [jobIdParam],
      mapping: { jobId: "jobId", status: "status", raw: "." },
    }),
  },
  {
    capability: {
      key: "isc.spConfig.exportDownload",
      label: "ISC — Rules export download",
      description: "Result of a completed SP-Config export. Parameter: jobId.",
      kind: "item",
      contract: { fields: [f("objects", "array", true), f("raw", "object")] },
    },
    scope: "job",
    required: false,
    usage: { fr: "Règles cloud et leur code source", en: "Cloud rules with their source code" },
    request: req("ISC - Rules export download", "Objects of the completed SP-Config export.", "GET", "/sp-config/v1/export/{jobId}/download", {
      params: [jobIdParam],
      mapping: { objects: "objects", raw: "." },
    }),
  },
  {
    capability: {
      key: "isc.identities.search",
      label: "ISC — Search identities",
      description: "Identities matching an ISC search query, with their identity attributes and account list. Parameters: query, limit, offset.",
      kind: "collection",
      contract: {
        fields: [
          f("id", "string", true),
          f("name", "string", true),
          f("displayName"),
          f("email"),
          f("employeeNumber"),
          f("lifecycleState"),
          f("profileId"),
          f("profileName"),
          f("modified"),
          f("attributes", "object"),
          f("accounts", "array"),
          f("raw", "object"),
        ],
      },
    },
    scope: "onDemand",
    required: false,
    usage: { fr: "Onglet Identités : recherche d'identités réelles d'un profil (valeurs affichées, jamais stockées)", en: "Identities tab: search real identities of a profile (values shown, never stored)" },
    request: req(
      "ISC - Search identities",
      "Search API on the identities index. The visualizer builds the query (profile + text). Read-only despite the POST.",
      "POST",
      "/search/v1",
      {
        params: [queryParam, limitParam, offsetParam],
        queryParams: [
          { key: "limit", valueTemplate: "{limit}" },
          { key: "offset", valueTemplate: "{offset}" },
        ],
        bodyType: "json",
        bodyTemplate: JSON.stringify({ indices: ["identities"], query: { query: "{query}" }, sort: ["name"] }, null, 2),
        requiresConfirmation: false,
        mapping: {
          id: "id",
          name: "name",
          displayName: "displayName",
          email: "email",
          employeeNumber: "employeeNumber",
          lifecycleState: "attributes.cloudLifecycleState",
          profileId: "identityProfile.id",
          profileName: "identityProfile.name",
          modified: "modified",
          attributes: "attributes",
          accounts: "accounts",
          raw: ".",
        },
      }
    ),
  },
  {
    capability: {
      key: "isc.accounts.list",
      label: "ISC — Accounts",
      description: "Accounts with all their attributes, filtered (e.g. identityId eq \"…\"). Parameter: filters.",
      kind: "collection",
      contract: {
        fields: [
          f("id", "string", true),
          f("name"),
          f("nativeIdentity"),
          f("sourceId", "string", true),
          f("sourceName"),
          f("identityId"),
          f("disabled", "boolean"),
          f("attributes", "object"),
          f("raw", "object"),
        ],
      },
    },
    scope: "onDemand",
    required: false,
    usage: { fr: "Onglet Identités : comptes source et cible d'une identité, avec leurs attributs", en: "Identities tab: source and target accounts of an identity, with their attributes" },
    request: req("ISC - List accounts", "Accounts matching a filter, with their attributes (paginated).", "GET", "/accounts/v1", {
      params: [filtersParam],
      queryParams: [{ key: "filters", valueTemplate: "{filters}" }],
      pagination: paged,
      mapping: {
        id: "id",
        name: "name",
        nativeIdentity: "nativeIdentity",
        sourceId: "sourceId",
        sourceName: "sourceName",
        identityId: "identityId",
        disabled: "disabled",
        attributes: "attributes",
        raw: ".",
      },
    }),
  },
  {
    capability: {
      key: "isc.identities.synchronizeAttributes",
      label: "ISC — Synchronize identity attributes",
      description: "Starts attribute synchronization for one identity (all attributes configured for sync on its accounts). Parameter: identityId. Writes to the tenant.",
      kind: "item",
      contract: { fields: [f("id"), f("status"), f("raw", "object")] },
    },
    scope: "onDemand",
    required: false,
    usage: { fr: "Onglet Identités : synchronisation des attributs d'identités en écart (écrit dans le tenant, après confirmation)", en: "Identities tab: attribute synchronization of identities with drifts (writes to the tenant, after confirmation)" },
    request: req(
      "ISC - Synchronize identity attributes",
      "Attribute synchronization for a single identity (experimental API, once every 10 seconds per identity). Answers 202 with the sync job.",
      "POST",
      "/identities/v1/{identityId}/synchronize-attributes",
      {
        params: [{ key: "identityId", label: "Identity ID", type: "string" as const, required: true }],
        headers: [...json, { name: "X-SailPoint-Experimental", valueTemplate: "true" }],
        requiresConfirmation: true,
        mapping: { id: "id", status: "status", raw: "." },
      }
    ),
  },
  {
    capability: {
      key: "isc.identityProfiles.identityPreview",
      label: "ISC — Identity preview",
      description: "Computes the identity attributes of one identity with the given mappings, without saving anything. Parameter: body ({ identityId, identityAttributeConfig }).",
      kind: "item",
      contract: { fields: [f("raw", "object")] },
    },
    scope: "onDemand",
    required: false,
    usage: { fr: "Onglet Identités : « Vérifier avec ISC », valeurs calculées par ISC lui-même pour une identité (rien n'est enregistré)", en: "Identities tab: \"Verify with ISC\", values computed by ISC itself for one identity (nothing is saved)" },
    request: req(
      "ISC - Identity preview",
      "Non-persisted preview of an identity's attributes with the mappings sent (accountAttribute, reference and rule only). Needs the idn:identity-profile:manage scope.",
      "POST",
      "/identity-profiles/v1/identity-preview",
      {
        params: [{ key: "body", label: "Request body (JSON)", type: "json" as const, required: true }],
        bodyType: "json",
        bodyTemplate: "{body}",
        mapping: { raw: "." },
      }
    ),
  },
];
