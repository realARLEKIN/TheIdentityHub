import { ISC_COMPARATOR_PACK, type CatalogEntry } from "../comparator/packs";
import { f, paged, req } from "../visualizers/isc/starterPack";

export const SPECIFICATIONS_FOLDER = "Specifications";
export const MANAGED_CLIENTS_KEY = "isc.managedClients.list";
export const MANAGED_CLIENT_STATUS_KEY = "isc.managedClients.status";
/** Lus source par source pour les contrats d'interface, avec les access profiles. */
export const CONTRACT_KEYS = { correlation: "isc.sources.correlation", nativeChange: "isc.sources.nativeChangeDetection", accessProfiles: "isc.accessProfiles.search" } as const;
/** Notifications : ce que le client a changé, ce que SailPoint envoie sinon, les canaux et l'expéditeur. */
export const NOTIFICATION_KEYS = { templates: "isc.notificationTemplates.list", defaults: "isc.notificationTemplateDefaults.list", preferences: "isc.notificationPreferences.list", brandings: "isc.brandings.list" } as const;
/** Processus métier : ce que les gens lancent, et les réglages de la demande d'accès. */
export const PROCESS_KEYS = { launchers: "isc.launchers.list", forms: "isc.forms.list", accessProfiles: "isc.accessProfiles.list", groups: "isc.governanceGroups.list", config: "isc.accessRequestConfig.get", settings: "isc.accessRequestApprovals.get" } as const;
const TEMPLATE_FIELDS = ["key", "name", "description", "medium", "locale", "subject", "body", "from", "replyTo", "slackTemplate", "teamsTemplate", "inboxTemplate"];
const templates = (key: string, label: string, description: string, path: string, scope: string): CatalogEntry => ({
  capability: { key, label: `ISC — ${label}`, description, kind: "collection", contract: { fields: TEMPLATE_FIELDS.map((k) => f(k, k.endsWith("Template") ? "object" : "string")) } },
  request: req(`ISC - List ${label.toLowerCase()}`, `${description} Needs the ${scope} scope and an ORG_ADMIN owner.`, "GET", path, { pagination: paged, mapping: Object.fromEntries(TEMPLATE_FIELDS.map((k) => [k, k])) }),
});
const settings = (key: string, label: string, description: string, path: string, scope: string, fields: string[]): CatalogEntry => ({
  capability: { key, label: `ISC — ${label}`, description, kind: "item", contract: { fields: fields.map((k) => f(k, "object")) } },
  request: req(`ISC - Get ${label.toLowerCase()}`, `${description} Needs the ${scope} scope.`, "GET", path, { mapping: Object.fromEntries(fields.map((k) => [k, k])) }),
});
const sourceId = [{ key: "sourceId", label: "Source ID", type: "string" as const, required: true }];

/** Lus pour les événements de cycle de vie, avec la même définition que le comparateur. */
export const LIFECYCLE_KEYS = { states: "isc.lifecycleStates.list", roles: "isc.roles.list", workflows: "isc.workflows.list" } as const;

/**
 * Appels propres aux spécifications : les appliances virtuelles et leur état, et ce que les contrats
 * d'interface ajoutent (corrélation, changements natifs, access profiles), et les notifications. Les autres sont partagés avec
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
  templates(NOTIFICATION_KEYS.templates, "Changed notification templates", "Notification templates whose text was changed on the tenant.", "/notification-templates/v1", "idn:notification-templates:read"),
  templates(NOTIFICATION_KEYS.defaults, "Standard notification templates", "Notification templates as SailPoint delivers them.", "/notification-template-defaults/v1", "idn:notification-template-defaults:read"),
  {
    capability: {
      key: NOTIFICATION_KEYS.preferences,
      label: "ISC — Notification channels",
      description: "Channels of each notification (none: turned off), and who receives a copy.",
      kind: "collection",
      contract: { fields: [f("key"), f("mediums", "array"), f("ccList", "array"), f("bccList", "array")] },
    },
    request: req("ISC - List notification preferences", "Channels and copies of each notification (paginated). Needs the idn:notification-preferences:read scope and an ORG_ADMIN owner.", "GET", "/notification-preferences/v1", {
      pagination: paged,
      mapping: { key: "key", mediums: "mediums", ccList: "ccList", bccList: "bccList" },
    }),
  },
  {
    capability: {
      key: NOTIFICATION_KEYS.brandings,
      label: "ISC — Brandings",
      description: "Brandings of the tenant, with the address its emails are sent from.",
      kind: "collection",
      contract: { fields: [f("name"), f("emailFromAddress")] },
    },
    request: req("ISC - List brandings", "Brandings of the tenant. Needs the idn:branding:read scope and an ORG_ADMIN owner.", "GET", "/brandings/v1", { mapping: { name: "name", emailFromAddress: "emailFromAddress" } }),
  },
  settings(PROCESS_KEYS.config, "Access request settings", "Who can request for whom, how entitlements are approved, and whether a policy violation blocks a request.", "/access-request-config/v2", "idn:access-request-config:read", ["requestOnBehalfOfConfig", "entitlementRequestConfig", "sodConfig"]),
  settings(PROCESS_KEYS.settings, "Approval settings of access requests", "Reminders, escalation, time limit and fallback approver of access requests.", "/generic-approvals/v1/config/ACCESS_REQUEST_APPROVAL", "sp:generic-approval-config:read", ["reminderConfig", "escalationConfig", "timeoutConfig", "fallbackApprover"]),
  ...ISC_COMPARATOR_PACK.catalog.filter((e) => ([...Object.values(LIFECYCLE_KEYS), ...Object.values(PROCESS_KEYS)] as string[]).includes(e.capability.key)),
];
