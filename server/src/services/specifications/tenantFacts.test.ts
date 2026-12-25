import { planWeek, type ScheduleItem } from "../visualizers/schedules/plan";
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACME } from "../visualizers/isc/__fixtures__/acme";
import { scheduleFacts, endpointsOf, tenantFacts } from "./tenantFacts";
import { SPECIFICATIONS_PACK } from "./pack";
import { specificationContentSchema } from "../../schemas/specification.schema";
import type { IscRawModel } from "../visualizers/isc/load.service";

test("only hosts and ports leave the connector attributes, never a credential", () => {
  const found = endpointsOf({
    domainSettings: [{ domainDN: "DC=acme,DC=com", user: "ACME\\svc", password: "P4ss", port: 636, useSSL: true, servers: ["dc01.acme.com"] }, { domainDN: "DC=lab,DC=acme,DC=com", servers: [] }],
    IQServiceHost: "iqs01.acme.com",
    IQServicePort: "5051",
    useTLSForIQService: true,
    IQServicePassword: "P4ss",
    url: "jdbc:sqlserver://sql04.acme.com;databaseName=hr;password=P4ss",
    genericWebServiceBaseUrl: "https://svc:P4ss@api.acme.com/v1?token=P4ss",
    oracleUrl: "jdbc:oracle:thin:@ora.acme.com:1525:HR",
    secretUrlToken: "P4ss",
    description: "https://ignored.acme.com",
  });
  assert.deepEqual(found, [
    { host: "dc01.acme.com", port: "636", protocol: "LDAPS" },
    { host: "lab.acme.com", port: "389", protocol: "LDAP" },
    { host: "iqs01.acme.com", port: "5051", protocol: "TLS", iqService: true },
    { host: "sql04.acme.com", port: "1433", protocol: "TCP" },
    { host: "api.acme.com", port: "443", protocol: "HTTPS" },
    { host: "ora.acme.com", port: "1525", protocol: "TCP" },
  ]);
  assert.ok(!JSON.stringify(found).includes("P4ss"));
  // Une appliance porte un secret : la requête du pack ne doit jamais lire l'objet entier.
  assert.deepEqual(Object.keys(SPECIFICATIONS_PACK[0].request.extraction!.mapping!), ["id", "name", "description", "clusterId", "ipAddress", "type"]);
  assert.deepEqual(SPECIFICATIONS_PACK[1].request.extraction!.mapping, { internalIp: "body.internal_ip", hostname: "body.hostname" });
});

test("identity profiles become types; a named transform is explained by what it does", () => {
  const data = { ...ACME, sources: [...ACME.sources, { raw: { id: "x", name: "LDAP", type: "LDAP", cluster: { id: "c1", name: "acme-prod" }, connectorAttributes: { host: "ldap.acme.com", useSSL: "true" } } }] } as unknown as IscRawModel["data"];
  const facts = tenantFacts(data, { classification: "production", tenantName: "acme", host: "acme.identitynow.com", failed: [] }, [{ name: "VA-01", clusterId: "c1", ipAddress: "10.0.0.1" }]);
  assert.deepEqual(facts.profiles.map((p) => [p.name, p.source]), [["Employees", "Workday"], ["Contractors", "Contractors"]]);
  const of = (key: string) => facts.attributes.find((a) => a.key === key)!.rules;
  assert.deepEqual(of("displayName")["ip-emp"], { steps: [{ key: "visualizer.isc.explain.concat", params: { list: 'Workday.FIRST_NAME, " ", Workday.LAST_NAME' } }], nested: false, transform: "Display Name", inputs: ["Workday: FIRST_NAME", "Workday: LAST_NAME"] });
  assert.deepEqual(of("title")["ip-emp"].steps, [{ key: "visualizer.isc.explain.lower", params: { input: "Workday.JOB_TITLE" } }]);
  // Attributs de compte exacts, à travers les transforms nommés.
  assert.deepEqual(of("department")["ip-emp"].inputs, ["Workday: DEPARTMENT"]);
  assert.deepEqual(of("title")["ip-emp"].inputs, ["Workday: JOB_TITLE"]);
  assert.deepEqual(of("cloudLifecycleState")["ip-ctr"].inputs, ["Contractors: endDate"]);
  // Un transform dans un transform se lit étape par étape, le premier calcul d'abord.
  assert.deepEqual(of("email")["ip-emp"].steps.map((s) => [s.key.split(".").pop(), s.params]), [["firstValid", { list: 'Active Directory.mail, Workday.EMAIL_ADDRESS_WORK, "none"' }], ["lower", { input: "@previous" }]]);
  assert.equal(of("cloudLifecycleState")["ip-ctr"].nested, true);
  assert.equal(of("cloudLifecycleState")["ip-emp"].rule, "LCS Calculation");
  assert.equal(of("employeeType")["ip-emp"].nested, true);
  assert.deepEqual(facts.customRules, ["LCS Calculation"]);
  assert.deepEqual(facts.clusters, [{ name: "acme-prod", appliances: [{ name: "VA-01", listedName: "VA-01", address: "10.0.0.1" }] }]);
  assert.deepEqual(facts.sources.at(-1), { name: "LDAP", type: "LDAP", cluster: "acme-prod", file: false, endpoints: [{ host: "ldap.acme.com", port: "636", protocol: "LDAPS" }], creates: false, sync: [] });
  assert.equal(facts.sources.find((s) => s.name === "Contractors")!.file, true);
});

test("an appliance is known by its internal address, then the listed one, then its host name", () => {
  const va = (name: string, extra: object) => ({ name, clusterId: "c1", ...extra });
  const facts = tenantFacts(ACME as unknown as IscRawModel["data"], { classification: "production", tenantName: "acme", host: "h", failed: [] }, [
    va("a", { internalIp: "10.0.0.5", ipAddress: "52.1.2.3", hostname: "va-a" }),
    va("b", { internalIp: "127.0.0.1", ipAddress: "52.1.2.3" }),
    va("c", { internalIp: null, ipAddress: null, hostname: "va-c" }),
    va("d", {}),
  ]);
  assert.deepEqual(facts.clusters[0].appliances.map((x) => x.address), ["10.0.0.5", "52.1.2.3", "va-c", ""]);
  const auto = "VA-2c909649a251064b01a251149d8e0000";
  const named = tenantFacts(ACME as unknown as IscRawModel["data"], { classification: "production", tenantName: "acme", host: "h", failed: [] }, [va(auto, { description: " Paris\n 1 ", hostname: "va-a" }), va(auto, { description: "", hostname: "va-b" }), va(auto, {}), va("VA Lyon", { hostname: "va-d" })]);
  assert.deepEqual(named.clusters[0].appliances.map((x) => x.name), ["Paris 1", "va-b", auto, "VA Lyon"]);
});

test("a SaaS connector's cluster is SailPoint's own: no appliance, the source has no cluster", () => {
  const cluster = { id: "saas", name: "sp_connect_proxy_cluster" };
  const data = { ...ACME, sources: [{ raw: { id: "x", name: "Entra", type: "Entra SaaS", cluster, connectorAttributes: {} } }] } as unknown as IscRawModel["data"];
  const facts = tenantFacts(data, { classification: "production", tenantName: "acme", host: "h", failed: [] }, [{ name: "proxy", clusterId: "saas", ipAddress: "10.0.0.9" }]);
  assert.deepEqual(facts.clusters, []);
  assert.equal(facts.sources[0].cluster, null);
});

test("lifecycle facts: actions by source name, criteria roles, every workflow", () => {
  const facts = tenantFacts(ACME as unknown as IscRawModel["data"], { classification: "production", tenantName: "acme", host: "h", failed: [] }, [], {
    states: {
      "ip-emp": [
        { raw: { name: "Inactive", technicalName: "inactive", enabled: true, accountActions: [{ action: "DISABLE", sourceIds: ["ad", "gone"] }], accessProfileIds: ["a"], accessActionConfiguration: { removeAllAccessEnabled: true }, emailNotificationOption: { emailAddressList: ["boss@acme.com"] } } },
        { raw: { name: "Archived", technicalName: "archived", enabled: false, accountActions: [{ action: "DELETE", allSources: true }, { action: "DISABLE", allSources: true, excludeSourceIds: ["wd", "ctr", "ad"] }] } },
      ],
    },
    roles: [{ raw: { name: "Everyone", enabled: true, membership: { type: "STANDARD" } } }, { raw: { name: "Off", enabled: false, membership: { type: "STANDARD" } } }, { raw: { name: "Listed", enabled: true, membership: { type: "IDENTITY_LIST" } } }],
    workflows: [
      { raw: { name: "Welcome", enabled: true, trigger: { type: "EVENT", attributes: { id: "idn:identity-created" } }, definition: { secret: "x" } } },
      { raw: { name: "Nightly", enabled: true, trigger: { type: "SCHEDULED", attributes: {} } } },
      { raw: { name: "Old", enabled: false, trigger: { type: "EVENT", attributes: { id: "idn:identity-created" } } } },
    ],
  });
  assert.deepEqual(facts.states["ip-emp"][0], { name: "Inactive", technicalName: "inactive", enabled: true, actions: [{ action: "DISABLE", sources: ["Active Directory", "gone"], all: false }], accessProfiles: 1, removesAccess: true, when: null, event: null, sure: false });
  assert.deepEqual(facts.states["ip-emp"][1].actions, [{ action: "DELETE", sources: [], all: true }, { action: "DISABLE", sources: ["Microsoft Entra ID", "ServiceNow"], all: false }]);
  assert.deepEqual(facts.autoRoles, ["Everyone"]);
  assert.deepEqual(facts.workflows.map((w) => [w.name, w.enabled, w.trigger, w.events]), [["Welcome", true, "idn:identity-created", ["joiner"]], ["Nightly", true, "SCHEDULED", []], ["Old", false, "idn:identity-created", ["joiner"]]]);
  // Le calcul des salariés est une règle, celui des prestataires une comparaison de dates.
  const contractors = tenantFacts(ACME as unknown as IscRawModel["data"], { classification: "production", tenantName: "acme", host: "h", failed: [] }, [], { states: { "ip-ctr": [{ raw: { technicalName: "inactive", enabled: true } }, { raw: { technicalName: "active", enabled: true, identityState: "ACTIVE" } }] }, roles: [], workflows: [] });
  assert.deepEqual([contractors.unknownStates, facts.unknownStates], [{ "ip-ctr": [] }, {}]);
  assert.deepEqual(contractors.states["ip-ctr"].map((s) => [s.technicalName, s.event, s.sure, s.when]), [
    ["active", "joiner", true, [[{ kind: "date", op: "before", base: "Contractors: endDate", n: 0, unit: "d" }]]],
    ["inactive", "leaver", true, [[{ kind: "date", op: "from", base: "Contractors: endDate", n: 0, unit: "d" }]]],
  ]);
  assert.equal(facts.sources.find((s) => s.name === "Active Directory")!.creates, true);
  assert.deepEqual(facts.sources.find((s) => s.name === "Active Directory")!.sync, ["firstname", "lastname", "displayName", "department", "title"]);
  assert.ok(!JSON.stringify(facts).includes("boss@"));
});

test("a specification written before the lifecycle section still opens", () => {
  const old = specificationContentSchema.parse({ architecture: {}, identityModel: { types: [{ id: "e", name: "Employee" }], attributes: [{ id: "a", name: "A" }] } });
  assert.deepEqual(old.identityModel.states, []);
  assert.deepEqual(old.identityModel.attributes[0].sources, {});
  assert.deepEqual(old.lifecycle.leaver, { trigger: "", flow: { steps: [], links: [] }, typeFlows: {} });
});

test("schedules keep no payload, and an assumed time zone is left unknown", () => {
  const item = (id: string, extra: Partial<ScheduleItem>): ScheduleItem => ({ id, name: id, category: "workflow", target: "Workflow", targetKey: null, status: "active", timeZone: "UTC", timeZoneSource: "fallback", source: { kind: "cron", expression: "0 0 2 * * ?" }, durationMin: 1, durationSource: "estimate", origin: "", raw: { secret: "x" }, ...extra });
  const { items } = planWeek([item("a", {}), item("b", { timeZone: "Europe/Paris", timeZoneSource: "tenant", status: "disabled" }), item("c", { source: { kind: "cron", expression: "nope" } })], "UTC", "2026-01-05", Date.UTC(2026, 0, 5));
  const facts = scheduleFacts(items);
  assert.ok(!JSON.stringify(facts).includes("secret"));
  assert.deepEqual(facts.map((s) => [s.timeZone, s.enabled, s.ended, Boolean(s.summary)]), [["", true, false, true], ["Europe/Paris", false, false, true], ["", true, false, false]]);
});
