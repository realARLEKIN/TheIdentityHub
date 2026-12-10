import { test } from "node:test";
import assert from "node:assert/strict";
import { buildImportPlan, parsePostmanCollection, readPostmanJson, type PostmanImportNode } from "./postman";

const SCHEMA = "https://schema.getpostman.com/json/collection/v2.1.0/collection.json";
const BASE = "{{baseUrl}}";

/** Collection v2.1 minimale autour des éléments fournis. */
const collection = (item: unknown[], extra: Record<string, unknown> = {}) => ({ info: { name: "ISC", schema: SCHEMA }, item, ...extra });

function parse(item: unknown[], extra?: Record<string, unknown>) {
  const result = parsePostmanCollection(collection(item, extra), { basePrefix: null });
  assert.ok(result.ok, "collection refusée");
  return result;
}

/** Première requête de l'arbre (dossiers traversés). */
function firstRequest(nodes: PostmanImportNode[]): Extract<PostmanImportNode, { kind: "request" }> {
  for (const n of nodes) {
    if (n.kind === "request") return n;
    const found = firstRequest(n.children);
    if (found) return found;
  }
  return undefined as never;
}

test("fichiers qui ne sont pas une collection v2 : refusés avec la bonne raison", () => {
  assert.deepEqual(readPostmanJson("﻿{}"), { ok: true, json: {} });
  assert.equal(readPostmanJson("{").ok, false);
  const reason = (json: unknown) => {
    const r = parsePostmanCollection(json, { basePrefix: null });
    return r.ok ? null : r.error.key;
  };
  assert.equal(reason([]), "apiCatalog.postman.errors.notCollection");
  assert.equal(reason({ requests: [] }), "apiCatalog.postman.errors.v1");
  assert.equal(reason({ values: [] }), "apiCatalog.postman.errors.environment");
  assert.equal(reason({ info: { schema: "x" }, item: [] }), "apiCatalog.postman.errors.unsupportedSchema");
  assert.equal(reason(collection([])), "apiCatalog.postman.errors.empty");
});

test("URL : préfixe de base retiré, variables {{x}} et :x deviennent des paramètres déclarés", () => {
  const r = parse([
    { name: "Get account", request: { method: "GET", url: { raw: `${BASE}/v3/accounts/:id?detail={{detail-level}}`, variable: [{ key: "id", description: "Account id" }] } } },
  ]);
  assert.equal(r.basePrefix, BASE);
  const req = firstRequest(r.tree);
  assert.equal(req.status, "importable");
  assert.equal(req.definition!.pathTemplate, "/v3/accounts/{id}");
  assert.deepEqual(req.definition!.queryParams, [{ key: "detail", valueTemplate: "{detail_level}" }]);
  assert.deepEqual(req.definition!.params.map((p) => p.key).sort(), ["detail_level", "id"]);
});

test("secrets : en-têtes d'authentification écartés, valeurs secrètes jamais importées", () => {
  const r = parse([
    {
      name: "Login",
      request: {
        method: "POST",
        url: `${BASE}/oauth/token`,
        header: [
          { key: "Authorization", value: "Bearer abc.def" },
          { key: "X-Api-Key", value: "k-123" },
          { key: "Content-Type", value: "application/json" },
        ],
        body: { mode: "raw", raw: '{"user":"bob","password":"hunter2","client_secret":"s3cr3t"}', options: { raw: { language: "json" } } },
      },
    },
  ]);
  const def = firstRequest(r.tree).definition!;
  assert.deepEqual(def.headers, []);
  assert.equal(def.bodyType, "json");
  assert.doesNotMatch(def.bodyTemplate!, /hunter2|s3cr3t/);
  assert.match(def.bodyTemplate!, /"password":"\{password\}"/);
  assert.match(def.bodyTemplate!, /"user":"bob"/);
  assert.doesNotMatch(JSON.stringify(r), /abc\.def|k-123|hunter2|s3cr3t/);
});

test("formulaire urlencoded : secret remplacé, paires désactivées ignorées", () => {
  const r = parse([
    {
      name: "Token",
      request: {
        method: "POST",
        url: `${BASE}/oauth/token`,
        body: {
          mode: "urlencoded",
          urlencoded: [
            { key: "grant_type", value: "client_credentials" },
            { key: "client_secret", value: "s3cr3t" },
            { key: "scope", value: "x", disabled: true },
          ],
        },
      },
    },
  ]);
  const def = firstRequest(r.tree).definition!;
  assert.equal(def.bodyType, "form_urlencoded");
  assert.equal(def.bodyTemplate, "grant_type=client_credentials&client_secret={client_secret}");
});

test("gabarit propre à la cible (${x}, {a.b}) : requête non importable, jamais réécrite", () => {
  for (const raw of ['{"name":"${task.accountName}"}', '{"name":"{user.name}"}']) {
    const r = parse([{ name: "Saviynt", request: { method: "POST", url: `${BASE}/api/x`, body: { mode: "raw", raw } } }]);
    const req = firstRequest(r.tree);
    assert.equal(req.status, "unsupported", raw);
    assert.equal(req.definition, undefined, raw);
  }
});

test("offset / limit reconnus comme pagination du moteur, retirés des paramètres", () => {
  const r = parse([{ name: "List", request: { method: "GET", url: `${BASE}/v3/accounts?offset=0&limit=50&filters=x` } }]);
  const def = firstRequest(r.tree).definition!;
  assert.deepEqual(def.pagination, { mode: "offset_limit", offsetParam: "offset", limitParam: "limit", pageSize: 50, startOffset: 0 });
  assert.deepEqual(def.queryParams, [{ key: "filters", valueTemplate: "x" }]);
});

test("méthode non prise en charge : signalée, pas importée ; plan : seuls les dossiers utiles", () => {
  const r = parse([
    { name: "Folder A", item: [{ name: "Ok", request: { method: "GET", url: `${BASE}/a` } }] },
    { name: "Folder B", item: [{ name: "Odd", request: { method: "PROPFIND", url: `${BASE}/b` } }] },
  ]);
  const plan = buildImportPlan(r.tree, new Set(["0/0", "1/0"]), null);
  assert.deepEqual(plan.folders.map((f) => f.name), ["Folder A"]);
  assert.deepEqual(plan.requests.map((q) => q.originalNom), ["Ok"]);
});
