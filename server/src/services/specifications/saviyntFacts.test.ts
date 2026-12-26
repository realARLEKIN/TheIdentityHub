import { test } from "node:test";
import assert from "node:assert/strict";
import { SAVIYNT_KEYS, SAVIYNT_SPECIFICATIONS_PACK } from "./pack";
import { saviyntFacts, type SaviyntReads } from "./saviyntFacts";

const env = { classification: "dev", tenantName: "orion-dev", host: "orion-dev.saviyntcloud.com", failed: [] };
const json = JSON.stringify;
const connection = (name: string, type: string, connectionattributes?: Record<string, unknown>, extra = {}) => ({ connectionname: name, raw: { CONNECTIONNAME: name, connectionname: name, connectiontype: type, connectionattributes, ...extra } });

export const ORION: SaviyntReads = {
  connections: [
    connection("Workday", "Workday", { BASE_URL: "https://wd3-impl.workday.com", USERNAME: "isu", PASSWORD: "********", USER_IMPORT_MAPPING: json({ ImportType: "SOAP", ImportMapping: { USERNAME: "Worker_Data.User_ID", CUSTOMPROPERTY7: "Worker_Data.Worker_ID", DEPARTMENTNAME: "Worker_Data.Dept" } }) }),
    connection("Active Directory", "AD", {
      URL: "ldaps://dc1.orion.local:636",
      BASE: "DC=orion,DC=local",
      PASSWORD: "Hunter2!",
      ACCOUNT_ATTRIBUTE: "[ACCOUNTID::objectGUID#Binary, NAME::sAMAccountName#String, CUSTOMPROPERTY3::mail#String]",
      CREATEACCOUNTJSON: json({ sAMAccountName: "${user.username}", mail: "${user.username}@orion.example", unicodePwd: "Welcome2024" }),
      UPDATEACCOUNTJSON: json({ department: "${user.departmentname}" }),
      ODDJSON: "{ not json",
    }, { connectiondescription: "Main directory" }),
    connection("Slack", "REST", {
      ConnectionJSON: json({ authentications: { userAuth: { authType: "oauth2", url: "https://slack.com/api/token", httpMethod: "POST", accessToken: "Bearer xoxb-1234567890", httpHeaders: { "Content-Type": "application/json" } } } }),
      ImportAccountEntJSON: json({ accountParams: { call: { call1: { callOrder: 0, http: { url: "https://api.slack.com/scim/v1/Users?count=100", httpMethod: "GET", httpHeaders: { Authorization: "${access_token}" } }, listField: "Resources", colsToPropsMap: { accountID: "id~#~char", name: "userName~#~char" } } } }, entitlementParams: { entTypes: { Group: { call: { call1: { colsToPropsMap: { entitlementID: "id~#~char", entitlement_value: "displayName~#~char" } } } } } } }),
      CreateAccountJSON: json({ call: [{ name: "call1", url: "https://api.slack.com/scim/v1/Users", httpMethod: "POST", httpParams: '{"userName":"${user.username}","password":"Start123"}', httpHeaders: { Authorization: "${access_token}" }, successResponses: { statusCode: [201] } }] }),
    }),
    connection("SAP", "SAP", { JCO_ASHOST: "sapprd.orion.local", JCO_SYSNR: "0", JCO_CLIENT: "100" }),
    connection("Legacy", "DB"),
  ],
  systems: [
    { systemname: "AD", raw: { systemname: "AD", displayName: "Active Directory", connectionname: "Active Directory", provisioningConnection: "Active Directory", automatedProvisioning: "true", accessAddWorkflow: "ManagerApproval" } },
    { systemname: "Badges", raw: { systemname: "Badges", displayName: "Badges" } },
  ],
  endpoints: [{ endpointname: "AD", raw: { endpointname: "AD", displayName: "Active Directory", securitysystem: "AD", accountNameRule: "users.username", userAccountCorrelationRule: "(users.customproperty7) = accounts.name" } }],
  technical: [
    { raw: { ruleId: 1, ruleName: "Birthright, employees", status: "Active", birthright: true, conditions: [{ object: "Users", attribute: "employeeType", condition: "EQUAL", objectValue: "Employee", nextCondition: "" }], actions: [{ object: "CN=Staff,OU=Groups", objectAttribute: "Assign", objectType: "Active Directory::memberof" }] } },
    { raw: { ruleId: 2, ruleName: "SAP finance", status: "Inactive", birthright: "false", conditions: [], actions: [] } },
  ],
  userUpdate: [
    { raw: { ruleId: 7, ruleName: "Leaver", status: 1, conditions: [{ attribute: "statuskey", condition: "EQUAL", objectValue: "Inactive" }], actions: [{ actionName: "Disable all accounts" }] } },
    { raw: { ruleId: 8, ruleName: "Department change", conditions: [{ attribute: "departmentname", condition: "IS CHANGED" }], actions: ["Re-run technical rules"] } },
    { raw: { ruleId: 9, ruleName: "End date", conditions: [{ attribute: "enddate", condition: "EQUAL", objectValue: "today" }], actions: [] } },
    { raw: { ruleId: 10, ruleName: "Set CP7", conditions: [{ attribute: "customproperty7", condition: "ISNOTNULL" }], actions: [] } },
  ],
};
const facts = saviyntFacts(ORION, env);
const contract = (name: string) => facts.contracts.find((c) => c.name === name)!;

test("the feature reuses the reads of the comparator, and writes nothing", () => {
  assert.deepEqual(SAVIYNT_SPECIFICATIONS_PACK.map((c) => c.capability.key).sort(), Object.values(SAVIYNT_KEYS).sort());
});

test("no secret leaves, whether masked, typed in an attribute or in a request", () => {
  const out = json(facts);
  for (const secret of ["Hunter2!", "Welcome2024", "xoxb", "Start123", "********", '"isu"']) assert.ok(!out.includes(secret), secret);
  assert.equal(contract("Workday").secrets, 1);
  assert.equal(contract("Active Directory").secrets, 2);
  assert.ok(contract("Slack").requests.find((r) => r.name.startsWith("CreateAccountJSON"))!.typed);
  // Une variable n'est pas un secret.
  assert.deepEqual(contract("Slack").requests.find((r) => r.name.startsWith("CreateAccountJSON"))!.headers, [{ name: "Authorization", value: "${access_token}" }]);
});

test("addresses come from the settings, the requests and the SAP system number", () => {
  const of = (name: string) => facts.sources.find((s) => s.name === name)!.endpoints.map((e) => `${e.protocol} ${e.host}:${e.port}`);
  assert.deepEqual(of("Active Directory"), ["LDAPS dc1.orion.local:636"]);
  assert.deepEqual(of("Slack"), ["HTTPS slack.com:443", "HTTPS api.slack.com:443"]);
  assert.deepEqual(of("SAP"), ["RFC sapprd.orion.local:3300"]);
  assert.deepEqual(of("Legacy"), []);
});

test("contracts: attributes, correlation, creation and what stays a question", () => {
  const ad = contract("Active Directory");
  assert.deepEqual(ad.schema!.attributes.map((a) => [a.name, a.field, a.type]), [["objectGUID", "accountid", "binary"], ["sAMAccountName", "name", "string"], ["mail", "customproperty3", "string"]]);
  assert.deepEqual([ad.schema!.accountId, ad.schema!.accountName], ["objectGUID", "sAMAccountName"]);
  assert.deepEqual(ad.correlation, [{ identity: "customproperty7", account: "name", operation: "=", ignoreCase: false, match: "", filter: "" }]);
  assert.deepEqual(ad.create!.map((f) => [f.name, f.value, f.hidden, f.required]), [["sAMAccountName", "${user.username}", false, null], ["mail", "${user.username}@orion.example", false, null], ["unicodePwd", "", true, null]]);
  assert.deepEqual(ad.sync, [{ identity: "${user.departmentname}", account: "department" }]);
  assert.deepEqual([ad.writes, ad.automated, ad.description], [true, true, "Main directory"]);
  assert.deepEqual(ad.rules, [{ key: "accountNameRule", name: "users.username" }, { key: "accessAddWorkflow", name: "ManagerApproval" }]);
  assert.deepEqual(ad.asks, [{ part: "settings", key: "unreadable", names: ["ODDJSON"] }]);
  const slack = contract("Slack");
  assert.deepEqual([slack.createsByRequest, slack.create, slack.access], [true, [], [{ name: "Group", enabled: true, entitlements: ["displayName"], apps: [] }]]);
  assert.deepEqual(slack.requests.map((r) => [r.name, r.root, r.success]), [["ConnectionJSON · userAuth", "", []], ["ImportAccountEntJSON · call1", "Resources", []], ["CreateAccountJSON · call1", "", ["201"]]]);
  assert.deepEqual(slack.requests[1].response, [{ attribute: "accountID", path: "id" }, { attribute: "name", path: "userName" }]);
  // Ce que Saviynt ne dit pas reste non lu, jamais « aucun ».
  assert.deepEqual([contract("Legacy").create, contract("Legacy").schema, contract("Legacy").writes, contract("Legacy").asks![0].key], [null, null, null, "noDetail"]);
  assert.deepEqual([contract("Badges").type, contract("Badges").asks![0].key], ["", "noConnection"]);
});

test("people come from the connections that map user attributes", () => {
  assert.deepEqual(facts.profiles.map((p) => p.name), ["Workday"]);
  assert.deepEqual(facts.attributes.map((a) => [a.key, Object.values(a.rules)[0].inputs[0]]), [["username", "Workday: Worker_Data.User_ID"], ["customproperty7", "Workday: Worker_Data.Worker_ID"], ["departmentname", "Workday: Worker_Data.Dept"]]);
});

test("a rule is placed only when its condition is clear; a rule turned off is kept", () => {
  assert.deepEqual(facts.rules.map((r) => [r.name, r.event, r.sure, r.enabled]), [["Birthright, employees", "joiner", true, true], ["SAP finance", null, false, false], ["Leaver", "leaver", true, true], ["Department change", "mover", true, true], ["End date", "leaver", false, true], ["Set CP7", null, false, true]]);
  assert.deepEqual(facts.rules[0].actions, [{ text: "Assign: CN=Staff,OU=Groups", application: "Active Directory" }]);
  assert.deepEqual(facts.rules[2].actions, [{ text: "Disable all accounts", application: "" }]);
});

test("a failed read is not an empty one", () => {
  const partial = saviyntFacts({ ...ORION, systems: null, endpoints: null }, env);
  assert.equal(partial.contracts.find((c) => c.name === "Active Directory")!.correlation, null);
  assert.ok(!partial.contracts.some((c) => c.name === "Badges"));
  assert.equal(saviyntFacts({ connections: null, systems: ORION.systems, endpoints: null, technical: null, userUpdate: null }, env).contracts.length, 0);
});
