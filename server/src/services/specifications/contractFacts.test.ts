import { test } from "node:test";
import assert from "node:assert/strict";
import { ACME } from "../visualizers/isc/__fixtures__/acme";
import type { IscRawModel } from "../visualizers/isc/load.service";
import { settingsOf } from "./contractFacts";
import { HIDDEN, requestFact, safeAddress, safeValue } from "./requestFacts";
import { tenantFacts } from "./tenantFacts";

const S = "Hunter2";
const endpoint = (extra: object) => requestFact({ uniqueNameForEndPoint: "R", operationType: "Create Account", httpMethodType: "POST", contextUrl: "/users", ...extra });
const json = (jsonBody: string) => endpoint({ body: { bodyFormat: "raw", jsonBody, bodyFormData: null } });

test("addresses lose their credentials, and are hidden when they may still hold one", () => {
  const cases: [string, string][] = [
    ["https://svc:Hunter2@api.acme.com/v1?token=Hunter2", "https://api.acme.com/v1"],
    ["jdbc:sqlserver://sql04:1433;databaseName=hr;password=Hunter2", "jdbc:sqlserver://sql04:1433"],
    ["jdbc:oracle:thin:scott/Hunter2@ora.acme.com:1521:HR", "jdbc:oracle:thin:@ora.acme.com:1521:HR"],
    ["jdbc:oracle:thin:scott/Hunter2@//ora.acme.com:1521/HR", "jdbc:oracle:thin:@//ora.acme.com:1521/HR"],
    ["jdbc:oracle:thin:scott/Hunt@er2@ora.acme.com", HIDDEN],
    ["https://svc:Hun/ter2@api.acme.com/v1", HIDDEN],
    ["https://svc:Hun?ter2@api.acme.com/v1", HIDDEN],
    ["jdbc:db2://db.acme.com:50000/HR:user=svc;password=Hunter2;", "jdbc:db2://db.acme.com:50000/HR:user=svc"],
    ["https://hooks.acme.com/services/a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7", `https://hooks.acme.com/services/${HIDDEN}`],
  ];
  for (const [from, to] of cases) assert.equal(safeAddress(from), to);
  assert.equal(safeAddress("jdbc:db2://db.acme.com:50000/HR:password=Hunter2;user=x"), `jdbc:db2://db.acme.com:50000/${HIDDEN}`);
});

test("a request shows its placeholders, never a value typed in a sensitive field", () => {
  const r = endpoint({
    contextUrl: "/users/$plan.nativeIdentity$?api_key=Hunter2&limit=100&key=Hunter2&page=$offset$",
    header: { Authorization: "Bearer $application.accesstoken$", "X-Api-Key": S, "X-Tenant": S, Accept: "application/json", Cookie: `sid=${S}` },
  });
  assert.equal(r.url, `/users/$plan.nativeIdentity$?api_key=${HIDDEN}&limit=100&key=${HIDDEN}&page=$offset$`);
  assert.deepEqual(r.headers.map((h) => h.value), ["Bearer $application.accesstoken$", HIDDEN, HIDDEN, "application/json", HIDDEN]);
  assert.ok(r.typed);
  // Un en-tête inconnu est tu, sans dire pour autant qu'il porte un secret.
  assert.equal(endpoint({ header: { "X-Tenant": "acme" } }).typed, false);
  assert.equal(endpoint({ header: { Authorization: `Basic ${S}abc` } }).headers[0].value, HIDDEN);
  // Des signes dollar ne font pas d'un mot de passe un paramètre.
  assert.equal(safeValue("$Hunter2$", "password"), HIDDEN);
  assert.equal(safeValue("$plan.password$", "password"), "$plan.password$");
});

test("bodies: nested, unquoted, form, XML and GraphQL", () => {
  const nested = json('{"site":"PARIS","active":$plan.active$,"login":{"password":{"value":"Hunter2"},"pin":"$plan.pin$"},"credentials":[{"type":"x","value":"Hunter2","n":42}]}');
  assert.deepEqual([nested.body.includes('"site": "PARIS"'), nested.body.includes('"active": $plan.active$'), nested.body.includes('"pin": "$plan.pin$"'), nested.body.includes("42"), nested.typed], [true, true, true, false, true]);
  assert.equal(json('{"email":"$plan.email$","password":"$plan.password$"}').typed, false);
  assert.equal(json("<login><Password>Hunter2</Password></login>").body, HIDDEN);
  assert.equal(json("user=svc&pwd=Hunter2").body, HIDDEN);
  assert.equal(json('{"query":"mutation { login(password: \\"Hunter2\\") }"}').body, `{\n  "query": "${HIDDEN}"\n}`);
  assert.equal(json('{"token":"Hunter2",').body, HIDDEN);
  const form = endpoint({ body: { bodyFormat: "formData", jsonBody: null, bodyFormData: { name: "$plan.name$", client_secret: S } } });
  assert.equal(form.body, `name: $plan.name$\nclient_secret: ${HIDDEN}`);
  for (const r of [nested, form]) assert.ok(!JSON.stringify(r).includes(S));
});

test("what is not understood is named, and paging is only told when it has steps", () => {
  const r = endpoint({ newField: { a: S }, header: [S], empty: null, off: false, pagingSize: 50, pagingInitialOffset: 0, responseCode: [null], curlCommand: `curl -H ${S}`, curlEnabled: true });
  assert.deepEqual([r.unread, r.paging, r.success, r.curl], [["newField", "header"], null, [], true]);
  assert.deepEqual(endpoint({ paginationSteps: "TERMINATE_IF $x$", pagingSize: 50, pagingInitialOffset: 0 }).paging, { size: "50", offset: "0" });
  assert.ok(!JSON.stringify(r).includes(S));
});

test("settings: a closed list of values, the others by name, secrets only counted", () => {
  const s = settingsOf({
    domainSettings: [{ domainDN: "DC=acme,DC=com", user: S, password: S, port: 636, useSSL: true, servers: ["dc01.acme.com"] }],
    searchDNs: [{ searchDN: "OU=Users,DC=acme,DC=com", iterateSearchFilter: "(objectClass=user)" }],
    IQServiceHost: "iqs", IQServicePort: "5051", useTLSForIQService: true, IQServicePassword: S, IQServiceUser: S,
    oauth_request_parameters: { a: S }, custom: S, encrypted: "custom,missing", empty: "", none: [],
  });
  assert.deepEqual(s.settings, [
    { key: "domain", value: "DC=acme,DC=com\ndc01.acme.com:636 (LDAPS)" },
    { key: "accountScope", value: "OU=Users,DC=acme,DC=com  (objectClass=user)" },
    { key: "iqService", value: "iqs:5051 (TLS)" },
  ]);
  assert.deepEqual(s.otherSettings, ["IQServiceUser", "oauth_request_parameters"]);
  assert.equal(s.secrets, 3);
  assert.ok(!JSON.stringify(s).includes(S));
  assert.deepEqual(settingsOf({ url: "jdbc:mysql://h/db?password=x", SQL: "select * from hr", delimiter: "\t" }).settings.map((x) => x.value), ["jdbc:mysql://h/db", "select * from hr", "\\t"]);
});

test("a contract tells what was read from what could not be", () => {
  const data = { ...ACME, sources: ACME.sources.map((s) => ({ ...s, raw: { ...(s.raw as object), features: ["PROVISIONING"], owner: { name: "Marc" } } })) } as unknown as IscRawModel["data"];
  const env = { classification: "production", tenantName: "acme", host: "h", failed: [] };
  const facts = tenantFacts(data, env, [], undefined, [], {
    correlation: { ad: { attributeAssignments: [{ property: "email", value: "mail", operation: "EQ", complex: false, ignoreCase: true, matchMode: null, filterString: null }] }, wd: {} },
    nativeChange: { ad: { enabled: true, operations: ["ACCOUNT_CREATED"] } },
    accessProfiles: [{ name: "Office", enabled: false, source: { id: "ad" }, entitlements: [{ name: "Users" }], apps: [{ name: "M365", owner: { email: "boss@acme.com" } }] }],
  });
  const of = (id: string) => facts.contracts.find((c) => c.id === id)!;
  const ad = of("ad");
  assert.deepEqual(ad.correlation, [{ identity: "email", account: "mail", operation: "EQ", ignoreCase: true, match: "", filter: "" }]);
  assert.deepEqual([of("wd").correlation, of("snow").correlation], [[], null]);
  assert.deepEqual([of("wd").profiles, ad.profiles], [["Employees"], []]);
  assert.deepEqual(ad.access, [{ name: "Office", enabled: false, entitlements: ["Users"], apps: ["M365"] }]);
  assert.deepEqual(ad.nativeChange, { enabled: true, operations: ["ACCOUNT_CREATED"] });
  // Le mot de passe initial de la politique est écrit en dur dans ACME.
  const password = ad.create!.find((f) => f.name === "password")!;
  assert.deepEqual([password.hidden, password.steps], [true, []]);
  assert.equal(ad.create!.find((f) => f.name === "sAMAccountName")!.pattern, "$(firstname).$(lastname)$(uniqueCounter)");
  assert.ok(ad.sync!.length && ad.sync!.every((x) => x.identity && x.account));
  assert.ok(!JSON.stringify(facts).includes("Welcome1!") && !JSON.stringify(facts).includes("boss@"));
  // Les règles des politiques ne sont pas celles du modèle d'identité.
  assert.deepEqual(facts.customRules, ["LCS Calculation"]);
  assert.deepEqual(tenantFacts(data, env, []).contracts[0].access, null);
});
