import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildIdentityModel, explainTransform, lineage, port, type IdentityModel, type ModelEdge } from "./model";
import { ACME } from "./__fixtures__/acme";
import { bigTenant } from "./__fixtures__/big";

const m = buildIdentityModel(ACME);
const ID = (a: string) => port("identity", a);
const node = (id: string) => m.nodes.find((n) => n.id === id);
const rowOf = (nodeId: string, name: string) => node(nodeId)?.rows?.find((r) => r.name === name);
const byProfile = (pid: string) => (e: ModelEdge) => !e.profileIds || e.profileIds.includes(pid);
/** Ports de lignes d'attribut atteints (on ignore les nœuds de logique). */
const rows = (set: Set<string>) => [...set].filter((p) => p.includes("|")).sort();
const checks = (code: string, model: IdentityModel = m) => model.checks.filter((c) => c.code === code).map((c) => c.ports[0]);

describe("buildIdentityModel — structure", () => {
  it("places every node in its lane and counts", () => {
    assert.deepEqual(
      m.nodes.filter((n) => n.kind === "source").map((n) => n.title),
      ["Contractors", "Workday", "Active Directory"],
      "authoritative sources first, then by name"
    );
    assert.deepEqual(m.nodes.filter((n) => n.kind === "target").map((n) => n.title), ["Active Directory", "Microsoft Entra ID", "ServiceNow"]);
    assert.equal(m.stats.profiles, 2);
    assert.equal(m.profiles[0].name, "Employees", "highest priority first");
  });

  it("shows only source attributes that something uses", () => {
    const wd = node("src:wd")!.rows!.map((r) => r.name);
    assert.ok(!wd.includes("PREFERRED_NAME"), "PREFERRED_NAME is in the schema but unused");
    assert.ok(wd.includes("TERMINATION_DATE"), "read only by a rule, still shown");
    assert.ok(wd.includes("JOB_TITLE"));
  });

  it("keeps system identity attributes out unless used", () => {
    assert.equal(rowOf("identity", "created"), undefined);
  });
});

describe("Q2 — how is an identity attribute computed", () => {
  it("email (Employees): firstValid of AD mail then Workday work email, through the named transform", () => {
    const up = lineage(m, ID("email"), byProfile("ip-emp")).up;
    assert.deepEqual(rows(up), ["identity|email", "src:ad|mail", "src:wd|EMAIL_ADDRESS_WORK"]);
    const t = node("tr:t-mail@email")!;
    assert.equal(t.title, "Email - Primary");
    assert.deepEqual(t.logic!.explain, { key: "visualizer.isc.explain.lower", params: { input: "firstValid" } });
  });

  it("email (Contractors): 1:1 from the CSV", () => {
    const up = lineage(m, ID("email"), byProfile("ip-ctr")).up;
    assert.deepEqual(rows(up), ["identity|email", "src:ctr|email"]);
  });

  it("a generic transform reused for two attributes keeps their lineages apart", () => {
    assert.deepEqual(rows(lineage(m, ID("title")).up), ["identity|title", "src:wd|JOB_TITLE"]);
    assert.deepEqual(rows(lineage(m, ID("location")).up), ["identity|location", "src:wd|LOCATION"]);
  });

  it("rule-computed and inline-computed attributes, per profile", () => {
    const emp = lineage(m, ID("cloudLifecycleState"), byProfile("ip-emp")).up;
    assert.ok(emp.has("rule:LCS Calculation"));
    const ctr = lineage(m, ID("cloudLifecycleState"), byProfile("ip-ctr")).up;
    assert.ok(ctr.has("src:ctr|endDate"), "inline dateCompare reads endDate");
    assert.ok(!ctr.has("rule:LCS Calculation"));
  });
});

describe("Q1 — where is an identity attribute provisioned", () => {
  it("email reaches Entra UPN (via transform), Entra mail and ServiceNow email", () => {
    const down = rows(lineage(m, ID("email")).down).filter((p) => p.startsWith("tgt:"));
    assert.deepEqual(down, ["tgt:entra|mail", "tgt:entra|userPrincipalName", "tgt:snow|email"]);
    const snow = m.edges.find((e) => e.from === ID("email") && e.to === "tgt:snow|email")!;
    assert.deepEqual(snow.mechanisms, ["C", "S"], "create profile and attribute sync merged on one link");
  });
});

describe("Q3 — what feeds a target account attribute", () => {
  it("AD distinguishedName: written at Create, Enable and Disable, by two different logics", () => {
    assert.deepEqual(rowOf("tgt:ad", "distinguishedName")!.mechanisms, ["C", "E", "D"]);
    const feeders = m.edges.filter((e) => e.to === "tgt:ad|distinguishedName");
    assert.equal(feeders.length, 2);
    const named = feeders.find((e) => e.from.startsWith("trp:t-dn@"))!;
    assert.deepEqual(named.mechanisms, ["C", "E"]);
    assert.ok(feeders.some((e) => e.from.startsWith("inlp:") && e.mechanisms?.join() === "D"));
  });

  it("nested transform references are resolved and listed", () => {
    const dn = node("trp:t-dn@ad:distinguishedName")!;
    assert.deepEqual(dn.logic!.nested, ["Department OU"]);
    const up = rows(lineage(m, "tgt:ad|distinguishedName", (e) => !e.mechanisms || e.mechanisms.includes("C")).up);
    assert.ok(up.includes("identity|department"), "department comes through the nested Department OU lookup");
    assert.ok(up.includes("identity|displayName"));
    assert.ok(up.includes("src:wd|DEPARTMENT"), "and back to the Workday source attribute");
  });

  it("generator templates give inferred inputs", () => {
    const e = m.edges.filter((x) => x.to === "rulep:Create Unique LDAP Attribute");
    assert.deepEqual(e.map((x) => x.from).sort(), ["identity|firstname", "identity|lastname"]);
    assert.ok(e.every((x) => x.inferred));
  });

  it("static values are kept, secrets masked", () => {
    assert.equal(rowOf("tgt:ad", "description")!.staticValue, "Disabled by ISC");
    assert.equal(rowOf("tgt:ad", "password")!.staticValue, "••••••");
  });
});

describe("Q4 — what depends on a source attribute", () => {
  it("Workday FIRST_NAME reaches firstname, displayName and the AD accounts built from them", () => {
    const down = rows(lineage(m, "src:wd|FIRST_NAME").down);
    for (const p of ["identity|firstname", "identity|displayName", "tgt:ad|givenName", "tgt:ad|sAMAccountName", "tgt:ad|mail", "tgt:ad|distinguishedName"]) {
      assert.ok(down.includes(p), `${p} expected downstream`);
    }
    assert.ok(!down.includes("tgt:snow|email"), "ServiceNow email does not depend on the first name");
  });
});

describe("attribute sync", () => {
  it("merges with policies and keeps disabled entries visible", () => {
    assert.deepEqual(rowOf("tgt:ad", "givenName")!.mechanisms, ["C", "S"]);
    assert.deepEqual(rowOf("tgt:ad", "department")!.mechanisms, ["U", "S"]);
    assert.equal(rowOf("tgt:ad", "physicalDeliveryOfficeName")!.syncDisabled, true);
    assert.ok(!m.edges.some((e) => e.to === "tgt:ad|physicalDeliveryOfficeName"));
  });
});

describe("Q6 / Q7 — checks", () => {
  it("flags unmapped, never provisioned, round trips and drift", () => {
    assert.deepEqual(checks("UNMAPPED_ATTRIBUTE"), ["identity|costCenter"]);
    assert.ok(checks("NEVER_PROVISIONED").includes("identity|startDate"));
    assert.ok(!checks("NEVER_PROVISIONED").includes("identity|email"));
    assert.ok(!checks("NEVER_PROVISIONED").includes("identity|department"), "department reaches AD through the DN transform and sync");
    assert.ok(checks("ROUND_TRIP").includes("tgt:ad|mail"));
    assert.equal(rowOf("tgt:ad", "mail")!.roundTrip, "src:ad|mail");
    assert.deepEqual(checks("UNKNOWN_SOURCE_ATTRIBUTE"), ["src:ctr|company"]);
    assert.ok(checks("UNRESOLVED_TRANSFORM").length === 1);
    assert.deepEqual(checks("UNKNOWN_IDENTITY_ATTRIBUTE"), ["identity|employeeType"]);
  });
});

describe("explainTransform", () => {
  const cases: [unknown, string, Record<string, string | number>][] = [
    [{ type: "firstValid", attributes: { values: [{ type: "accountAttribute", attributes: { sourceName: "AD", attributeName: "mail" } }, "x"] } }, "firstValid", { list: 'AD.mail, "x"' }],
    [{ type: "lookup", attributes: { table: { a: "1", b: "2", default: "z" } } }, "lookupDefault", { input: "its input", count: 2, def: '"z"' }],
    [{ type: "dateFormat", attributes: { inputFormat: "MM/dd/yyyy", outputFormat: "ISO8601" } }, "dateFormat", { input: "its input", from: "MM/dd/yyyy", to: "ISO8601" }],
    [{ type: "conditional", attributes: { expression: "$a eq x", positiveCondition: "yes", negativeCondition: "no" } }, "conditional", { expr: "$a eq x", yes: '"yes"', no: '"no"' }],
    [{ type: "replace", attributes: { regex: "[^a-z]", replacement: "" } }, "replace", { input: "its input", regex: "[^a-z]", replacement: "" }],
    [{ type: "somethingNew", attributes: {} }, "unknown", { type: "somethingNew" }],
  ];
  for (const [def, key, params] of cases) {
    it(String((def as { type: string }).type), () => assert.deepEqual(explainTransform(def, "its input"), { key: `visualizer.isc.explain.${key}`, params }));
  }
});

describe("rules (batch 3)", () => {
  it("IdentityAttribute rule: link reads come from the authoritative source of the calling profile", () => {
    const rule = node("rule:LCS Calculation")!;
    assert.equal(rule.logic!.ruleOrigin, "cloud");
    assert.equal(rule.logic!.ruleType, "IdentityAttribute");
    assert.deepEqual(rule.logic!.ruleReturnedValues, ["inactive", "prehire", "active"]);
    const up = rows(lineage(m, ID("cloudLifecycleState"), byProfile("ip-emp")).up);
    assert.deepEqual(up, ["identity|cloudLifecycleState", "src:wd|HIRE_DATE", "src:wd|TERMINATION_DATE"]);
    const e = m.edges.find((x) => x.from === "src:wd|HIRE_DATE" && x.to === "rule:LCS Calculation")!;
    assert.equal(e.inferred, true);
    assert.deepEqual(e.profileIds, ["ip-emp"]);
  });

  it("generator rule: identity and cross-source reads, dynamic call reported", () => {
    const rule = node("rulep:AD - Office Code")!;
    const up = rows(lineage(m, "tgt:ad|extensionAttribute1").up);
    assert.ok(up.includes("identity|department"));
    assert.ok(up.includes("src:wd|LOCATION"), "idn.getAccountAttribute(\"Workday\", …, \"LOCATION\")");
    assert.equal(rule.logic!.ruleDynamicCalls!.length, 1);
    assert.ok(checks("RULE_DYNAMIC_INPUTS").includes("rulep:AD - Office Code"));
    const e = m.edges.find((x) => x.from === "identity|department" && x.to === "rulep:AD - Office Code")!;
    assert.deepEqual(e.mechanisms, ["C"]);
  });

  it("a rule missing from a successful export is flagged as unavailable", () => {
    assert.equal(node("rulep:Create Unique LDAP Attribute")!.logic!.ruleOrigin, "unavailable");
    assert.ok(checks("RULE_SOURCE_UNAVAILABLE").includes("rulep:Create Unique LDAP Attribute"));
  });

  it("without an export, rules are simply not loaded (no check)", () => {
    const noExport = buildIdentityModel({ ...ACME, rules: [], cloudRulesExported: false });
    assert.equal(noExport.nodes.find((n) => n.id === "rule:LCS Calculation")!.logic!.ruleOrigin, "notLoaded");
    assert.equal(noExport.checks.filter((c) => c.code === "RULE_SOURCE_UNAVAILABLE").length, 0);
  });
});

describe("robustness", () => {
  it("survives empty and malformed input", () => {
    const empty = buildIdentityModel({ sources: [], identityProfiles: [], identityAttributes: [], transforms: [], schemasBySource: {}, provisioningPoliciesBySource: {}, attributeSyncBySource: {} });
    assert.equal(empty.stats.edges, 0);
    const odd = buildIdentityModel({
      ...ACME,
      identityProfiles: [{ raw: { id: "p", identityAttributeConfig: { attributeTransforms: [{ identityAttributeName: "x", transformDefinition: null }, {}] } } }],
      provisioningPoliciesBySource: { ad: [{ raw: { usageType: "CREATE", fields: [{}, { name: "n" }] } }] },
    });
    assert.ok(odd.nodes.length > 0);
  });

  it("does not loop on circular transform references", () => {
    const loop = buildIdentityModel({
      ...ACME,
      transforms: [
        { id: "a", name: "A", raw: { id: "a", name: "A", type: "lower", attributes: { input: { type: "reference", attributes: { id: "B" } } } } },
        { id: "b", name: "B", raw: { id: "b", name: "B", type: "upper", attributes: { input: { type: "reference", attributes: { id: "A" } } } } },
      ],
      identityProfiles: [{ raw: { id: "p", identityAttributeConfig: { attributeTransforms: [{ identityAttributeName: "x", transformDefinition: { type: "reference", attributes: { id: "A" } } }] } } }],
    });
    assert.ok(loop.nodes.some((n) => n.title === "A"));
  });
});

describe("large tenant", () => {
  it("80 sources, 400 transforms, 3 profiles, 150 attributes: built well under the 200 ms target", () => {
    const input = bigTenant();
    buildIdentityModel(input); // échauffement (JIT)
    const t = performance.now();
    const big = buildIdentityModel(input);
    const ms = performance.now() - t;
    assert.ok(ms < 200, `built in ${Math.round(ms)} ms`);
    assert.equal(big.stats.profiles, 3);
    assert.equal(big.stats.identityAttributes, 150);
    assert.ok(big.stats.edges > 3000);
    // Un transform référencé par un autre est bien résolu en profondeur.
    const up = lineage(big, "identity|attr1").up;
    assert.ok([...up].some((p) => p.startsWith("src:s")), "attr1 reaches an HR source attribute");
  });
});
