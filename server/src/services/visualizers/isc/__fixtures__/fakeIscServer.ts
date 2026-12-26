import http from "node:http";
import { ACME as ACME_FIXTURE } from "./acme";
import { bigTenant } from "./big";

/**
 * Faux tenant ISC pour le développement : sert la fixture ACME sur http://127.0.0.1:4010
 * (`npm run dev:fake-isc`). Créer une Solution dont l'URL d'API est cette adresse, avec une
 * méthode d'authentification token_request sur /oauth/token (n'importe quels identifiants).
 * `FAKE_ISC_TENANT=big` sert un tenant synthétique de grande taille (80 sources, 400 transforms).
 */
const ACME = process.env.FAKE_ISC_TENANT === "big" ? bigTenant() : ACME_FIXTURE;
const LEGACY: Record<string, string> = {
  sources: "/v3/sources",
  "identity-profiles": "/v3/identity-profiles",
  "identity-attributes": "/v2024/identity-attributes",
  transforms: "/v3/transforms",
  "connector-rules": "/beta/connector-rules",
  "sp-config": "/beta/sp-config",
  search: "/v3/search",
  accounts: "/v3/accounts",
};
function legacyPath(p: string): string {
  const m = p.match(/^\/([a-z-]+)\/v1(\/.*)?$/);
  if (!m || !LEGACY[m[1]]) return p;
  const rest = m[2] ?? "";
  if (m[1] === "sources" && rest.endsWith("/attribute-sync-config")) return `/beta/sources${rest}`;
  return `${LEGACY[m[1]]}${rest}`;
}
const raw = (rows: Record<string, unknown>[]) => rows.map((r) => (r.raw as object) ?? r);

/*
 * Ressources du comparateur, en lecture ET écriture, en mémoire : rôles, access profiles, governance
 * groups, formulaires, launchers, états de cycle de vie. `FAKE_ISC_VARIANT=b` sert un second tenant
 * légèrement différent, pour comparer deux faux tenants (lancer chacun sur son port).
 */
type Obj = Record<string, unknown>;
const B = process.env.FAKE_ISC_VARIANT === "b";
const owner = { type: "IDENTITY", id: B ? "id-admin-b" : "id-admin", name: "admin" };
const v = (id: string) => (B ? `${id}-b` : id);
const identities: Obj[] = [{ id: owner.id, name: "admin" }, { id: v("id-jane"), name: "jane" }];
// Deux entitlements de même nom sur deux sources : départagés par la source.
const entitlements: Obj[] = [
  { id: v("e-ad"), name: "Domain Users", source: { type: "SOURCE", id: v("ad"), name: "Active Directory" } },
  { id: v("e-entra"), name: "Domain Users", source: { type: "SOURCE", id: v("entra"), name: "Microsoft Entra ID" } },
];
const adUsers = { type: "ACCESS_PROFILE", id: v("ap-1"), name: "AD Users" };
/* Processus : un workflow lancé depuis le Launchpad, avec formulaire et approbation, et un autre qu'un système externe appelle. */
const input = (key: string, elementType: string, label: string, required = false, extra: Obj = {}) => ({ id: key, key, elementType, config: { label, required, ...extra }, validations: required ? [{ validationType: "REQUIRED" }] : [] });
const nameForm: Obj = {
  id: v("form-name"), name: "Change my name", description: "New name of a person", owner, usedBy: [], formConditions: [],
  formElements: [{ id: "s", elementType: "SECTION", config: { label: "New name", formElements: [input("firstName", "TEXT", "New first name"), input("lastName", "TEXT", "New last name", true), input("reason", "SELECT", "Reason", true, { dataSource: { dataSourceType: "STATIC", config: { options: ["Marriage", "Divorce", "Correction"].map((label) => ({ label, value: label.toLowerCase() })) } } }), input("date", "DATE", "From which date", true)] } }],
};
const processWorkflows: Obj[] = [
  {
    id: v("wf-name"), name: "Name change", description: "A person asks for a new name.", enabled: true, owner,
    trigger: { type: "EVENT", attributes: { id: "idn:interactive-process-launched" } },
    definition: {
      start: "Interactive Form",
      steps: {
        "Interactive Form": { actionId: "sp:interactive-form", type: "action", attributes: { formDefinitionId: v("form-name"), "interactiveProcessId.$": "$.trigger.interactiveProcessId", "ownerId.$": "$.trigger.launchedBy.id", title: "Change my name" }, nextStep: "Get Identity" },
        "Get Identity": { actionId: "sp:get-identity", type: "action", attributes: { "id.$": "$.trigger.launchedBy.id" }, nextStep: "Compare Strings" },
        "Compare Strings": { actionId: "sp:compare-strings", type: "choice", choiceList: [{ comparator: "StringEquals", "variableA.$": "$.interactiveForm.formData.reason", variableB: "correction", nextStep: "HTTP Request" }], defaultStep: "Generic Approval Policy" },
        "Generic Approval Policy": { actionId: "sp:generic-approval-policy", type: "action", displayName: "HR approves the name", attributes: {}, nextStep: "HTTP Request" },
        "HTTP Request": { actionId: "sp:http", type: "action", displayName: "Change the name in HR", attributes: { method: "patch", url: "https://hr.acme.example/people", requestHeaders: { Authorization: "Bearer demo-token-1" } }, nextStep: "Send Email" },
        "Send Email": { actionId: "sp:send-email", type: "action", attributes: { "recipientEmailList.$": "$.getIdentity.attributes.email", subject: "Your name has changed", body: "<p>Hello {{$.getIdentity.attributes.firstname}}, your new name is in use.</p>" }, nextStep: "End" },
        End: { type: "success" },
      },
    },
  },
  {
    id: v("wf-extend"), name: "Extend a contractor", description: "", enabled: B, owner,
    trigger: { type: "EXTERNAL", attributes: { clientId: "client", url: "https://acme.example/beta/workflows/execute/external/wf-extend" } },
    definition: {
      start: "Compare Timestamps",
      steps: {
        "Compare Timestamps": { actionId: "sp:compare-timestamps", type: "choice", choiceList: [{ comparator: "TimestampGreaterThan", "variableA.$": "$.trigger.newEndDate", variableB: "2027-01-01T00:00:00Z", nextStep: "Send Email" }], defaultStep: "Form" },
        Form: { actionId: "sp:forms", type: "action", displayName: "Security checks the extension", attributes: { formDefinitionId: "form-gone", recipient: "0123456789abcdef0123456789abcdef", deadline: "7d" }, nextStep: "HTTP Request" },
        "HTTP Request": { actionId: "sp:http", type: "action", displayName: "Change the end date", attributes: { method: "patch", url: "https://contractors.acme.example/api" }, nextStep: "End" },
        "Send Email": { actionId: "sp:send-email", type: "action", displayName: "Refuse", attributes: { "recipientEmailList.$": "$.trigger.manager.email", subject: "Extension refused", body: "<p>Too long.</p>" }, nextStep: "End" },
        End: { type: "success" },
      },
    },
  },
];
const accessRequestConfig = { requestOnBehalfOfConfig: { allowRequestOnBehalfOfAnyoneByAnyone: false, allowRequestOnBehalfOfEmployeeByManager: true }, entitlementRequestConfig: { allowEntitlementRequest: false }, sodConfig: { blockRequestOnISCViolations: true } };
const approvalConfig = { reminderConfig: { enabled: true, daysUntilFirstReminder: 3, reminderCronSchedule: "0 9 * * *", maxReminders: 2 }, escalationConfig: { enabled: false }, timeoutConfig: { enabled: true, daysUntilTimeout: 30, timeoutResult: "EXPIRED" }, fallbackApprover: null };
// Accès à la plateforme : SSO avec Entra ID, un profil qui s'en passe, trois rôles donnés et un rôle sans personne.
const serviceProvider = { enabled: !B, bypassIdp: false, samlConfigurationValid: true, federationProtocolDetails: [
  { role: "SAML_IDP", entityId: "https://sts.windows.net/acme-tenant-id/", cert: "MIIDfakeCertificate", certificateName: "CN=acme", certificateExpirationDate: "Sun Mar 14 09:00:00 GMT 2027", loginUrlPost: "https://login.microsoftonline.com/acme-tenant-id/saml2", loginUrlRedirect: "https://login.microsoftonline.com/acme-tenant-id/saml2", binding: "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST", nameId: "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress", mappingAttribute: "email", jitConfiguration: { enabled: false } },
  { role: "SAML_SP", entityId: "https://acme.identitynow.com/sp", alias: "acme-sp", callbackUrl: "https://acme.login.sailpoint.com/saml/SSO/alias/acme-sp" },
] };
const authProfiles: Obj[] = [
  { id: "auth-emp", name: "Employees", type: "NON_PTA", strongAuthLogin: false, offNetwork: false, untrustedGeography: false, applicationName: null },
  { id: "auth-ext", name: "Contractors", type: "PTA", strongAuthLogin: true, offNetwork: true, untrustedGeography: false, applicationName: "Active Directory" },
];
const userLevels = [
  { id: "ORG_ADMIN", legacyGroup: "ORG_ADMIN", name: "Admin", description: null, custom: false, status: "ACTIVE", owner, rightSets: [], associatedIdentitiesCount: 7 },
  { id: "HELPDESK", legacyGroup: "HELPDESK", name: "Helpdesk", description: null, custom: false, status: "ACTIVE", owner, rightSets: [], associatedIdentitiesCount: null },
  { id: "CERT_ADMIN", legacyGroup: "CERT_ADMIN", name: "Cert Admin", description: null, custom: false, status: "ACTIVE", owner, rightSets: [], associatedIdentitiesCount: 0 },
  { id: "level-audit", legacyGroup: null, name: "Auditor", description: "See identities and reports", custom: true, status: "ACTIVE", owner, rightSets: [{ id: "r1", name: "Identities, read only", parentId: null }], associatedIdentitiesCount: 3 },
];
let seq = 0;
const store: Record<string, Obj[]> = {
  roles: [
    ...Array.from({ length: 60 }, (_, i) => ({ id: `role-${i}`, name: `Role ${String(i).padStart(2, "0")}`, description: B && i === 3 ? "Changed on B" : `Role number ${i}`, owner, enabled: true, created: "2026-01-01" })).filter((r) => !(B && r.name === "Role 59")),
    // Références : access profile et entitlement (ids propres à chaque tenant) ; sur B, autre propriétaire.
    { id: v("role-ref"), name: "AD access", owner: B ? { type: "IDENTITY", id: v("id-jane"), name: "jane" } : owner, accessProfiles: [adUsers], entitlements: B ? [] : [{ type: "ENTITLEMENT", id: "e-entra", name: "Domain Users" }], enabled: true },
    ...(B ? [] : [{ id: "role-orphan", name: "Needs missing AP", owner, accessProfiles: [{ type: "ACCESS_PROFILE", id: "ap-zz", name: "Only on A" }], enabled: true }]),
  ],
  "access-profiles": [
    { id: v("ap-1"), name: "AD Users", description: B ? "Basic AD access (B)" : "Basic AD access", owner, source: { type: "SOURCE", id: v("ad"), name: "Active Directory" }, entitlements: [{ type: "ENTITLEMENT", id: v("e-ad"), name: "Domain Users" }], enabled: true, requestable: true, accessRequestConfig: { commentsRequired: true, approvalSchemes: [{ approverType: "MANAGER", approverId: null }, { approverType: "GOVERNANCE_GROUP", approverId: "wg-1" }] } },
    ...(B ? [] : [{ id: "ap-zz", name: "Only on A", owner, source: { type: "SOURCE", id: "ad", name: "Active Directory" }, entitlements: [], enabled: true, requestable: true, accessRequestConfig: { approvalSchemes: [{ approverType: "MANAGER", approverId: null }] } }]),
  ],
  workgroups: [{ id: "wg-1", name: "IAM Admins", description: "Governance group", owner, memberCount: B ? 4 : 2, connectionCount: 0 }],
  "form-definitions": [{ id: "form-1", name: "Onboarding form", description: "Collects data", owner, formElements: [{ key: "a", elementType: "TEXT" }], usedBy: [] }, nameForm],
  workflows: [...processWorkflows, { id: v("wf-0"), name: "Joiner email", description: "Sends a welcome email", enabled: !B, owner, definition: { start: "Send Email", steps: {} }, trigger: { type: "EVENT", attributes: { id: "idn:identity-created" } } }],
  launchers: Array.from({ length: 3 }, (_, i) => ({ id: `l-${i}`, name: `Launcher ${i}`, description: "Runs a workflow", type: "INTERACTIVE_PROCESS", disabled: B && i === 1, reference: { type: "WORKFLOW", id: v(i ? "wf-0" : "wf-name") }, config: "{}" })),
};
// Notifications : un texte changé en deux langues, un inchangé, une notification coupée, une copie.
const template = (key: string, name: string, description: string, subject: string, body: string, locale = "en") => ({ id: `${key}-${locale}`, key, name, description, medium: "EMAIL", locale, subject, body, from: "$__global.emailFromAddress", replyTo: "$__global.emailFromAddress", slackTemplate: null, teamsTemplate: null, inboxTemplate: null });
const REVIEWER = "Sent to each access reviewer who needs to review an access request.";
const notificationDefaults = [
  template("access_request_reviewer", "Access Request Reviewer", REVIEWER, "Access Request Review", "<p>Hello $__recipient.name</p>"),
  template("access_request_reviewer", "Access Request Reviewer", REVIEWER, "Revue", "<p>Bonjour</p>", "fr"),
  template("cloud_manual_work_item_summary", "Task Manager Subscription", "Daily digest - sent if number of outstanding tasks for task owner > 0", "You have $numberOfPendingTasks tasks", "Please go to the task manager"),
  template("password_changed", "Password Changed", "Sent when a password has been updated.", "Password changed", "<p>Done</p>"),
  template("certification_due", "Certification Due", "Sent to certification reviewers every seven days.", "Due", "<p>Due</p>"),
];
const notificationTemplates = B ? [] : [
  template("access_request_reviewer", "Access Request Reviewer", REVIEWER, "$requester.name asks for access", "<style>p{color:red}</style><p>Hello $__recipient.name,</p><p>$requester.name asks for:</p><ul>#foreach($item in $requestedItems)<li>$item.name</li>#end</ul><p>Please answer within 5 days: <a href=\"${approvalUrl}\">open the request</a></p>"),
  template("access_request_reviewer", "Access Request Reviewer", REVIEWER, "$requester.name demande un accès", "<p>Bonjour $__recipient.name,</p><p>Merci de r&eacute;pondre sous 5 jours&nbsp;: <a href='${approvalUrl}'>ouvrir la demande</a></p>", "fr"),
  template("password_changed", "Password Changed", "Sent when a password has been updated.", "Password changed", "<p>Done</p>"),
];
const notificationPreferences = [
  { key: "access_request_reviewer", mediums: ["EMAIL", "TEAMS"], ccList: null, bccList: null },
  { key: "cloud_manual_work_item_summary", mediums: B ? ["EMAIL"] : [], ccList: null, bccList: null },
  { key: "certification_due", mediums: ["EMAIL"], ccList: [{ type: "STATIC_EMAIL", email: "audit@acme.example" }], bccList: [] },
];
// Certifications et rapports : une campagne planifiée, une sans date ; un rapport actif, un coupé, une recherche sans abonné.
const selector = (...values: string[]) => ({ type: "LIST", values, interval: null });
const jane = { type: "IDENTITY", id: v("id-jane"), name: "jane" };
const campaignTemplates: Obj[] = B ? [] : [
  { id: "ct-mgr", name: "Manager review", description: "Managers review their team", ownerRef: { ...owner, email: "admin@acme.example" }, scheduled: true, deadlineDuration: "P30D", campaign: { type: "MANAGER", filter: { type: "CAMPAIGN_FILTER", id: "f-1", name: "Active people" }, correlatedStatus: "CORRELATED", emailNotificationEnabled: true, autoRevokeAllowed: false, mandatoryCommentRequirement: "REVOKE_ONLY_DECISIONS", sunsetCommentsRequired: true } },
  { id: "ct-priv", name: "Privileged access", description: "", ownerRef: owner, scheduled: false, deadlineDuration: "P2W", campaign: { type: "SEARCH", searchCampaignInfo: { type: "ACCESS", description: null, query: "privileged:true", reviewer: { type: "GOVERNANCE_GROUP", id: "wg-1", name: "IAM Admins" }, accessConstraints: [] }, emailNotificationEnabled: false, autoRevokeAllowed: true, mandatoryCommentRequirement: "ALL_DECISIONS" } },
];
const savedSearches: Obj[] = B ? [] : [
  { id: "ss-1", name: "Leavers with active accounts", description: "Who left and can still sign in?", owner, public: false, indices: ["identities"], query: "attributes.cloudLifecycleState:inactive", columns: { identity: [{ field: "displayName", header: "Name" }, { field: "manager.name", header: "Manager" }] } },
  { id: "ss-2", name: "Access by department", description: null, owner, public: false, indices: ["identities"], query: "*", columns: {} },
];
const scheduledSearches: Obj[] = B ? [] : [
  { id: "sub-1", name: null, savedSearchId: "ss-1", enabled: true, schedule: { type: "WEEKLY", days: selector("MON"), hours: selector("7"), timeZoneId: "Europe/Paris" }, recipients: [{ ...owner }, jane], emailEmptyResults: false, displayQueryDetails: true, owner },
  { id: "sub-2", name: "Failed changes", savedSearchId: "ss-gone", enabled: false, schedule: { type: "DAILY", hours: selector("8"), timeZoneId: "Europe/Paris" }, recipients: [jane], emailEmptyResults: true, displayQueryDetails: false, owner },
];
const sodPolicies: Obj[] = B ? [] : [
  { id: "sod-1", name: "Suppliers and payments", description: "Who can create a supplier and pay it?", state: "ENFORCED", scheduled: true, type: "CONFLICTING_ACCESS_BASED", ownerRef: owner },
  { id: "sod-2", name: "Payroll", description: null, state: "ENFORCED", scheduled: false, type: "GENERAL", ownerRef: owner },
];
const lifecycle: Record<string, Obj[]> = {
  "ip-emp": [
    { id: "ls-1", name: "Active", technicalName: "active", enabled: true, identityCount: 10, accessProfileIds: [] },
    ...(B ? [] : [{ id: "ls-2", name: "Inactive", technicalName: "inactive", enabled: true, identityCount: 1, accessProfileIds: ["ap-1"], accountActions: [{ action: "DISABLE", sourceIds: ["ad"] }], description: "Leavers" }]),
  ],
};
function applyPatch(o: Obj, ops: { op: string; path: string; value?: unknown }[]) {
  for (const op of ops) {
    const keys = op.path.split("/").slice(1);
    let cur: Obj = o;
    for (const k of keys.slice(0, -1)) cur = (cur[k] ??= {}) as Obj;
    const last = keys[keys.length - 1];
    if (op.op === "remove") delete cur[last];
    else cur[last] = op.value;
  }
}
async function bodyOf(req: http.IncomingMessage): Promise<unknown> {
  let b = "";
  for await (const c of req) b += c;
  return b ? JSON.parse(b) : null;
}
/** Collection et objet : GET (pages), POST, PATCH (JSON Patch), PUT, DELETE. Renvoie false si le chemin n'est pas une ressource connue. */
async function resource(req: http.IncomingMessage, u: URL, send: (code: number, obj: unknown) => void): Promise<boolean> {
  let m = u.pathname.match(/^\/identity-profiles\/v1\/([^/]+)\/lifecycle-states(?:\/([^/]+))?$/);
  let list: Obj[] | undefined;
  let id: string | undefined;
  let name = "";
  if (m) {
    list = lifecycle[m[1]] ??= [];
    id = m[2];
    name = "lifecycle-states";
  } else if ((m = u.pathname.match(/^\/(roles|access-profiles|workgroups|form-definitions|launchers|workflows)\/v1(?:\/([^/]+))?$/))) {
    list = store[m[1]];
    id = m[2];
    name = m[1];
  }
  if (!list) {
    const look = u.pathname.match(/^\/(identities|entitlements)\/v1(?:\/([^/]+))?$/);
    if (!look) return false;
    const pool = look[1] === "identities" ? identities : entitlements;
    if (look[2]) {
      const o = pool.find((x) => x.id === look[2]);
      send(o ? 200 : 404, o ?? { error: look[2] });
      return true;
    }
    const f = (u.searchParams.get("filters") ?? "").match(/^name eq "((?:[^"\\]|\\.)*)"$/);
    send(200, f ? pool.filter((x) => x.name === f[1].replace(/\\(.)/g, "$1")) : pool);
    return true;
  }
  const method = req.method ?? "GET";
  if (!id && method === "GET") {
    if (name === "launchers") {
      const lim = Math.min(+(u.searchParams.get("limit") || 10), 100), off = +(u.searchParams.get("next") || 0);
      const items = list.slice(off, off + lim);
      send(200, { items, ...(off + lim < list.length ? { next: String(off + lim) } : {}) });
      return true;
    }
    const max = name === "roles" ? 50 : 250;
    const off = +(u.searchParams.get("offset") || 0), lim = Math.min(+(u.searchParams.get("limit") || max), max);
    const page = list.slice(off, off + lim);
    send(200, name === "form-definitions" ? { count: list.length, results: page } : page);
    return true;
  }
  if (!id && method === "POST") {
    const o = { ...((await bodyOf(req)) as Obj), id: `new-${++seq}` };
    list.push(o);
    send(201, o);
    return true;
  }
  const i = list.findIndex((o) => o.id === id);
  if (i < 0) {
    send(404, { error: `${name}/${id}` });
    return true;
  }
  if (method === "GET") send(200, list[i]);
  else if (method === "PATCH") {
    applyPatch(list[i], (await bodyOf(req)) as { op: string; path: string; value?: unknown }[]);
    send(200, list[i]);
  } else if (method === "PUT") {
    list[i] = { ...((await bodyOf(req)) as Obj), id };
    send(200, list[i]);
  } else if (method === "DELETE") {
    list.splice(i, 1);
    send(name === "lifecycle-states" ? 202 : 204, {});
  }
  return true;
}
// Tenant B : mêmes sources, ids différents (comme deux tenants réels), pour éprouver les références par nom.
// Connexions, avec les faux identifiants que contient un vrai tenant : la lecture d'une spécification ne doit rien en sortir.
const CONNECTIONS: Record<string, Obj> = {
  wd: { url: "https://svc:Hunter2@acme.workday.example/ccx/service", password: "Hunter2" },
  ad: { domainSettings: [{ domainDN: "DC=acme,DC=example", user: "ACME\\svc-isc", password: "Hunter2", port: "636", useSSL: true, servers: ["dc01.acme.example", "10.20.1.10"] }], IQServiceHost: "iqs01.acme.example", IQServicePort: "5051", useTLSForIQService: true, IQServicePassword: "Hunter2" },
  snow: { url: "https://acme.service-now.example", client_secret: "Hunter2" },
};
// Un connecteur Web Services, avec des secrets écrits en dur là où un vrai tenant en a parfois.
const WEB_SERVICES: Obj = {
  id: "badge", name: "Badge system", type: "Web Services", description: "Opens the doors of the offices", authoritative: false, deleteThreshold: 10, owner: { type: "IDENTITY", id: owner.id, name: "Marc Lenoir" },
  features: ["PROVISIONING", "ENABLE", "DISCOVER_SCHEMA"], beforeProvisioningRule: { type: "RULE", id: "r-1", name: "Badge zones" },
  connectorAttributes: {
    genericWebServiceBaseUrl: "https://badges.acme.example/api/v2", authenticationMethod: "OAuth2Login", grant_type: "CLIENT_CREDENTIALS", token_url: "https://badges.acme.example/oauth/token", timeoutInSeconds: "60",
    client_id: "Hunter2-id", client_secret: "Hunter2", accesstoken: "Hunter2", oauth_request_parameters: { audience: "Hunter2" }, enableHasMore: false, encrypted: "accesstoken,refresh_token,client_secret",
    connectionParameters: [
      { sequenceNumberForEndpoint: "2", uniqueNameForEndPoint: "Account Aggregation", operationType: "Account Aggregation", httpMethodType: "GET", contextUrl: "/holders?limit=100&offset=$offset$&api_key=Hunter2", header: { Accept: "application/json", Authorization: "Bearer $application.accesstoken$" }, body: { bodyFormat: "raw", jsonBody: null, bodyFormData: null }, resMappingObj: { holderId: "id", email: "contact.email", zones: "zones[*].code" }, rootPath: "$.holders[*]", paginationSteps: "$offset$ = $offset$ + $limit$", pagingInitialOffset: 0, pagingSize: 100, responseCode: ["200"] },
      { sequenceNumberForEndpoint: "1", uniqueNameForEndPoint: "Test Connection", operationType: "Test Connection", httpMethodType: "GET", contextUrl: "/health", header: null, body: { bodyFormat: "raw", jsonBody: null, bodyFormData: null }, resMappingObj: null, rootPath: null, paginationSteps: null, pagingInitialOffset: 0, pagingSize: 50, responseCode: [null], curlEnabled: false },
      { sequenceNumberForEndpoint: "3", uniqueNameForEndPoint: "Create Account", operationType: "Create Account", httpMethodType: "POST", contextUrl: "/holders", header: { "Content-Type": "application/json", "X-Site": "Hunter2" }, body: { bodyFormat: "raw", jsonBody: '{"email":"$plan.email$","staffNumber":"$plan.employeeNumber$","active":$plan.active$,"site":"PARIS","login":{"password":"Hunter2"}}', bodyFormData: null }, resMappingObj: { holderId: "id" }, rootPath: "$", responseCode: ["201"] },
    ],
  },
};
const BADGE_SCHEMA = [{ id: "s-b", name: "account", nativeObjectType: "User", identityAttribute: "holderId", displayAttribute: "email", attributes: [{ name: "holderId", type: "STRING" }, { name: "email", type: "STRING" }, { name: "employeeNumber", type: "STRING" }, { name: "zones", type: "STRING", isMulti: true, isEntitlement: true, schema: { type: "CONNECTOR_SCHEMA", id: "s-z", name: "zone" } }] }];
const BADGE_POLICY = [{ name: "Account", usageType: "CREATE", fields: [
  { name: "email", type: "string", isRequired: true, transform: { type: "identityAttribute", attributes: { name: "email" } } },
  { name: "site", type: "string", isRequired: false, transform: { type: "static", attributes: { value: "PARIS" } } },
  { name: "password", type: "secret", isRequired: true, transform: { type: "static", attributes: { value: "Hunter2" } } },
] }];
const correlationOf: Record<string, Obj> = {
  ad: { attributeAssignments: [{ property: "uid", value: "sAMAccountName", operation: "EQ", complex: false, ignoreCase: true, matchMode: null, filterString: null }, { property: "email", value: "mail", operation: "EQ", complex: false, ignoreCase: false, matchMode: null, filterString: null }] },
  badge: { attributeAssignments: [{ property: "email", value: "email", operation: "EQ", complex: false, ignoreCase: true, matchMode: null, filterString: null }] },
};
const CLUSTER = { type: "CLUSTER", id: "cl-1", name: "acme-prod" };
const appliances = ["VA-2c909649a251064b01a251149d8e0000", "VA-2c909649a251064b01a251149d8e0001"].map((name, i) => ({ id: `va-${i}`, name, description: i ? "" : "Paris appliance", clusterId: CLUSTER.id, ipAddress: null, type: "VA", secret: "Hunter2" }));
const sources = [...raw(ACME.sources), WEB_SERVICES].map((s) => {
  const src = { ...(s as Obj), cluster: CLUSTER, connectorAttributes: (s as Obj).connectorAttributes ?? CONNECTIONS[String((s as Obj).id)] ?? {} };
  return B ? { ...src, id: `${(s as Obj).id}-b` } : src;
});
const sid = (id: string) => id.replace(/-b$/, "");
let polls = 0;
/** Un rectangle orange de 160 × 40 pixels. */
const LOGO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAKAAAAAoCAIAAAD2TmbPAAAAWUlEQVR42u3RAQ0AAAjDsOvAKmaRgg5IkylYM116XCwALMACLMACLMACDFiABViABViABRiwAAuwAAuwAAuwAAMWYAEWYAEWYAEGLMACLMACLMACDFiAdbMF3yVvHdvXZk4AAAAASUVORK5CYII=", "base64");
/** Marques : bouton trop clair pour du texte blanc et mode sombre incomplet, puis une marque de filiale. */
const brandings = (origin: string) => [
  { name: "renewables", productName: "Renewables Access", standardLogoURL: `${origin}/logos/renewables.png`, darkStandardLogoURL: `${origin}/logos/renewables-dark.png`, navigationColor: "1F5B3A", darkNavigationColor: "12331F", actionButtonColor: "2E7D4F", darkActionButtonColor: "2E7D4F", activeLinkColor: "1F6B8A", darkActiveLinkColor: "8CC9E0", loginInformationalMessage: null, emailFromAddress: "access@renewables.example" },
  { name: "default", productName: "Acme Access", standardLogoURL: `${origin}/logos/acme.png?signature=hidden`, darkStandardLogoURL: null, navigationColor: "0B3B47", darkNavigationColor: "06242C", actionButtonColor: "E07B1A", darkActionButtonColor: null, activeLinkColor: "0B6E7F", darkActiveLinkColor: "7CC7D4", loginInformationalMessage: "<p>Need help? Call the service desk.</p>", emailFromAddress: "identity@acme.example" },
];

http.createServer(async (req, res) => {
  const u = new URL(req.url!, "http://x");
  const reply = (code: number, obj: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(code === 204 ? undefined : JSON.stringify(obj)); };
  if (await resource(req, u, reply)) return;
  // Chemins de l'« Identity Security API » (`/sources/v1`, `/sp-config/v1/export`…) ramenés aux
  // anciens (`/v3/sources`, `/beta/sp-config/export`…) : le faux tenant sert les deux.
  u.pathname = legacyPath(u.pathname);
  const send = (code: number, obj: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
  if (u.pathname === "/oauth/token") return send(200, { access_token: "tok", expires_in: 600 });
  const page = (all: unknown[]) => { const off = +(u.searchParams.get("offset") || 0), lim = +(u.searchParams.get("limit") || 1000); return send(200, all.slice(off, off + lim)); };
  if (u.pathname === "/v3/sources") return page(sources);
  if (u.pathname === "/managed-clients/v1") return page(appliances);
  const va = appliances.findIndex((x) => u.pathname === `/managed-clients/v1/${x.id}/status`);
  if (va >= 0) return send(200, { type: "VA", status: "NORMAL", timestamp: "2026-01-01T00:00:00Z", body: { hostname: `va-0${va + 1}`, internal_ip: `10.20.4.1${va + 1}` } });
  if (u.pathname === "/notification-templates/v1") return page(notificationTemplates);
  if (u.pathname === "/notification-template-defaults/v1") return page(notificationDefaults);
  if (u.pathname === "/notification-preferences/v1") return page(notificationPreferences);
  if (u.pathname === "/access-request-config/v2") return send(200, accessRequestConfig);
  if (u.pathname === "/generic-approvals/v1/config/ACCESS_REQUEST_APPROVAL") return send(200, approvalConfig);
  if (u.pathname === "/auth-org/v1/service-provider-config") return send(200, serviceProvider);
  if (u.pathname === "/auth-org/v1/session-config") return send(200, { maxIdleTime: 30, rememberMe: false, maxSessionTime: 720 });
  if (u.pathname === "/auth-org/v1/lockout-config") return send(200, { maximumAttempts: 5, lockoutDuration: 15, lockoutWindow: 5 });
  if (u.pathname === "/auth-org/v1/network-config") return send(200, { range: ["203.0.113.0/24", "198.51.100.0/24"], geolocation: null, whitelisted: false });
  if (u.pathname === "/auth-profiles/v1") return send(200, authProfiles.map(({ id }) => ({ tenant: "acme", id })));
  const profile = authProfiles.find((x) => u.pathname === `/auth-profiles/v1/${x.id}`);
  if (profile) return send(200, { ...profile, id: undefined });
  if (u.pathname.startsWith("/authorization/v1/") && req.headers["x-sailpoint-experimental"] !== "true") return send(400, { detailCode: "400.0 Experimental header required" });
  if (u.pathname === "/authorization/v1/custom-user-levels") return page(userLevels);
  if (u.pathname === "/authorization/v1/user-levels/get-identity-count" && req.method === "POST") return send(200, ((await bodyOf(req)) as unknown as string[]).map((id) => ({ id, count: id === "HELPDESK" ? 12 : 0 })));
  if (u.pathname === "/campaign-templates/v1") return page(campaignTemplates);
  if (u.pathname === "/campaign-templates/v1/ct-mgr/schedule") return send(200, { type: "ANNUALLY", months: selector("4", "10"), days: selector("1"), hours: selector("6"), timeZoneId: "Europe/Paris" });
  if (u.pathname === "/saved-searches/v1") return page(savedSearches);
  if (u.pathname === "/scheduled-searches/v1") return page(scheduledSearches);
  if (u.pathname === "/sod-policies/v1") return page(sodPolicies);
  if (u.pathname === "/sod-policies/v1/sod-1/schedule") return send(200, { name: "SCH-1", schedule: { type: "WEEKLY", days: selector("FRI"), hours: selector("18"), timeZoneId: "Europe/Paris" }, recipients: [{ type: "IDENTITY", id: jane.id, name: null }], emailEmptyResults: false });
  if (u.pathname === "/brandings/v1") return send(200, brandings(`http://${req.headers.host}`));
  if (u.pathname.startsWith("/logos/")) return void res.writeHead(200, { "content-type": "image/png" }).end(LOGO);
  if (u.pathname === "/v3/identity-profiles") return page(raw(ACME.identityProfiles));
  if (u.pathname === "/v2024/identity-attributes") return send(200, raw(ACME.identityAttributes));
  if (u.pathname === "/v3/transforms") return page(raw(ACME.transforms));
  if (u.pathname === "/beta/connector-rules") return send(200, []);
  // Export SP-Config : « en cours » au premier suivi, « terminé » ensuite.
  if (u.pathname === "/beta/sp-config/export" && req.method === "POST") {
    polls = 0;
    return send(202, { jobId: "job-1", status: "NOT_STARTED", type: "EXPORT" });
  }
  if (u.pathname === "/beta/sp-config/export/job-1") return send(200, { jobId: "job-1", status: polls++ === 0 ? "IN_PROGRESS" : "COMPLETE" });
  if (u.pathname === "/beta/sp-config/export/job-1/download") {
    return send(200, {
      version: 1,
      objects: (ACME.rules ?? []).map((r) => ({ version: 1, self: { type: "RULE", name: r.name }, object: { name: r.name, type: r.type, sourceCode: { version: "1.0", script: r.script } } })),
    });
  }
  let m;
  // Seul l'index des access profiles est servi : la recherche d'identités reste absente, comme avant.
  if (u.pathname === "/v3/search" && JSON.stringify(((await bodyOf(req)) as Obj)?.indices) === '["accessprofiles"]') return page([...store["access-profiles"].map((x) => ({ ...x, apps: x.id === v("ap-1") ? [{ id: "app-1", name: "Office tools" }] : [] })), { id: "ap-badge", name: "Office access, Paris", enabled: true, source: { id: v("badge"), name: "Badge system" }, entitlements: [{ name: "Zone HQ-A" }, { name: "Zone HQ-B" }], apps: [{ id: "app-2", name: "Offices" }] }]);
  if ((m = u.pathname.match(/^\/v3\/sources\/([^/]+)\/correlation-config$/))) return send(200, correlationOf[sid(m[1])] ?? { attributeAssignments: [] });
  if ((m = u.pathname.match(/^\/v3\/sources\/([^/]+)\/native-change-detection-config$/))) return send(200, { enabled: sid(m[1]) === "ad", operations: sid(m[1]) === "ad" ? ["ACCOUNT_UPDATED", "ACCOUNT_CREATED"] : [] });
  if (/^\/v3\/sources\/badge(-b)?\/schemas$/.test(u.pathname)) return send(200, BADGE_SCHEMA);
  if (/^\/v3\/sources\/badge(-b)?\/provisioning-policies$/.test(u.pathname)) return send(200, BADGE_POLICY);
  if ((m = u.pathname.match(/^\/v3\/sources\/([^/]+)\/schemas$/))) return send(200, raw(ACME.schemasBySource[sid(m[1])] ?? []));
  if ((m = u.pathname.match(/^\/v3\/sources\/([^/]+)\/provisioning-policies$/))) return send(200, raw(ACME.provisioningPoliciesBySource[sid(m[1])] ?? []));
  if ((m = u.pathname.match(/^\/beta\/sources\/([^/]+)\/attribute-sync-config$/))) {
    const c = ACME.attributeSyncBySource[sid(m[1])];
    return send(200, { source: { id: m[1], name: m[1], type: "SOURCE" }, attributes: c?.attributes ?? [] });
  }
  send(404, { error: u.pathname });
}).listen(Number(process.env.FAKE_ISC_PORT ?? 4010), () => console.log(`fake ISC (ACME fixture${B ? ", variant B" : ""}) on ${process.env.FAKE_ISC_PORT ?? 4010}`));
