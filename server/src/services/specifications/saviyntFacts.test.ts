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
      DISABLEACCOUNTJSON: json({ userAccountControl: "546", unicodePwd: "Reset2024", deleteAllGroups: "No" }),
      ENABLEACCOUNTJSON: '{"userAccountControl":"${if(x){"512"}}"}',
      REMOVEACCOUNTACTION: "",
      STATUS_THRESHOLD_CONFIG: json({ statusAndThresholdConfig: { statusColumn: "customproperty24", activeStatus: ["512", "544"], deleteLinks: false, accountThresholdValue: 1000 } }),
      ODDJSON: "{ not json }}",
    }, { connectiondescription: "Main directory" }),
    connection("Slack", "REST", {
      ConnectionJSON: json({ authentications: { userAuth: { authType: "oauth2", url: "https://slack.com/api/token", httpMethod: "POST", accessToken: "Bearer xoxb-1234567890", httpHeaders: { "Content-Type": "application/json" } } } }),
      ImportAccountEntJSON: json({ accountParams: { statusAndThresholdConfig: { statusColumn: "customproperty30", inactivateAccountsNotInFile: true }, call: { call1: { callOrder: 0, http: { url: "https://api.slack.com/scim/v1/Users?count=100", httpMethod: "GET", httpHeaders: { Authorization: "${access_token}" } }, listField: "Resources", colsToPropsMap: { accountID: "id~#~char", name: "userName~#~char" } } } }, entitlementParams: { entTypes: { Group: { call: { call1: { colsToPropsMap: { entitlementID: "id~#~char", entitlement_value: "displayName~#~char" } } } } } } }),
      CreateAccountJSON: json({ call: [{ name: "call1", url: "https://api.slack.com/scim/v1/Users", httpMethod: "POST", httpParams: '{"userName":"${user.username}","password":"Start123"}', httpHeaders: { Authorization: "${access_token}" }, successResponses: { statusCode: [201] } }] }),
      UpdateAccountJSON: json({ call: [{ name: "profile", url: "https://api.slack.com/scim/v1/Users/1", httpMethod: "PATCH", httpParams: '{"name":{"givenName":"${user.firstname}"},"active":true}' }, { name: "title", url: "https://api.slack.com/title", httpMethod: "POST", httpParams: { title: "${user.title}" } }, { name: "soap", url: "https://api.slack.com/x", httpMethod: "POST", httpParams: "<x/>" }] }),
    }),
    connection("Billing", "DB", { URL: "jdbc:oracle:thin:@db.orion.local:1521:BIL", DISABLEACCOUNTJSON: json({ DisableAccountQry: ["UPDATE ACC SET ACTIVE=0 WHERE ID='${account.name}'"] }), GRANTACCESSJSON: json({ ROLE: ["CALL GRANT_ROLE()"] }) }, { connectionkey: 31 }),
    connection("SAP", "SAP", { JCO_ASHOST: "sapprd.orion.local", JCO_SYSNR: "0", JCO_CLIENT: "100", STATUS_THRESHOLD_CONFIG: "",
      CREATEACCOUNTJSON: json({ ADDRESS: { LASTNAME: "${user.lastname}", E_MAIL: "${user.email}" }, PARAMETER: { CAC: "CA01" }, PASSWORD: { BAPIPWD: "Init2024" }, GROUPS: [{ USERGROUP: "A" }, { USERGROUP: "B" }] }),
      // Accepté par Saviynt sans être du JSON : guillemets dans une expression, clé nue, retour à la ligne, virgule en trop.
      UPDATEACCOUNTJSON: '{ADDRESS: {"LASTNAME": "${user.lastname ?: ""}",\n"FUNCTION": ${user.title}, "NOTE": "a\nb",},}' }),
    connection("Legacy", "DB"),
  ],
  systems: [
    { systemname: "AD", raw: { systemname: "AD", displayName: "Active Directory", connectionname: "Active Directory", provisioningConnection: "Active Directory", automatedProvisioning: "true", accessAddWorkflow: "ManagerApproval" } },
    // Autre version : la connexion est désignée par sa clé, et la casse des champs change.
    { systemname: "BIL", raw: { SystemName: "BIL", displayName: "Billing", connection: "31" } },
    { systemname: "Badges", raw: { systemname: "Badges", displayName: "Badges" } },
  ],
  endpoints: [{ endpointname: "AD", raw: { endpointname: "AD", displayName: "Active Directory", securitysystem: "AD", accountNameRule: "users.username", userAccountCorrelationRule: "(users.customproperty7) = accounts.name", requestable: "true", accessquery: "where users.employeeType='Employee'" } },
    { endpointname: "BIL", raw: { endpointname: "BIL", displayName: "Billing", securitySystem: "bil", useraccountcorrelationrule: "users.email = accounts.name", requestable: "false", accessquery: null } },
  ],
  dynamicAttributes: [
    { raw: { attributename: "vip", attributelable: "##SavBoldStart##VIP##SavBoldEnd##", endpoint: "AD", securitysystem: "AD", attributetype: "BOOLEAN", requesttype: "ACCOUNT", orderindex: "10", required: "false", editable: "false", hideoncreate: "true", accountscolumn: "customproperty9" } },
    { raw: { attributename: "site", attributelable: "Office", endpoint: "AD", securitysystem: "AD", attributetype: "SQL ENUM", requesttype: "ACCOUNT", orderindex: "2", required: "true", editable: "true", attributevalue: "select name as ID from dataset_values", parentattribute: "country" } },
    { raw: { attributename: "start_code", attributelable: "Start code", endpoint: "AD", securitysystem: "AD", attributetype: "PASSWORD", requesttype: "ACCOUNT", orderindex: "11", defaultvalue: "Letmein" } },
  ],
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
  for (const secret of ["Hunter2!", "Welcome2024", "xoxb", "Start123", "Reset2024", "Letmein", "Init2024", "********", '"isu"']) assert.ok(!out.includes(secret), secret);
  assert.equal(contract("Workday").secrets, 1);
  assert.equal(contract("Active Directory").secrets, 3);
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
  assert.deepEqual(ad.rules, [{ key: "accessAddWorkflow", name: "ManagerApproval" }]);
  assert.deepEqual(ad.asks, [{ part: "settings", key: "unreadable", names: ["ODDJSON"] }]);
  const slack = contract("Slack");
  assert.deepEqual([slack.createsByRequest, slack.create!.map((f) => [f.name, f.value, f.hidden]), slack.access], [false, [["userName", "${user.username}", false], ["password", "", true]], [{ name: "Group", enabled: true, entitlements: ["displayName"], apps: [] }]]);
  assert.deepEqual(slack.requests.slice(0, 3).map((r) => [r.name, r.root, r.success]), [["ConnectionJSON · userAuth", "", []], ["ImportAccountEntJSON · call1", "Resources", []], ["CreateAccountJSON · call1", "", ["201"]]]);
  assert.deepEqual(slack.requests[1].response, [{ attribute: "accountID", path: "id" }, { attribute: "name", path: "userName" }]);
  // Ce que Saviynt ne dit pas reste non lu, jamais « aucun ».
  assert.deepEqual([contract("Legacy").create, contract("Legacy").schema, contract("Legacy").writes, contract("Legacy").asks![0].key], [null, null, null, "noDetail"]);
  assert.deepEqual([contract("Badges").type, contract("Badges").asks![0].key], ["", "noConnection"]);
});

test("account operations come from the connection, whatever the connector", () => {
  const ops = (name: string) => contract(name).operations?.map((o) => [o.key, o.value]);
  // Un JSON que Saviynt accepte sans être valide est lu quand même ; une opération vide est dite non configurée.
  assert.deepEqual(ops("Active Directory"), [["enable", 'userAccountControl: ${if(x){"512"}}'], ["disable", "userAccountControl: 546\nunicodePwd: @hidden\ndeleteAllGroups: No"], ["removeAccount", ""]]);
  assert.deepEqual(ops("Billing"), [["disable", "DisableAccountQry: UPDATE ACC SET ACTIVE=0 WHERE ID='${account.name}'"], ["addAccess", "ROLE: CALL GRANT_ROLE()"]]);
  assert.deepEqual(contract("Billing").asks!.find((a) => a.part === "operations"), { part: "operations", key: "missingOperations", names: ["enable"] });
  assert.equal(ops("Legacy"), undefined);
  assert.ok(!contract("Billing").otherSettings.includes("GRANTACCESSJSON"));
});

test("nested attributes, HTTP bodies and import thresholds are read down to each value", () => {
  const sap = contract("SAP");
  assert.deepEqual(sap.create!.map((f) => [f.name, f.hidden ? "hidden" : f.value]), [["ADDRESS.LASTNAME", "${user.lastname}"], ["ADDRESS.E_MAIL", "${user.email}"], ["PARAMETER.CAC", "CA01"], ["PASSWORD.BAPIPWD", "hidden"], ["GROUPS[1].USERGROUP", "A"], ["GROUPS[2].USERGROUP", "B"]]);
  assert.deepEqual(sap.sync, [{ identity: '${user.lastname ?: ""}', account: "ADDRESS.LASTNAME" }, { identity: "${user.title}", account: "ADDRESS.FUNCTION" }, { identity: "a\nb", account: "ADDRESS.NOTE" }]);
  const slack = contract("Slack");
  assert.deepEqual(slack.sync, [{ identity: "${user.firstname}", account: "profile: name.givenName" }, { identity: "true", account: "profile: active" }, { identity: "${user.title}", account: "title: title" }]);
  assert.equal(slack.syncsByRequest, true); // le corps XML n'est pas listé
  const thresholds = (name: string) => contract(name).thresholds?.map((x) => `${x.name}=${x.value}`);
  assert.deepEqual([thresholds("Active Directory"), thresholds("Slack"), thresholds("SAP"), thresholds("Billing")], [["statusColumn=customproperty24", "activeStatus=512, 544", "deleteLinks=false", "accountThresholdValue=1000"], ["statusColumn=customproperty30", "inactivateAccountsNotInFile=true"], [], undefined]);
  assert.ok(!contract("Active Directory").otherSettings.includes("STATUS_THRESHOLD_CONFIG"));
  // Illisible : montré tel quel et demandé. Masqué : non lu.
  const read = (value: string) => saviyntFacts({ ...ORION, connections: [connection("X", "SAP", { UPDATEACCOUNTJSON: value })] }, env);
  assert.deepEqual(read("{ a: ] }").contracts[0].sync, [{ identity: "{ a: ] }", account: "UPDATEACCOUNTJSON" }]);
  assert.deepEqual([read("{ a: ] }").sources[0].sync, read("{ a: ] }").contracts[0].asks!.some((a) => a.key === "unreadable"), read("*****").contracts[0].sync], [[], true, null]);
});

test("access requests, account name and correlation come from the endpoints", () => {
  assert.deepEqual(contract("Active Directory").request, [{ endpoint: "Active Directory", requestable: true, query: "where users.employeeType='Employee'", accountName: "users.username" }]);
  const billing = contract("Billing");
  assert.deepEqual([billing.systems, billing.correlation?.map((c) => [c.identity, c.account])], [["Billing"], [["email", "name"]]]);
  // Vide : non configuré. Absent : le tenant ne le dit pas.
  assert.deepEqual(billing.request, [{ endpoint: "Billing", requestable: false, query: "", accountName: null }]);
  assert.deepEqual(billing.asks!.find((a) => a.part === "request")!.names, ["accountName"]);
  assert.deepEqual(contract("Active Directory").form!.map((f) => [f.name, f.type, f.required, f.readOnly, f.hidden, f.values || f.preset]), [["Office", "SQL ENUM", true, false, [], "select name as ID from dataset_values"], ["VIP", "BOOLEAN", false, true, ["create"], ""], ["Start code", "PASSWORD", null, false, [], "@hidden"]]);
  assert.deepEqual(billing.form, []);
  // Lecture échouée ou coupée : jamais « aucun champ ».
  const cut = { ...env, failed: [SAVIYNT_KEYS.dynamicAttributes, SAVIYNT_KEYS.systems] as string[] };
  assert.equal(saviyntFacts(ORION, cut).contracts.find((c) => c.name === "Billing")!.form, null);
  assert.equal(saviyntFacts({ ...ORION, dynamicAttributes: null }, env).contracts.find((c) => c.name === "Active Directory")!.form, null);
  const asks = (e: typeof env) => saviyntFacts(ORION, e).contracts.find((c) => c.name === "SAP")!.asks!.map((a) => a.key);
  assert.deepEqual([asks(env).includes("noSystem"), asks(cut as unknown as typeof env).includes("noSystem")], [true, false]);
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
  assert.equal(saviyntFacts({ connections: null, systems: ORION.systems, endpoints: null, technical: null, userUpdate: null, dynamicAttributes: null }, env).contracts.length, 0);
});
