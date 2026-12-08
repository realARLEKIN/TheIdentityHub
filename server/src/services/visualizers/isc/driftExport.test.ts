import { test } from "node:test";
import assert from "node:assert/strict";
import { driftRows, driftSummary, type DriftFilter, type IdentityAnalysis } from "./identityData";

const an = (id: string, deptAd: "ok" | "bad", snowStatus: "ok" | "drift"): IdentityAnalysis => ({
  identity: { id, name: `Person ${id}`, employeeNumber: `E${id}`, email: `${id}@acme.com`, lifecycleState: "active", profileName: "Employees" },
  accounts: [
    { id: `ad-${id}`, name: `ad_${id}`, sourceId: "src-ad", sourceName: "Active Directory", disabled: false, attributes: {}, used: [] },
    { id: `sn-${id}`, name: `sn_${id}`, sourceId: "src-snow", sourceName: "ServiceNow", disabled: false, attributes: {}, used: [] },
  ],
  counts: { ok: 0, bad: 0, drift: 0, calc: 0, none: 0 },
  rows: [
    {
      attr: "department",
      displayName: "Department",
      origin: { sourceId: "src-wd", sourceName: "Workday", attribute: "DEPARTMENT", value: "Finance", port: "p0" },
      transform: null,
      identity: { value: "Finance", status: "ok", port: "pi" },
      targets: [
        { sourceId: "src-ad", sourceName: "Active Directory", attribute: "department", mechanisms: ["U"], port: "p-ad", value: deptAd === "ok" ? "Finance" : "Accounting", expected: "Finance", status: deptAd, reason: deptAd === "bad" ? { code: "differs", params: { value: "Accounting" } } : undefined },
        { sourceId: "src-snow", sourceName: "ServiceNow", attribute: "department", mechanisms: ["C"], port: "p-sn", value: snowStatus === "ok" ? "Finance" : "R&D", expected: "Finance", status: snowStatus },
      ],
    },
  ],
});
const analyses = [an("1", "bad", "ok"), an("2", "ok", "drift"), an("3", "ok", "ok")];
const f = (o: Partial<DriftFilter> = {}): DriftFilter => ({ scope: "drifts", sources: null, includeIdentity: true, includeValues: true, cell: null, ...o });

test("drift rows: only mismatches and drifts by default, one row per identity × attribute × target", () => {
  const { rows, truncated } = driftRows(analyses, f());
  assert.equal(truncated, false);
  assert.deepEqual(rows.map((r) => [r.identityName, r.target?.sourceName, r.status]), [["Person 1", "Active Directory", "bad"], ["Person 2", "ServiceNow", "drift"]]);
  const r = rows[0];
  assert.equal(r.account, "ad_1");
  assert.equal(r.targetValue, "Accounting");
  assert.equal(r.expected, "Finance");
  assert.equal(r.originSource, "Workday");
  assert.deepEqual(r.mechanisms, ["U"]);
  assert.equal(r.employeeNumber, "E1");
});

test("drift rows: everything compared includes matches and the identity-vs-origin rows", () => {
  const { rows } = driftRows(analyses, f({ scope: "all" }));
  assert.equal(rows.length, 9);
  assert.equal(rows.filter((r) => r.target === null).length, 3);
});

test("drift rows: target-source filter, identity column toggle and single cell", () => {
  assert.deepEqual(driftRows(analyses, f({ scope: "all", sources: ["src-snow"], includeIdentity: false })).rows.map((r) => r.target?.sourceId), ["src-snow", "src-snow", "src-snow"]);
  assert.deepEqual(driftRows(analyses, f({ sources: ["src-ad"] })).rows.map((r) => r.identityName), ["Person 1"]);
  assert.deepEqual(driftRows(analyses, f({ scope: "all", cell: { attr: "department", column: "identity" } })).rows.map((r) => r.target), [null, null, null]);
});

test("drift rows: without values, no attribute value, employee number, e-mail or reason", () => {
  const r = driftRows(analyses, f({ includeValues: false })).rows[0];
  assert.equal(r.identityName, "Person 1");
  for (const k of ["originValue", "identityValue", "targetValue", "expected", "employeeNumber", "email", "reason"] as const) assert.equal(r[k], undefined, k);
  assert.equal(JSON.stringify(r).includes("Accounting"), false);
});

test("drift rows: capped, and the cap is reported", () => {
  const { rows, truncated } = driftRows(analyses, f({ scope: "all" }), 4);
  assert.equal(rows.length, 4);
  assert.equal(truncated, true);
});

test("drift summary: rates per attribute × column, filtered, no names", () => {
  const s = driftSummary(analyses, f({ sources: ["src-ad"], includeIdentity: false }));
  assert.equal(s.length, 1);
  assert.equal(s[0].sourceName, "Active Directory");
  assert.deepEqual([s[0].counts.ok, s[0].counts.bad], [2, 1]);
  assert.equal("issues" in s[0], false);
});
