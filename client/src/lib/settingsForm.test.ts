import { test } from "node:test";
import assert from "node:assert/strict";
import { bornerEntier, champsModifies, type SettingsDraft } from "./settingsForm";

const saved: SettingsDraft = {
  primaryColor: "#2563eb",
  uiContrast: "soft",
  confirmMethods: ["POST", "DELETE"],
  maxIterationItems: 0,
  defaultPageSize: 50,
  supervisionConcurrency: 4,
  bulkConcurrency: 4,
};

test("only fields that really changed count", () => {
  assert.deepEqual(champsModifies(saved, { primaryColor: "#2563EB", confirmMethods: ["DELETE", "POST"] }), []);
  assert.deepEqual(champsModifies(saved, { uiContrast: "strong", defaultPageSize: 50, bulkConcurrency: 8 }), [
    "uiContrast",
    "bulkConcurrency",
  ]);
});

test("integers are clamped, unreadable input falls back", () => {
  assert.equal(bornerEntier("40", 1, 16, 4), 16);
  assert.equal(bornerEntier("2.7", 1, 16, 4), 2);
  assert.equal(bornerEntier("", 1, 16, 4), 4);
  assert.equal(bornerEntier("abc", 0, Infinity, 7), 7);
});
