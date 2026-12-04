import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AlignError,
  buildChangedFields,
  buildCreateBody,
  buildFullObject,
  buildJsonPatch,
  diffObjects,
  inventory,
  MASK,
  normalizeObject,
  normalizeText,
  type CompareConfig,
} from "./engine";

const cfg: CompareConfig = {
  matchPath: "name",
  idPath: "id",
  ignore: ["created", "modified", "**.etag"],
  resolve: [{ id: "owner.id", name: "owner.name" }],
  secrets: [],
  listKey: "name",
};
const opts = { ignoreFormatting: true, ignoreListOrder: false };

test("normalizeObject : ids, champs ignorés, ids résolus en noms, secrets masqués", () => {
  const n = normalizeObject(
    { id: "a1", name: "Workday", created: "x", owner: { id: "o1", name: "Alice" }, nested: { etag: "1", v: 2 }, connectorAttributes: { password: "s3cret", pageSize: 500 } },
    cfg
  ) as Record<string, any>;
  assert.equal(n.id, undefined);
  assert.equal(n.created, undefined);
  assert.deepEqual(n.owner, { name: "Alice" });
  assert.deepEqual(n.nested, { v: 2 });
  assert.equal(n.connectorAttributes.password, MASK);
  const deep = normalizeObject({ id: "t", attributes: { input: { attributes: { sourceId: "x9", sourceName: "HR" } } } }, { ...cfg, resolve: [{ id: "**.sourceId", name: "**.sourceName" }] }) as any;
  assert.deepEqual(deep.attributes.input.attributes, { sourceName: "HR" });
});

test("diffObjects : formatage et ordre des clés ignorés, scripts comparés sans indentation", () => {
  const a = { b: 1, a: { x: "if (a) {\n    return b;\n}\n" } };
  const b = { a: { x: "if (a) {\n\treturn b;  \n}" }, b: 1 };
  assert.deepEqual(diffObjects(a, b, opts, "name"), []);
  assert.equal(normalizeText("  x  ", true), "x");
  assert.equal(normalizeText("Corporate \t AD", true), normalizeText("Corporate AD", true));
  assert.equal(normalizeText("{\n  \"b\": 1, \"a\": [2]\n}", true), normalizeText("{\"a\":[2],\"b\":1}", true));
  assert.notEqual(normalizeText("{\"a\":1}", false), normalizeText("{ \"a\": 1 }", false));
  const d = diffObjects({ a: 1, list: [1, 2] }, { a: 2, list: [1, 2], extra: true }, opts, "name");
  assert.deepEqual(d.map((x) => `${x.kind}:${x.path}`), ["changed:a", "onlyRight:extra"]);
});

test("diffObjects : ordre des listes ignoré (objets par clé, valeurs comme ensemble)", () => {
  const l = { s: [{ name: "a", v: 1 }, { name: "b", v: 2 }], tags: ["x", "y"] };
  const r = { s: [{ name: "b", v: 3 }, { name: "a", v: 1 }], tags: ["y", "x"] };
  const d = diffObjects(l, r, { ignoreFormatting: true, ignoreListOrder: true }, "name");
  assert.deepEqual(d.map((x) => x.path), ["s[name=b].v"]);
  assert.ok(diffObjects(l, r, opts, "name").length > 1, "sans l'option, l'ordre compte");
});

test("inventory : exact, nom approché, renommé suggéré, seulement d'un côté", () => {
  const L = [{ id: "1", name: "Workday", p: 1 }, { id: "2", name: "Active Directory" }, { id: "3", name: "Okta (POC)" }, { id: "4", name: "HR Flat File" }];
  const R = [{ id: "9", name: "Workday", p: 2 }, { id: "8", name: "active_directory" }, { id: "7", name: "Okta POC" }];
  const rows = inventory(L, R, cfg, opts);
  const by = (n: string) => rows.find((r) => (r.left?.name ?? r.right?.name) === n)!;
  assert.equal(by("Workday").status, "diff");
  assert.deepEqual(by("Workday").changes, ["p"]);
  assert.equal(by("Active Directory").match, "loose");
  assert.equal(by("Active Directory").status, "same");
  assert.equal(by("Okta (POC)").status, "onlyLeft");
  assert.equal(by("Okta (POC)").suggestion, "Okta POC");
  assert.equal(by("HR Flat File").suggestion, undefined);
  const manual = inventory(L, R, cfg, opts, { "Okta (POC)": "Okta POC" });
  assert.equal(manual.find((r) => r.left?.name === "Okta (POC)")!.match, "manual");
});

test("buildJsonPatch : replace / add / remove, éléments de liste par clé, champs protégés refusés", () => {
  const src = { description: "new", connectorAttributes: { pageSize: 500, extra: true }, schedules: [{ name: "full", cron: "0 2" }] };
  const tgt = { description: "old", connectorAttributes: { pageSize: 100, gone: 1 }, schedules: [{ name: "delta", cron: "0 1" }, { name: "full", cron: "0 4" }] };
  const ops = buildJsonPatch(src, tgt, ["description", "connectorAttributes.extra", "connectorAttributes.gone", "schedules[name=full].cron"], ["type"]);
  assert.deepEqual(ops, [
    { op: "replace", path: "/description", value: "new" },
    { op: "add", path: "/connectorAttributes/extra", value: true },
    { op: "remove", path: "/connectorAttributes/gone" },
    { op: "replace", path: "/schedules/1/cron", value: "0 2" },
  ]);
  assert.throws(() => buildJsonPatch({ type: "a" }, { type: "b" }, ["type"], ["type"]), AlignError);
});

test("buildFullObject, buildChangedFields, buildCreateBody", () => {
  const src = { id: "s", name: "T", type: "lower", attributes: { input: "a" } };
  const tgt = { id: "t", name: "T", type: "lower", attributes: { input: "b" }, internal: false };
  assert.deepEqual(buildFullObject(src, tgt, ["attributes.input"], ["name", "type", "attributes"]), { name: "T", type: "lower", attributes: { input: "a" } });
  assert.throws(() => buildFullObject(src, tgt, ["internal"], ["name", "type", "attributes"]), AlignError);
  assert.deepEqual(buildChangedFields({ name: "C", PAGE_SIZE: "500", X: 1 }, { name: "C", PAGE_SIZE: "100" }, ["PAGE_SIZE"], cfg), { name: "C", PAGE_SIZE: "500" });
  const c = buildCreateBody({ id: "1", name: "AD", created: "x", attrs: { PASSWORD: "p", url: "u" } }, cfg);
  assert.deepEqual(c.body, { name: "AD", attrs: { url: "u" } });
  assert.deepEqual(c.missingSecrets, ["attrs.PASSWORD"]);
});

test("write bodies never carry secrets found inside a copied field", () => {
  const cfg = { matchPath: "connectionname", idPath: "connectionkey", ignore: [], resolve: [], secrets: ["connectionattributes.PASSWORD"], listKey: "name" };
  const source = { connectionname: "AD", connectionattributes: { URL: "ldap://a", PASSWORD: "********", SEARCHFILTER: "ou=users" } };
  const target = { connectionname: "AD", connectionattributes: { URL: "ldap://a", PASSWORD: "real", SEARCHFILTER: "ou=people" } };
  const changed = buildChangedFields(source, target, ["connectionattributes.SEARCHFILTER"], cfg);
  assert.deepEqual(changed, { connectionname: "AD", connectionattributes: { URL: "ldap://a", SEARCHFILTER: "ou=users" } });
  const full = buildFullObject({ name: "t", attributes: { client_secret: "left", x: 1 } }, { name: "t", attributes: { client_secret: "right", x: 2 } }, ["attributes.x"], null, cfg);
  assert.deepEqual(full, { name: "t", attributes: { client_secret: "right", x: 1 } });
});

test("list deltas: create sends the mapped list, update sends adds and removes only", async () => {
  const { applyListDeltas } = await import("./engine");
  const deltas: import("./engine").ListDelta[] = [
    { path: "entitlements", match: ["entitlementvalue", "systemname"], fields: { entitlementvalue: "entitlementvalue", entitlementtypekey: "entitlementtype", systemname: "endpoint" } },
    { path: "organizationowners", writeKey: "owners", match: ["username", "rank"], fields: { username: "owner", rank: "rank" } },
    { path: "roles", match: ["rolename"] },
  ];
  const source = {
    entitlements: [{ entitlementvalue: "G1", entitlementtypekey: "Group", systemname: "AD", description: "x" }, { entitlementvalue: "G2", entitlementtypekey: "Group", systemname: "AD" }],
    organizationowners: [{ username: "admin", rank: "1" }],
    roles: [{ rolename: "R1" }],
  };
  const target = {
    entitlements: [{ entitlementvalue: "G2", entitlementtypekey: "Group", systemname: "AD" }, { entitlementvalue: "G3", entitlementtypekey: "Group", systemname: "AD" }],
    organizationowners: [{ username: "admin", rank: "1" }],
    roles: [],
  };
  const created = applyListDeltas({ organizationname: "O", entitlements: source.entitlements, organizationowners: source.organizationowners }, source, null, deltas);
  assert.deepEqual(created, {
    organizationname: "O",
    entitlements: [{ entitlementvalue: "G1", entitlementtype: "Group", endpoint: "AD" }, { entitlementvalue: "G2", entitlementtype: "Group", endpoint: "AD" }],
    owners: [{ owner: "admin", rank: "1" }],
  });
  const updated = applyListDeltas({ organizationname: "O", entitlements: [], organizationowners: [], roles: [] }, source, target, deltas);
  assert.deepEqual(updated, {
    organizationname: "O",
    entitlements: [
      { entitlementvalue: "G1", entitlementtype: "Group", endpoint: "AD", updatetype: "add" },
      { entitlementvalue: "G3", entitlementtype: "Group", endpoint: "AD", updatetype: "remove" },
    ],
    // Propriétaires identiques : la liste ne part pas.
    roles: [{ rolename: "R1", updatetype: "add" }],
  });
});

test("ignore: `list[].field` removes the field from every item of the list", () => {
  const cfg = { matchPath: "name", idPath: "id", ignore: ["entitlements[].description", "missing[].x"], resolve: [], secrets: [], listKey: "name" };
  const n = normalizeObject({ name: "O", description: "kept", entitlements: [{ entitlementvalue: "G1", description: "a" }, { entitlementvalue: "G2" }] }, cfg);
  assert.deepEqual(n, { name: "O", description: "kept", entitlements: [{ entitlementvalue: "G1" }, { entitlementvalue: "G2" }] });
});

test("create body keeps the name when the name is the id", () => {
  const cfg = { matchPath: "organizationname", idPath: "organizationname", ignore: [], resolve: [], secrets: [], listKey: "name" };
  assert.deepEqual(buildCreateBody({ organizationname: "O", location: "Paris" }, cfg).body, { organizationname: "O", location: "Paris" });
});
