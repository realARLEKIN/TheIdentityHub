import { test } from "node:test";
import assert from "node:assert/strict";
import { syncCandidates, syncGroups } from "./iscSync";
import type { IscScanCell } from "./visualizers";

const counts = (bad: number, drift = 0) => ({ ok: 0, bad, drift, calc: 0, none: 0 });
const cell = (attr: string, column: string, sourceId: string | null, issues: string[], extra: Partial<IscScanCell> = {}): IscScanCell => ({
  attr,
  column,
  label: column,
  sourceId,
  sourceName: sourceId,
  mechanisms: ["U"],
  counts: counts(issues.length),
  issues: issues.map((id) => ({ id, name: id.toUpperCase(), status: "bad" as const })),
  ...extra,
});

test("synchronisation : cibles en écart seulement, identités fusionnées sans doublon", () => {
  const rows = [
    { attr: "email", cells: [cell("email", "identity", null, ["z"]), cell("email", "tgt:ad|mail", "ad", ["b", "a"], { mechanisms: ["S"] }), cell("email", "tgt:ldap|mail", "ldap", ["a"])] },
    { attr: "dept", displayName: "Department", cells: [cell("dept", "tgt:ad|department", "ad", ["c"], { counts: counts(300) })] },
    { attr: "title", cells: [cell("title", "identity", null, ["z"]), cell("title", "tgt:ad|title", "ad", [])] },
  ];
  const groups = syncGroups(rows);
  assert.deepEqual(groups.map((g) => [g.attr, g.label, g.identities.length, g.truncated, g.bySync]), [
    ["email", "email", 2, false, true],
    ["dept", "Department", 1, true, false],
  ]);
  assert.deepEqual(syncCandidates(groups, ["email", "dept"]).map((x) => x.id), ["a", "b", "c"]);
  assert.deepEqual(syncCandidates(groups, ["dept"]).map((x) => x.id), ["c"]);
  // Colonne masquée par le filtre des sources : l'attribut n'est plus proposé.
  assert.deepEqual(syncGroups(rows, (c) => c.sourceId !== "ad").map((g) => g.attr), ["email"]);
});
