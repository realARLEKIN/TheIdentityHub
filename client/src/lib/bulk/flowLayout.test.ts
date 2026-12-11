import { test } from "node:test";
import assert from "node:assert/strict";
import type { BulkStep } from "../types";
import { layoutFlow, NODE_W } from "./flowLayout";

const base = { mappings: [], outputs: [], onError: "stopRow" as const };
const appel = (id: string): BulkStep => ({ ...base, target: { kind: "request", id } });

test("une chaîne simple : un + avant chaque étape et avant la fin", () => {
  const l = layoutFlow([appel("a"), appel("b")]);
  assert.equal(l.cards.length, 2);
  assert.deepEqual(l.slots.map((s) => `${s.liste}:${s.index}`), [":0", ":1", ":2"]);
  assert.ok(l.end && l.end.y > l.cards[1].y);
});

test("une condition place ses branches côte à côte et garde un + par branche vide", () => {
  const l = layoutFlow([
    {
      ...base,
      target: { kind: "condition", left: "{x}", operator: "isEmpty", right: "", then: [appel("a")], else: [] },
    },
  ]);
  const a = l.cards.find((c) => c.path === "0.then.0")!;
  assert.ok(a.x + NODE_W / 2 < l.width / 2, "la branche Vrai est à gauche");
  assert.deepEqual(
    l.slots.map((s) => `${s.liste}:${s.index}`),
    [":0", "0.then:0", "0.then:1", "0.else:0", ":1"]
  );
});

test("deux branches arrêtées : pas de fin commune", () => {
  const stop: BulkStep = { ...base, target: { kind: "stop", outcome: "skipped" } };
  const l = layoutFlow([{ ...base, target: { kind: "condition", left: "", operator: "isEmpty", right: "", then: [stop], else: [stop] } }]);
  assert.equal(l.end, null);
});
