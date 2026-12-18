import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregateScan, analyzeIdentity, evaluateTransform, prepareProfile, previewBody, readPreview, referencedIdentities, type EvalContext } from "./identityData";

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

test("evaluateTransform : trace d'une chaîne lookup → concat → firstValid", () => {
  const acct = (n: string) => ({ type: "accountAttribute", attributes: { sourceName: "Workday", attributeName: n } });
  const def = {
    type: "firstValid",
    attributes: {
      values: [
        { type: "rule", attributes: { name: "Custom" } },
        { type: "concat", attributes: { values: [{ type: "lookup", attributes: { input: acct("STATUS"), table: { Active: "A" } } }, "-", acct("LAST_NAME")] } },
      ],
    },
  };
  // Sans trace : on s'arrête à la première étape non recalculable.
  assert.equal(evaluateTransform(def, ctx()).ok, false);
  const trace: import("./identityData").TraceNode[] = [];
  const r = evaluateTransform(def, ctx(), undefined, 0, trace);
  // Le résultat reste inconnu (la règle aurait pu gagner)…
  assert.equal(r.ok, false);
  // … mais la trace montre toute la chaîne avec les valeurs réelles.
  const [root] = trace;
  assert.equal(root.type, "firstValid");
  assert.equal(root.children![0].error?.code, "rule");
  const concat = root.children![1];
  assert.equal(concat.value, "A-Durand");
  assert.deepEqual(concat.children!.map((c) => c.value), ["A", "-", "Durand"]);
  assert.equal(concat.children![0].children![0].label, "Workday.STATUS");

  // Étape non recalculable APRÈS la première valeur valide : jamais atteinte, le résultat est connu.
  const after = { type: "firstValid", attributes: { values: [acct("LAST_NAME"), { type: "rule", attributes: { name: "X" } }] } };
  assert.deepEqual(evaluateTransform(after, ctx(), undefined, 0, []), { ok: true, value: "Durand" });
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
  assert.equal(row("email").identity.trace, undefined, "pas de trace pendant un balayage");
  const traced = analyzeIdentity(prep, { id: "i1", name: "John", attributes: { email: "john.doe@acme.com" } }, [{ id: "a1", sourceId: "wd", attributes: { EMAIL: "John.Doe@Acme.com" } }], { trace: true });
  // Entrée implicite de la correspondance d'abord, puis le transform appliqué.
  assert.deepEqual(traced.rows.find((r) => r.attr === "email")!.identity.trace!.map((n) => [n.type, n.value]), [["accountAttribute", "John.Doe@Acme.com"], ["reference", "john.doe@acme.com"]]);
  assert.equal(traced.rows.find((r) => r.attr === "email")!.identity.trace![1].children![0].type, "lower", "référence suivie");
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

test("previewBody / readPreview : vérification par l'aperçu d'identité d'ISC", () => {
  const prep = prepareProfile(
    {
      sources: [{ id: "wd", name: "Workday" }],
      identityAttributes: [],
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
                { identityAttributeName: "city", transformDefinition: { type: "upper", attributes: { input: "paris" } } },
                { identityAttributeName: "title", transformDefinition: { type: "accountAttribute", attributes: { sourceName: "Workday", attributeName: "TITLE" } } },
              ],
            },
          },
        },
      ],
      provisioningPoliciesBySource: {},
      attributeSyncBySource: {},
    },
    "p1"
  );
  // Seules les correspondances acceptées par l'aperçu partent, telles quelles.
  const body = previewBody(prep, "i1");
  assert.deepEqual(body.identityAttributeConfig.attributeTransforms.map((t) => t.identityAttributeName), ["email", "department", "uid", "title"]);
  const an = analyzeIdentity(prep, { id: "i1", name: "John", attributes: { email: "john@acme.com", department: "Sales", uid: "jdoe", city: "PARIS", title: "CEO" } }, [
    { id: "a1", sourceId: "wd", attributes: { EMAIL: "John@Acme.com", DEPT: "Finance", TITLE: "CEO" } },
  ]);
  const res = readPreview(prep, an, {
    previewAttributes: [
      { name: "email", value: "john@acme.com" },
      { name: "department", value: "Finance", previousValue: "Sales" },
      { name: "uid", value: "jdoe" },
      { name: "title", value: null, errorMessages: [{ locale: "en-US", text: "Source not found" }] },
    ],
  });
  const v = Object.fromEntries(res.map((r) => [r.attr, r]));
  assert.equal(v.email.verdict, "agree");
  assert.equal(v.department.verdict, "agree");
  assert.equal(v.department.identityMatches, false, "ISC confirme l'écart : l'identité n'est pas à jour");
  assert.equal(v.uid.verdict, "iscOnly", "règle : seule ISC sait la calculer");
  assert.equal(v.uid.identityMatches, true);
  assert.equal(v.city.verdict, "notPreviewable");
  assert.deepEqual(v.title.errors, ["Source not found"]);
  assert.equal(readPreview(prep, an, { previewAttributes: [{ name: "email", value: "other@acme.com" }] }).find((r) => r.attr === "email")!.verdict, "disagree");
  // Réponse telle que le catalogue la rend (mapping { raw: "." })
  assert.equal(readPreview(prep, an, { raw: { previewAttributes: [{ name: "email", value: "john@acme.com" }] } }).find((r) => r.attr === "email")!.verdict, "agree");
});

test("evaluateTransform : e164phone (exemples de la documentation SailPoint)", () => {
  assert.deepEqual(evaluateTransform({ type: "e164phone", attributes: { input: "779.284.2727" } }, ctx()), { ok: true, value: "+17792842727" });
  assert.deepEqual(evaluateTransform({ type: "e164phone", attributes: { input: "512-777-2222" } }, ctx()), { ok: true, value: "+15127772222" });
  assert.deepEqual(evaluateTransform({ type: "e164phone", attributes: { input: "06 12 34 56 78", defaultRegion: "FR" } }, ctx()), { ok: true, value: "+33612345678" });
  assert.deepEqual(evaluateTransform({ type: "e164phone", attributes: { input: "12" } }, ctx()), { ok: true, value: null }, "numéro invalide → null");
});

test("getReferenceIdentityAttribute : manager et uid nommé", () => {
  const ref = (uid: string, attributeName: string) => ({ type: "rule", attributes: { name: "Cloud Services Deployment Utility", operation: "getReferenceIdentityAttribute", uid, attributeName } });
  const refs = new Map<string, Record<string, unknown> | null>([["manager", { email: "boss@acme.com" }], ["uid:corporate.admin", { phone: "+15550000" }]]);
  assert.deepEqual(evaluateTransform(ref("manager", "email"), ctx({ references: refs })), { ok: true, value: "boss@acme.com" });
  assert.deepEqual(evaluateTransform(ref("corporate.admin", "phone"), ctx({ references: refs })), { ok: true, value: "+15550000" });
  assert.deepEqual(evaluateTransform(ref("manager", "email"), ctx({ references: new Map([["manager", null]]) })), { ok: true, value: null }, "pas de manager → null");
  assert.equal((evaluateTransform(ref("manager", "email"), ctx()) as { reason: { code: string } }).reason.code, "referenceNotLoaded");
  const trace: import("./identityData").TraceNode[] = [];
  evaluateTransform(ref("manager", "email"), ctx({ references: refs }), undefined, 0, trace);
  assert.equal(trace[0].label, "manager.email");

  const prep = prepareProfile(
    {
      sources: [],
      identityAttributes: [],
      transforms: [{ id: "t9", name: "Mgr phone", type: "rule", raw: { id: "t9", name: "Mgr phone", ...ref("corporate.admin", "phone") } }],
      identityProfiles: [{ id: "p1", raw: { id: "p1", identityAttributeConfig: { attributeTransforms: [{ identityAttributeName: "managerEmail", transformDefinition: ref("manager", "email") }] } } }],
      provisioningPoliciesBySource: {},
      attributeSyncBySource: {},
    },
    "p1"
  );
  assert.deepEqual(referencedIdentities(prep), { manager: true, uids: ["corporate.admin"] });
});
