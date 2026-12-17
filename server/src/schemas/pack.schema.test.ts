import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPackIndex, compareVersions, packIndexEntrySchema, packSchema, sha256 } from "./pack.schema";

const pkg = (extra: Record<string, unknown> = {}) => ({
  format: "identityhub-package",
  formatVersion: 16,
  exportedAt: "2026-12-08T00:00:00.000Z",
  authMethods: [],
  solutions: [{ ref: "s1", name: "Okta", logo: null, formatUrlTenant: "https://{tenant}.okta.com", formatUrlApi: "https://{tenant}.okta.com", authMethodRef: "a1" }],
  clients: [],
  environments: [],
  ...extra,
});
const pack = (manifest: Record<string, unknown> = {}, extra?: Record<string, unknown>) => ({
  format: "identityhub-pack",
  manifest: { key: "okta", name: "Okta", version: "1.2.0", publisher: "Community", ...manifest },
  package: pkg(extra),
});

test("versions x.y.z comparées numériquement", () => {
  assert.ok(compareVersions("1.10.0", "1.9.9") > 0);
  assert.ok(compareVersions("1.0.0", "1.0.1") < 0);
  assert.equal(compareVersions("2.3.4", "2.3.4"), 0);
});

test("un pack ne porte ni client ni environnement", () => {
  assert.ok(packSchema.safeParse(pack()).success);
  assert.equal(packSchema.safeParse(pack({}, { clients: [{ ref: "c", name: "Acme", logo: null, description: null, active: true }] })).success, false);
  assert.equal(packSchema.safeParse(pack({ key: "Bad Key" })).success, false);
  assert.equal(packSchema.safeParse(pack({ version: "1.2" })).success, false);
});

test("index : empreinte du texte exact, contenu décompté, chemins sans remontée, clés uniques", () => {
  const text = JSON.stringify(pack());
  const index = buildPackIndex([{ path: "packs/okta/pack.json", text }]);
  assert.equal(index.packs[0].sha256, sha256(text));
  assert.equal(index.packs[0].contents.solutions, 1);
  const entry = { ...index.packs[0] };
  assert.equal(packIndexEntrySchema.safeParse({ ...entry, path: "../evil.json" }).success, false);
  assert.equal(packIndexEntrySchema.safeParse({ ...entry, path: "packs/../../evil.json" }).success, false);
  assert.throws(() => buildPackIndex([{ path: "a.json", text }, { path: "b.json", text }]), /Duplicate pack key/);
});
