import { ISC_COMPARATOR_PACK, SAVIYNT_COMPARATOR_PACK, savList, type CatalogEntry } from "../comparator/packs";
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
/** Accès à la plateforme : connexion unique, règles de connexion, rôles. */
export const ACCESS_KEYS = { sso: "isc.serviceProvider.get", session: "isc.sessionConfig.get", lockout: "isc.lockoutConfig.get", network: "isc.networkConfig.get", profiles: "isc.authProfiles.list", profile: "isc.authProfiles.get", levels: "isc.userLevels.list", counts: "isc.userLevels.count" } as const;
/** Certifications et rapports : les modèles de campagne et les abonnements sont lus avec la définition des planifications. */
export const REVIEW_KEYS = { campaigns: "isc.campaignTemplates.list", subscriptions: "isc.scheduledSearches.list", searches: "isc.savedSearches.list", policies: "isc.sodPolicies.list", policySchedule: "isc.sodPolicies.schedule" } as const;
const SEARCH_FIELDS = ["id", "name", "description", "query", "indices", "columns"];
const POLICY_FIELDS = ["id", "name", "description", "state", "scheduled"];
const BRANDING_FIELDS = ["name", "productName", "standardLogoURL", "darkStandardLogoURL", "navigationColor", "darkNavigationColor", "actionButtonColor", "darkActionButtonColor", "activeLinkColor", "darkActiveLinkColor", "loginInformationalMessage", "emailFromAddress"];
const PROFILE_FIELDS = ["name", "type", "applicationName", "strongAuthLogin", "offNetwork", "untrustedGeography"];
const LEVEL_FIELDS = ["id", "legacyGroup", "name", "translatedName", "description", "rightSets", "custom", "status", "associatedIdentitiesCount", "identityCount"];
const experimental = [{ name: "Accept", valueTemplate: "application/json" }, { name: "X-SailPoint-Experimental", valueTemplate: "true" }];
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

/** Saviynt : les lectures du comparateur, plus les champs du formulaire de demande ; les planifications viennent de l'agenda. */
export const SAVIYNT_KEYS = { connections: "sav.connections.list", connection: "sav.connections.get", systems: "sav.securitySystems.list", endpoints: "sav.endpoints.list", technical: "sav.rules.technical.list", userUpdate: "sav.rules.userUpdate.list", dynamicAttributes: "sav.dynamicAttributes.list" } as const;
export const SAVIYNT_SPECIFICATIONS_PACK: CatalogEntry[] = [
  ...SAVIYNT_COMPARATOR_PACK.catalog.filter((c) => (Object.values(SAVIYNT_KEYS) as string[]).includes(c.capability.key)),
  savList(SAVIYNT_KEYS.dynamicAttributes, "Saviynt — Dynamic attributes", "Saviynt - List dynamic attributes", "GET", "/ECM/api/v5/fetchDynamicAttribute", "dynamicattributes", "attributename", "attributename", "Fields of the access request form, for every endpoint."),
];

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
      description: "Brandings of the tenant: name, logo, colours, sign-in message and the address its emails are sent from.",
      kind: "collection",
      contract: { fields: BRANDING_FIELDS.map((k) => f(k)) },
    },
    request: req("ISC - List brandings", "Brandings of the tenant. Needs the idn:branding:read scope and an ORG_ADMIN owner.", "GET", "/brandings/v1", { mapping: Object.fromEntries(BRANDING_FIELDS.map((k) => [k, k])) }),
  },
  settings(PROCESS_KEYS.config, "Access request settings", "Who can request for whom, how entitlements are approved, and whether a policy violation blocks a request.", "/access-request-config/v2", "idn:access-request-config:read", ["requestOnBehalfOfConfig", "entitlementRequestConfig", "sodConfig"]),
  settings(PROCESS_KEYS.settings, "Approval settings of access requests", "Reminders, escalation, time limit and fallback approver of access requests.", "/generic-approvals/v1/config/ACCESS_REQUEST_APPROVAL", "sp:generic-approval-config:read", ["reminderConfig", "escalationConfig", "timeoutConfig", "fallbackApprover"]),
  settings(ACCESS_KEYS.sso, "Single sign-on settings", "SAML settings of both sides: SailPoint ISC and the identity provider.", "/auth-org/v1/service-provider-config", "sp:auth-org:read", ["enabled", "bypassIdp", "samlConfigurationValid", "federationProtocolDetails"]),
  settings(ACCESS_KEYS.session, "Session settings", "How long a session lasts, in minutes.", "/auth-org/v1/session-config", "sp:auth-org:read", ["maxIdleTime", "maxSessionTime"]),
  settings(ACCESS_KEYS.lockout, "Lockout settings", "Wrong passwords allowed before an account is locked, and for how long.", "/auth-org/v1/lockout-config", "sp:auth-org:read", ["maximumAttempts", "lockoutDuration", "lockoutWindow"]),
  settings(ACCESS_KEYS.network, "Network settings", "Address ranges and countries people sign in from.", "/auth-org/v1/network-config", "sp:auth-org:read", ["range", "geolocation", "whitelisted"]),
  {
    capability: { key: ACCESS_KEYS.profiles, label: "ISC — Authentication profiles", description: "Identifiers of the authentication profiles.", kind: "collection", contract: { fields: [f("id")] } },
    request: req("ISC - List authentication profiles", "Authentication profiles of the tenant. Needs the sp:auth-profile:read scope.", "GET", "/auth-profiles/v1", { mapping: { id: "id" } }),
  },
  {
    capability: { key: ACCESS_KEYS.profile, label: "ISC — Authentication profile", description: "How the people of an authentication profile sign in, and from where.", kind: "item", contract: { fields: PROFILE_FIELDS.map((k) => f(k)) } },
    request: req("ISC - Get authentication profile", "Sign-in method and network rules of an authentication profile. Needs the sp:auth-profile:read scope.", "GET", "/auth-profiles/v1/{id}", {
      params: [{ key: "id", label: "Authentication profile ID", type: "string", required: true }],
      mapping: Object.fromEntries(PROFILE_FIELDS.map((k) => [k, k])),
    }),
  },
  {
    capability: { key: ACCESS_KEYS.levels, label: "ISC — User levels", description: "Platform roles, standard and custom, with their rights and the number of people who have them.", kind: "collection", contract: { fields: LEVEL_FIELDS.map((k) => f(k)) } },
    request: req("ISC - List user levels", "Platform roles of the tenant (paginated). Experimental in the Identity Security API: sent with X-SailPoint-Experimental. Only reads, but SailPoint documents it with the idn:user-level:manage scope and an ORG_ADMIN owner.", "GET", "/authorization/v1/custom-user-levels", {
      headers: experimental,
      pagination: { ...paged, pageSize: 50 },
      queryParams: [{ key: "detailLevel", valueTemplate: "FULL" }],
      mapping: Object.fromEntries(LEVEL_FIELDS.map((k) => [k, k])),
    }),
  },
  {
    capability: { key: ACCESS_KEYS.counts, label: "ISC — People per user level", description: "Number of people who have each platform role.", kind: "collection", contract: { fields: [f("id"), f("count", "number")] } },
    request: req("ISC - Count people per user level", "Number of people for up to 50 platform roles. Read-only despite the POST. Experimental: sent with X-SailPoint-Experimental. Needs the idn:user-level:read scope.", "POST", "/authorization/v1/user-levels/get-identity-count", {
      headers: experimental,
      bodyType: "json",
      bodyTemplate: "{ids}",
      params: [{ key: "ids", label: "User level IDs (JSON list)", type: "json", required: true }],
      requiresConfirmation: false,
      mapping: { id: "id", count: "count" },
    }),
  },
  {
    capability: { key: REVIEW_KEYS.searches, label: "ISC — Saved searches", description: "Saved searches with their query and the columns of their report.", kind: "collection", contract: { fields: SEARCH_FIELDS.map((k) => f(k, k === "indices" ? "array" : k === "columns" ? "object" : "string")) } },
    request: req("ISC - List saved searches", "Saved searches (paginated). SailPoint shows a saved search to its creator only. Needs the sp:saved-search:read scope.", "GET", "/saved-searches/v1", { pagination: paged, mapping: Object.fromEntries(SEARCH_FIELDS.map((k) => [k, k])) }),
  },
  {
    capability: { key: REVIEW_KEYS.policies, label: "ISC — Separation of duties policies", description: "Separation of duties policies, and whether each one sends a report.", kind: "collection", contract: { fields: POLICY_FIELDS.map((k) => f(k, k === "scheduled" ? "boolean" : "string")) } },
    request: req("ISC - List separation of duties policies", "Separation of duties policies (paginated). Needs the idn:sod-policy:read scope and an ORG_ADMIN owner.", "GET", "/sod-policies/v1", { pagination: { ...paged, pageSize: 50 }, mapping: Object.fromEntries(POLICY_FIELDS.map((k) => [k, k])) }),
  },
  {
    capability: { key: REVIEW_KEYS.policySchedule, label: "ISC — Report of a separation of duties policy", description: "When the violations of a policy are sent, and to whom.", kind: "item", contract: { fields: [f("schedule", "object"), f("recipients", "array"), f("emailEmptyResults", "boolean")] } },
    request: req("ISC - Get separation of duties policy schedule", "Schedule and recipients of a policy's violation report. Needs the idn:sod-policy:read scope.", "GET", "/sod-policies/v1/{id}/schedule", {
      params: [{ key: "id", label: "Policy ID", type: "string", required: true }],
      mapping: { schedule: "schedule", recipients: "recipients", emailEmptyResults: "emailEmptyResults" },
    }),
  },
  ...ISC_COMPARATOR_PACK.catalog.filter((e) => ([...Object.values(LIFECYCLE_KEYS), ...Object.values(PROCESS_KEYS)] as string[]).includes(e.capability.key)),
];
