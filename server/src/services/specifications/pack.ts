import { ISC_COMPARATOR_PACK, type CatalogEntry } from "../comparator/packs";
import { f, paged, req } from "../visualizers/isc/starterPack";

export const SPECIFICATIONS_FOLDER = "Specifications";
export const MANAGED_CLIENTS_KEY = "isc.managedClients.list";
export const MANAGED_CLIENT_STATUS_KEY = "isc.managedClients.status";
/** Lus source par source pour les contrats d'interface, avec les access profiles. */
export const CONTRACT_KEYS = { correlation: "isc.sources.correlation", nativeChange: "isc.sources.nativeChangeDetection", accessProfiles: "isc.accessProfiles.search" } as const;
const sourceId = [{ key: "sourceId", label: "Source ID", type: "string" as const, required: true }];

/** Lus pour les événements de cycle de vie, avec la même définition que le comparateur. */
export const LIFECYCLE_KEYS = { states: "isc.lifecycleStates.list", roles: "isc.roles.list", workflows: "isc.workflows.list" } as const;

/**
 * Appels propres aux spécifications : les appliances virtuelles et leur état, et ce que les contrats
 * d'interface ajoutent (corrélation, changements natifs, access profiles). Les autres sont partagés avec
 * le comparateur ; le reste (sources, profils, transforms) vient du chargement du modèle d'identité.
 *
 * Jamais de champ `raw` ici : chaque appliance porte un `secret` dans la réponse d'ISC. Les noms
 * de clusters viennent des sources : la liste des clusters refuse les jetons d'API client.
 */
export const SPECIFICATIONS_PACK: CatalogEntry[] = [
  {
    capability: {
      key: MANAGED_CLIENTS_KEY,
      label: "ISC — Virtual appliances",
      description: "Virtual appliances of the tenant: name, description, address and cluster. Never their secret.",
      kind: "collection",
      contract: { fields: [f("id"), f("name"), f("description"), f("clusterId"), f("ipAddress"), f("type")] },
    },
    request: req("ISC - List virtual appliances", "Virtual appliances of the tenant (paginated). Needs the idn:remote-client:read scope and an ORG_ADMIN owner.", "GET", "/managed-clients/v1", {
      pagination: paged,
      mapping: { id: "id", name: "name", description: "description", clusterId: "clusterId", ipAddress: "ipAddress", type: "type" },
    }),
  },
  {
    // `ipAddress` de la liste est l'adresse publique, souvent vide : l'adresse interne n'est que dans l'état.
    capability: {
      key: MANAGED_CLIENT_STATUS_KEY,
      label: "ISC — Virtual appliance address",
      description: "Internal address and host name a virtual appliance reports in its status.",
      kind: "item",
      contract: { fields: [f("internalIp"), f("hostname")] },
    },
    request: req("ISC - Virtual appliance status", "Internal IP address and host name of a virtual appliance. Needs the idn:managed-client-status:read scope.", "GET", "/managed-clients/v1/{id}/status", {
      queryParams: [{ key: "type", valueTemplate: "{type}" }],
      params: [
        { key: "id", label: "Virtual appliance ID", type: "string", required: true },
        { key: "type", label: "Type (VA, CCG…)", type: "string", required: true },
      ],
      mapping: { internalIp: "body.internal_ip", hostname: "body.hostname" },
    }),
  },
  {
    capability: {
      key: CONTRACT_KEYS.correlation,
      label: "ISC — Correlation of a source",
      description: "Attribute pairs that link an account of a source to an identity, in the order they are tried.",
      kind: "item",
      contract: { fields: [f("attributeAssignments", "array")] },
    },
    request: req("ISC - Get source correlation", "Correlation configuration of a source. Needs the idn:sources:read scope.", "GET", "/sources/v1/{sourceId}/correlation-config", {
      params: sourceId,
      mapping: { attributeAssignments: "attributeAssignments" },
    }),
  },
  {
    capability: {
      key: CONTRACT_KEYS.nativeChange,
      label: "ISC — Native change detection of a source",
      description: "Whether changes made directly in the system are detected, and which ones.",
      kind: "item",
      contract: { fields: [f("enabled", "boolean"), f("operations", "array")] },
    },
    request: req("ISC - Get native change detection", "Native change detection configuration of a source. Needs the idn:sources:read scope.", "GET", "/sources/v1/{sourceId}/native-change-detection-config", {
      params: sourceId,
      mapping: { enabled: "enabled", operations: "operations" },
    }),
  },
  {
    // La recherche donne les applications d'un access profile en lecture seule ; l'API des applications exige un droit d'écriture.
    capability: {
      key: CONTRACT_KEYS.accessProfiles,
      label: "ISC — Access profiles and their applications",
      description: "Access profiles of the tenant with their source, entitlements and applications, from the search index.",
      kind: "collection",
      contract: { fields: [f("id"), f("name"), f("enabled", "boolean"), f("source", "object"), f("entitlements", "array"), f("apps", "array")] },
    },
    request: req("ISC - Search access profiles", "Search API on the access profiles index (paginated). Read-only despite the POST. Needs the sp:search:read scope.", "POST", "/search/v1", {
      pagination: paged,
      bodyType: "json",
      bodyTemplate: JSON.stringify({ indices: ["accessprofiles"], query: { query: "*" }, sort: ["id"] }, null, 2),
      requiresConfirmation: false,
      mapping: { id: "id", name: "name", enabled: "enabled", source: "source", entitlements: "entitlements", apps: "apps" },
    }),
  },
  ...ISC_COMPARATOR_PACK.catalog.filter((e) => (Object.values(LIFECYCLE_KEYS) as string[]).includes(e.capability.key)),
];
