import { test } from "node:test";
import assert from "node:assert/strict";
import { KITS, otherFeatureFolders, packFolders, SHARED_FOLDER, sharedKeys, usedElsewhere } from "./definitions";
import { authDefinitionSchema } from "../../schemas/authDefinition.schema";
import { createSolutionSchema } from "../../schemas/solution.schema";

test("kit auth methods and solutions are valid", () => {
  for (const kit of Object.values(KITS)) {
    assert.doesNotThrow(() => authDefinitionSchema.parse(kit.authMethod.definition), kit.key);
    assert.doesNotThrow(() => createSolutionSchema.parse({ ...kit.solution, authMethodId: "x" }), kit.key);
  }
});

test("shared calls: only the ISC lists read by both the visualizer and the comparator", () => {
  assert.deepEqual(sharedKeys(KITS.isc).sort(), ["isc.identityAttributes.list", "isc.identityProfiles.list", "isc.sources.list", "isc.transforms.list"]);
  assert.deepEqual(sharedKeys(KITS.saviynt), []);
  assert.ok(usedElsewhere("comparator").has("isc.sources.list"));
  assert.ok(!usedElsewhere("comparator").has("isc.workflows.list"));
  assert.deepEqual(otherFeatureFolders("comparator"), ["Identity model (visualizer)"]);
  assert.equal(packFolders(KITS.isc)[0], SHARED_FOLDER);
});

test("a shared call has one definition across features (merging them is safe)", () => {
  for (const kit of Object.values(KITS)) {
    for (const cle of sharedKeys(kit)) {
      const defs = kit.features.flatMap((f) => f.catalog).filter((c) => c.capability.cle === cle).map((c) => JSON.stringify(c));
      assert.equal(new Set(defs).size, 1, cle);
    }
  }
});
