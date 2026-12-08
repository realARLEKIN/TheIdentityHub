import { test } from "node:test";
import assert from "node:assert/strict";
import { pushRecent, suggestPairs } from "./activeClient";

test("récents : le dernier en tête, sans doublon, trois au plus", () => {
  assert.deepEqual(pushRecent([], "a"), ["a"]);
  assert.deepEqual(pushRecent(["a", "b", "c"], "b"), ["b", "a", "c"]);
  assert.deepEqual(pushRecent(["a", "b", "c"], "d"), ["d", "a", "b"]);
  assert.deepEqual(pushRecent(["a"], ""), ["a"]);
});

test("paires du comparateur : seulement au sein d'une même Solution", () => {
  const env = (id: string, solutionId: string) => ({ id, solutionId, classification: id });
  const ids = (envs: ReturnType<typeof env>[]) => suggestPairs(envs).map(([a, b]) => `${a.id}-${b.id}`);
  assert.deepEqual(ids([env("dev", "isc"), env("prod", "isc")]), ["dev-prod"]);
  assert.deepEqual(ids([env("dev", "isc"), env("prod", "sav")]), []);
  assert.deepEqual(ids([env("dev", "isc"), env("sav", "sav"), env("test", "isc"), env("prod", "isc")]), ["dev-test", "dev-prod", "test-prod"]);
});
