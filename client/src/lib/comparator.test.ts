import { test } from "node:test";
import assert from "node:assert/strict";
import { applyInventoryEvent, type InventoryType } from "./comparator";

const type = (typeId: string, extra: Partial<InventoryType> = {}): InventoryType => ({
  typeId,
  key: typeId,
  label: typeId,
  writeStatus: "supported",
  writeEnabled: true,
  counts: { same: 0, diff: 0, onlyLeft: 0, onlyRight: 0 },
  rows: [],
  ...extra,
});

test("suivi au fil de l'eau : annonce, types prêts dans le désordre, fin", () => {
  let inv = applyInventoryEvent(null, { type: "start", environments: { left: "A", right: "B" }, types: [type("a", { pending: true }), type("b", { pending: true })] });
  assert.deepEqual(inv?.types.map((x) => x.pending), [true, true]);
  inv = applyInventoryEvent(inv, { type: "type", data: type("b", { counts: { same: 1, diff: 2, onlyLeft: 0, onlyRight: 0 } }) });
  assert.deepEqual(inv?.types.map((x) => [x.typeId, Boolean(x.pending)]), [["a", true], ["b", false]]);
  assert.equal(inv?.types[1].counts.diff, 2);
  inv = applyInventoryEvent(inv, { type: "done", calls: 4, durationMs: 10, comparedAt: "2026-01-01T00:00:00Z" });
  assert.equal(inv?.calls, 4);
  assert.equal(inv?.types[0].pending, true);
});

test("suivi : un type sans annonce préalable ne crée rien", () => {
  assert.equal(applyInventoryEvent(null, { type: "type", data: type("a") }), null);
});
