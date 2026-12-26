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

test("shared calls: only the reads used by several features (identity model, comparator, schedules, specifications)", () => {
  assert.deepEqual(sharedKeys(KITS.isc).sort(), ["isc.accessProfiles.list", "isc.forms.list", "isc.governanceGroups.list", "isc.identityAttributes.list", "isc.identityProfiles.list", "isc.launchers.list", "isc.lifecycleStates.list", "isc.roles.list", "isc.sources.list", "isc.transforms.list", "isc.workflows.list"]);
  assert.deepEqual(sharedKeys(KITS.saviynt).sort(), ["sav.connections.get", "sav.connections.list", "sav.endpoints.list", "sav.rules.technical.list", "sav.rules.userUpdate.list", "sav.securitySystems.list"]);
  assert.ok(usedElsewhere("comparator").has("isc.sources.list"));
  // Les workflows servent aussi à l'agenda : retirer le comparateur ne doit pas les supprimer.
  assert.ok(usedElsewhere("comparator").has("isc.workflows.list"));
  assert.ok(usedElsewhere("schedules").has("isc.sources.list") && !usedElsewhere("schedules").has("isc.sources.schedules"));
  assert.deepEqual(otherFeatureFolders("comparator"), ["Identity model (visualizer)", "Background schedules (visualizer)", "Specifications"]);
  assert.ok(KITS.saviynt.features.some((f) => f.key === "schedules" && f.catalog.some((c) => c.capability.key === "sav.jobSchedules.list")));
  assert.equal(packFolders(KITS.isc)[0], SHARED_FOLDER);
});

test("a shared call has one definition across features (merging them is safe)", () => {
  for (const kit of Object.values(KITS)) {
    for (const key of sharedKeys(kit)) {
      const defs = kit.features.flatMap((f) => f.catalog).filter((c) => c.capability.key === key).map((c) => JSON.stringify(c));
      assert.equal(new Set(defs).size, 1, key);
    }
  }
});
