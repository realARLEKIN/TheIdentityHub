import { test } from "node:test";
import assert from "node:assert/strict";
import { COMPARATOR_PACKS, RETIRED_PACK_ITEMS } from "./packs";
import { assertCapabilityCoverage, assertTemplatesAreSafe } from "../apiCatalog/validation";
import { alignByDefault } from "./types.service";
import { ISC_STARTER_PACK } from "../visualizers/isc/starterPack";
import { LEGACY_ISC_PATH } from "../kits/definitions";

for (const pack of Object.values(COMPARATOR_PACKS)) {
  test(`${pack.key} pack: every call is valid and every type's call is in the pack`, () => {
    const keys = pack.catalog.map((c) => c.capability.cle);
    assert.equal(new Set(keys).size, keys.length, "duplicate capability keys");
    for (const c of pack.catalog) {
      assertTemplatesAreSafe(c.request);
      assertCapabilityCoverage(JSON.stringify(c.capability.contract), c.request.extraction, c.capability.cle);
    }
    for (const t of pack.types) {
      for (const cap of [t.listCapability, t.detailCapability, t.updateCapability, t.createCapability, t.deleteCapability]) {
        if (cap) assert.ok(keys.includes(cap), `${t.cle}: ${cap} missing from the pack`);
      }
      // Un appel retiré ne doit plus servir à un type du pack.
      assert.ok(!(RETIRED_PACK_ITEMS[pack.key]?.calls ?? []).includes(t.listCapability), `${t.cle} reads through a retired call`);
    }
  });
}

test("ISC: delete calls for sources, transforms and workflows, always confirmed", () => {
  const cat = new Map(COMPARATOR_PACKS.isc.catalog.map((c) => [c.capability.cle, c.request]));
  for (const [cle, path] of [["isc.sources.delete", "/sources/v1/{id}"], ["isc.transforms.delete", "/transforms/v1/{id}"], ["isc.workflows.delete", "/workflows/v1/{id}"]] as const) {
    const r = cat.get(cle)!;
    assert.equal(r.method, "DELETE");
    assert.equal(r.pathTemplate, path);
    assert.equal(r.requiresConfirmation, true);
  }
  for (const t of COMPARATOR_PACKS.isc.types) assert.ok(t.deleteCapability, `${t.cle} has a delete call`);
});

test("align is preselected for every type with an update call, never for compare-only ones", () => {
  const all = [...COMPARATOR_PACKS.isc.types, ...COMPARATOR_PACKS.saviynt.types];
  const on = all.filter(alignByDefault).map((t) => t.cle).sort();
  assert.deepEqual(on, ["endpoints", "securitysystems", "sources", "technicalrules", "transforms", "userupdaterules", "workflows"]);
});

test("Saviynt rules: documented paths, methods and delete by ruleId", () => {
  const cat = new Map(COMPARATOR_PACKS.saviynt.catalog.map((c) => [c.capability.cle, c.request]));
  for (const [kind, path] of [["technical", "/ECM/api/v5/rules/technical"], ["userUpdate", "/ECM/api/v5/rules/userUpdate"]] as const) {
    const list = cat.get(`sav.rules.${kind}.list`)!;
    assert.equal(list.method, "GET");
    assert.equal(list.pathTemplate, path);
    assert.equal(list.extraction.rootPath, "data");
    // `limit=1000` est refusé par Saviynt (HTTP 400) : aucun paramètre de pagination.
    assert.deepEqual(list.queryParams, []);
    assert.equal(list.pagination.mode, "none");
    assert.equal(cat.get(`sav.rules.${kind}.create`)!.method, "POST");
    assert.equal(cat.get(`sav.rules.${kind}.update`)!.method, "PUT");
    const del = cat.get(`sav.rules.${kind}.delete`)!;
    assert.equal(del.method, "DELETE");
    assert.deepEqual(del.queryParams, [{ cle: "id", valueTemplate: "{id}" }]);
    assert.equal(del.requiresConfirmation, true);
  }
  for (const cle of ["technicalrules", "userupdaterules"]) {
    const t = COMPARATOR_PACKS.saviynt.types.find((x) => x.cle === cle)!;
    assert.equal(t.idPath, "ruleId");
    assert.equal(t.matchPath, "ruleName");
    assert.ok(t.writableFields?.includes("ruleId"), "an update must carry the target's ruleId");
  }
});

test("ISC: every pack and starter call uses the Identity Security API paths (/<resource>/v1)", () => {
  const paths = [...COMPARATOR_PACKS.isc.catalog, ...ISC_STARTER_PACK].map((c) => c.request.pathTemplate);
  for (const p of paths) {
    assert.ok(!LEGACY_ISC_PATH.test(p), `${p} is an old versioned path`);
    assert.match(p, /^\/[a-z-]+\/v1(\/|$)/, p);
  }
});
