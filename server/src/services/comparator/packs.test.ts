import { test } from "node:test";
import assert from "node:assert/strict";
import { COMPARATOR_PACKS, ISC_REFERENCES, RETIRED_PACK_ITEMS } from "./packs";
import { isReference, referencePath } from "./references";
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
      for (const cap of [t.parent?.listCapability, t.listCapability, t.detailCapability, t.updateCapability, t.createCapability, t.deleteCapability]) {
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
  assert.deepEqual(on, [
    "accessprofiles", "customforms", "datasets", "endpoints", "governancegroups", "identityattributes", "identityprofiles", "launchers",
    "lifecyclestates", "organizations", "roles", "roles", "securitysystems", "sources", "technicalrules", "transforms", "userupdaterules", "workflows",
  ]);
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

test("ISC: identity profiles, lifecycle states, identity attributes, governance groups, forms, access profiles, launchers and roles", () => {
  const cat = new Map(COMPARATOR_PACKS.isc.catalog.map((c) => [c.capability.cle, c.request]));
  const expected: [string, string, string][] = [
    ["isc.identityAttributes.list", "GET", "/identity-attributes/v1"],
    ["isc.identityAttributes.update", "PUT", "/identity-attributes/v1/{id}"],
    ["isc.identityProfiles.list", "GET", "/identity-profiles/v1"],
    ["isc.identityProfiles.patch", "PATCH", "/identity-profiles/v1/{id}"],
    ["isc.lifecycleStates.list", "GET", "/identity-profiles/v1/{identityProfileId}/lifecycle-states"],
    ["isc.lifecycleStates.patch", "PATCH", "/identity-profiles/v1/{identityProfileId}/lifecycle-states/{id}"],
    ["isc.lifecycleStates.create", "POST", "/identity-profiles/v1/{identityProfileId}/lifecycle-states"],
    ["isc.lifecycleStates.delete", "DELETE", "/identity-profiles/v1/{identityProfileId}/lifecycle-states/{id}"],
    ["isc.governanceGroups.patch", "PATCH", "/workgroups/v1/{id}"],
    ["isc.forms.patch", "PATCH", "/form-definitions/v1/{id}"],
    ["isc.accessProfiles.patch", "PATCH", "/access-profiles/v1/{id}"],
    ["isc.launchers.update", "PUT", "/launchers/v1/{id}"],
    ["isc.roles.patch", "PATCH", "/roles/v1/{id}"],
    ["isc.roles.delete", "DELETE", "/roles/v1/{id}"],
  ];
  for (const [cle, method, path] of expected) {
    const r = cat.get(cle);
    assert.ok(r, cle);
    assert.equal(r.method, method, cle);
    assert.equal(r.pathTemplate, path, cle);
  }
  // Pages : ISC plafonne les rôles à 50 et les launchers à 100, avec un jeton `next`.
  assert.equal((cat.get("isc.roles.list")!.pagination as { pageSize: number }).pageSize, 50);
  assert.deepEqual(cat.get("isc.launchers.list")!.pagination, { mode: "next_link", nextPath: "next", nextParam: "next" });
  assert.equal(cat.get("isc.forms.list")!.extraction.rootPath, "results");
  // Chaque appel de lecture n'existe qu'une fois : le comparateur reprend les listes du modèle d'identité.
  const keys = COMPARATOR_PACKS.isc.catalog.map((c) => c.capability.cle);
  assert.equal(new Set(keys).size, keys.length);
  const paths = COMPARATOR_PACKS.isc.catalog.filter((c) => c.request.method === "GET").map((c) => c.request.pathTemplate);
  assert.equal(new Set(paths).size, paths.length, "no two list calls on the same path");
  const lc = COMPARATOR_PACKS.isc.types.find((t) => t.cle === "lifecyclestates")!;
  assert.equal(lc.parent?.listCapability, "isc.identityProfiles.list");
  for (const cle of [lc.listCapability, lc.updateCapability, lc.createCapability, lc.deleteCapability]) {
    assert.ok(cat.get(cle!)!.params.some((p) => p.cle === "identityProfileId"), `${cle} takes the identity profile id`);
  }
});

test("ISC: references are matched by name on the target, with a lookup call for each kind", () => {
  const keys = new Set(COMPARATOR_PACKS.isc.catalog.map((c) => c.capability.cle));
  for (const k of Object.values(ISC_REFERENCES.kinds)) for (const cap of [k.list, k.find, k.get]) if (cap) assert.ok(keys.has(cap), `${cap} is in the pack`);
  const find = COMPARATOR_PACKS.isc.catalog.find((c) => c.capability.cle === "isc.entitlements.findByName")!.request;
  assert.deepEqual(find.queryParams, [{ cle: "filters", valueTemplate: 'name eq "{name}"' }]);
  assert.equal(find.extraction.mapping.sourceName, "source.name");
  // Les références ne sont plus protégées : elles s'alignent, rebranchées.
  const ap = COMPARATOR_PACKS.isc.types.find((t) => t.cle === "accessprofiles")!;
  assert.deepEqual(ap.protectedPaths, ["segments"]);
  assert.equal(ap.referenceLookup, ISC_REFERENCES);
});

test("references: a diff path inside a reference widens to the whole reference", () => {
  const src = { owner: { type: "IDENTITY", id: "i1", name: "admin" }, entitlements: [{ type: "ENTITLEMENT", id: "e1", name: "Users" }], segments: [{ type: "SEGMENT", id: "s", name: "x" }], description: "d" };
  assert.equal(referencePath(src, "owner.name", ISC_REFERENCES), "owner");
  assert.equal(referencePath(src, "entitlements[0].name", ISC_REFERENCES), "entitlements[0]");
  assert.equal(referencePath(src, "entitlements[name=Users].name", ISC_REFERENCES), "entitlements[name=Users]");
  assert.equal(referencePath(src, "segments[0].name", ISC_REFERENCES), "segments[0].name", "unknown kind: unchanged");
  assert.equal(referencePath(src, "description", ISC_REFERENCES), "description");
  assert.ok(isReference(src.owner, ISC_REFERENCES));
  assert.ok(!isReference(src.segments[0], ISC_REFERENCES));
});

test("Saviynt: analytics compare only, enterprise role requests; organizations, datasets and password policies per the reference", () => {
  const types = new Map(COMPARATOR_PACKS.saviynt.types.map((t) => [t.cle, t]));
  const cat = new Map(COMPARATOR_PACKS.saviynt.catalog.map((c) => [c.capability.cle, c.request]));
  const analytics = types.get("analytics")!;
  assert.equal(analytics.writeStatus, "unsupported");
  assert.ok(!analytics.updateCapability && !analytics.createCapability && !analytics.deleteCapability);
  // Rôles d'entreprise : demandes de création / modification, sans suppression.
  const roles = types.get("roles")!;
  assert.equal(cat.get("sav.roles.create")!.pathTemplate, "/ECM/api/v5/createEnterpriseRoleRequest");
  assert.equal(cat.get("sav.roles.update")!.pathTemplate, "/ECM/api/v5/updateEnterpriseRoleRequest");
  assert.ok(roles.createCapability && roles.updateCapability && !roles.deleteCapability);
  assert.deepEqual(roles.writeExtras, { roletype: "ENTERPRISE", requestor: "{{saviyntUser}}" });
  assert.equal(cat.get("sav.roles.list")!.pathTemplate, "/ECM/api/v5/getRoles");
  assert.equal(cat.get("sav.analytics.list")!.pathTemplate, "/ECM/api/v5/fetchControlListES");

  const org = types.get("organizations")!;
  assert.equal(cat.get("sav.organizations.update")!.method, "PUT");
  assert.equal(cat.get("sav.organizations.delete")!.requiresConfirmation, true);
  assert.match(cat.get("sav.organizations.delete")!.bodyTemplate ?? "", /"username": "\{username\}"/);
  assert.deepEqual(org.writeExtras, { username: "{{saviyntUser}}" });
  // Toute liste écrite par ajouts / retraits est modifiable, et les membres ne sont pas comparés.
  for (const d of org.listDeltas ?? []) assert.ok(org.writableFields!.includes(d.path), d.path);
  assert.ok(org.ignore.includes("users"));

  // Pas d'appel de liste dans la référence : lecture par un contrôle d'analytique SQL.
  for (const [cle, control] of [["sav.datasets.list", "TIH - Datasets"], ["sav.passwordPolicies.list", "TIH - Password policies"]] as const) {
    assert.equal(cat.get(cle)!.pathTemplate, "/ECM/api/v5/fetchControlDetailsES");
    assert.ok(cat.get(cle)!.bodyTemplate!.includes(control));
  }
  const pp = types.get("passwordpolicies")!;
  assert.ok(pp.createCapability && !pp.updateCapability && !pp.deleteCapability);
  assert.ok(types.get("datasets")!.deleteCapability);
});
