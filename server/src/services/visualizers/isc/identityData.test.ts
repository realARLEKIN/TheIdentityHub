import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregateScan, analyzeIdentity, evaluateTransform, prepareProfile, type EvalContext } from "./identityData";

const ctx = (over: Partial<EvalContext> = {}): EvalContext => ({
  accounts: new Map([["wd", { FIRST_NAME: "Élodie ", LAST_NAME: "Durand", EMAIL: "Elodie.Durand@Acme.com", STATUS: "Active" }]]),
  sourceIdByName: new Map([["Workday", "wd"]]),
  identity: { firstname: "Élodie", lastname: "Durand" },
  transforms: new Map([["Lower", { type: "lower", attributes: {} }]]),
  ...over,
});

test("evaluateTransform : transforms simples recalculés", () => {
  const acc = (attributeName: string) => ({ type: "accountAttribute", attributes: { sourceName: "Workday", attributeName } });
  assert.deepEqual(evaluateTransform({ type: "lower", attributes: { input: acc("EMAIL") } }, ctx()), { ok: true, value: "elodie.durand@acme.com" });
  assert.deepEqual(evaluateTransform({ type: "trim", attributes: { input: acc("FIRST_NAME") } }, ctx()), { ok: true, value: "Élodie" });
  assert.deepEqual(
    evaluateTransform({ type: "lookup", attributes: { input: acc("STATUS"), table: { Active: "active", default: "unknown" } } }, ctx()),
    { ok: true, value: "active" }
  );
  assert.deepEqual(
    evaluateTransform({ type: "concat", attributes: { values: [{ type: "identityAttribute", attributes: { name: "firstname" } }, ".", { type: "identityAttribute", attributes: { name: "lastname" } }] } }, ctx()),
    { ok: true, value: "Élodie.Durand" }
  );
  assert.deepEqual(
    evaluateTransform({ type: "static", attributes: { value: "$f.$l", f: { type: "identityAttribute", attributes: { name: "firstname" } }, l: "x" } }, ctx()),
    { ok: true, value: "Élodie.x" }
  );
  assert.deepEqual(evaluateTransform({ type: "decomposeDiacriticalMarks", attributes: { input: "Élodie" } }, ctx()), { ok: true, value: "Elodie" });
  // Référence : l'entrée implicite passe au transform nommé.
  assert.deepEqual(evaluateTransform({ type: "reference", attributes: { id: "Lower", input: acc("EMAIL") } }, ctx()), { ok: true, value: "elodie.durand@acme.com" });
});

test("evaluateTransform : règles et Velocity complexes non évalués", () => {
  assert.equal(evaluateTransform({ type: "rule", attributes: { name: "Gen" } }, ctx()).ok, false);
  assert.equal(evaluateTransform({ type: "static", attributes: { value: "#if($a)x#end" } }, ctx()).ok, false);
  assert.equal(evaluateTransform({ type: "usernameGenerator", attributes: {} }, ctx()).ok, false);
  assert.equal(evaluateTransform({ type: "reference", attributes: { id: "Missing" } }, ctx()).ok, false);
});

test("analyzeIdentity : origine, identité, cibles (sync, update, création)", () => {
  const prep = prepareProfile(
    {
      sources: [{ id: "wd", name: "Workday" }, { id: "ad", name: "AD" }, { id: "sn", name: "SNOW" }],
      identityAttributes: [{ name: "email", displayName: "Email" }],
      transforms: [{ id: "t1", name: "Lower", type: "lower", raw: { id: "t1", name: "Lower", type: "lower", attributes: {} } }],
      identityProfiles: [
        {
          id: "p1",
          raw: {
            id: "p1",
            identityAttributeConfig: {
              attributeTransforms: [
                { identityAttributeName: "email", transformDefinition: { type: "reference", attributes: { id: "Lower", sourceName: "Workday", attributeName: "EMAIL" } } },
                { identityAttributeName: "department", transformDefinition: { type: "accountAttribute", attributes: { sourceName: "Workday", attributeName: "DEPT" } } },
                { identityAttributeName: "uid", transformDefinition: { type: "rule", attributes: { name: "Gen" } } },
              ],
            },
          },
        },
      ],
      provisioningPoliciesBySource: {
        sn: [{ usageType: "CREATE", raw: { usageType: "CREATE", fields: [{ name: "department", transform: { type: "identityAttribute", attributes: { name: "department" } } }] } }],
        ad: [{ usageType: "UPDATE", raw: { usageType: "UPDATE", fields: [{ name: "displayName", transform: { type: "identityAttribute", attributes: { name: "email" } } }] } }],
      },
      attributeSyncBySource: { ad: { attributes: [{ name: "email", target: "mail", enabled: true }, { name: "department", target: "department", enabled: false }] } },
    },
    "p1"
  );
  const an = analyzeIdentity(
    prep,
    { id: "i1", name: "John", attributes: { email: "john.doe@acme.com", department: "Finance", uid: "jdoe" } },
    [
      { id: "a1", sourceId: "wd", attributes: { EMAIL: "John.Doe@Acme.com", DEPT: "Finance", COST: "1" } },
      { id: "a2", sourceId: "ad", attributes: { mail: "jdoe@acme.com", displayName: "john.doe@acme.com" } },
      { id: "a3", sourceId: "sn", attributes: { department: "Accounting" } },
    ]
  );
  const row = (a: string) => an.rows.find((r) => r.attr === a)!;
  assert.equal(row("email").identity.status, "ok");
  assert.equal(row("email").origin?.value, "John.Doe@Acme.com");
  assert.equal(row("email").transform?.type, "lower");
  const mail = row("email").targets.find((t) => t.attribute === "mail")!;
  assert.equal(mail.status, "bad");
  assert.deepEqual(mail.mechanisms, ["S"]);
  assert.equal(row("email").targets.find((t) => t.attribute === "displayName")!.status, "ok");
  assert.equal(row("department").targets.length, 1, "sync désactivée ignorée");
  assert.equal(row("department").targets[0].status, "drift");
  assert.equal(row("uid").identity.status, "calc");
  assert.deepEqual(an.accounts.find((a) => a.sourceId === "wd")!.used.sort(), ["DEPT", "EMAIL"]);

  const scan = aggregateScan([an, an], 6);
  const dept = scan.rows.find((r) => r.attr === "department")!.cells.find((c) => c.column === "tgt:sn|department")!;
  assert.equal(dept.counts.drift, 2);
  assert.equal(dept.issues[0].name, "John");
});
