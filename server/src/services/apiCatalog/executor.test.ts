import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

// Base jetable : le plafond d'éléments est lu dans les réglages. Configuration posée avant l'import.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ih-executor-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db")}`;
process.env.MASTER_KEY ??= "0".repeat(64);
process.env.MIGRATIONS_DIR ??= path.join(__dirname, "../../../prisma/migrations");

type Executor = typeof import("./executor.service");
type Received = { method: string; url: string; headers: http.IncomingHttpHeaders; body: string };

let executor: Executor;
let server: http.Server;
let base: string;
const received: Received[] = [];
/** Réponse du faux tenant, choisie par chaque test. */
let respond: (r: Received) => { status?: number; json: unknown } = () => ({ json: {} });

before(async () => {
  const { runMigrations } = await import("../../lib/migrate");
  await runMigrations();
  executor = await import("./executor.service");
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const r: Received = { method: req.method!, url: req.url!, headers: req.headers, body };
      received.push(r);
      const { status = 200, json } = respond(r);
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(json));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  server.close();
  const { prisma } = await import("../../lib/prisma");
  await prisma.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

/** Environnement en auth « basic », sans base : le contexte est fourni à la préparation. */
function context(): import("./executor.service").EnvironnementExecutionContext {
  return {
    environmentId: "env-test",
    solutionId: "sol-test",
    authDefinition: {
      mode: "basic",
      fields: [{ key: "user", label: "User", secret: false }, { key: "pass", label: "Pass", secret: true }],
      injection: { header: "Authorization", value_template: "Basic {{base64(user:pass)}}" },
    },
    credentials: { user: "u", pass: "p" },
    resolvedApiUrl: base,
    envContext: { tenant: "acme", classification: "test", clientName: "Acme", solutionName: "ISC", clientNom: "Acme", solutionNom: "ISC" },
    environnementNom: "Acme — ISC (test)",
    classification: "test",
  };
}

type Def = import("../../schemas/apiCatalog.schema").ApiRequestDefinition;

async function run(request: Partial<Def>, inputs: Record<string, unknown> = {}, ctx = context()) {
  received.length = 0;
  const def = {
    method: "GET",
    pathTemplate: "/items",
    headers: [],
    queryParams: [],
    bodyType: "none",
    bodyTemplate: null,
    params: [],
    pagination: { mode: "none" },
    extraction: { rootPath: "", mapping: {} },
    requiresConfirmation: false,
    expectedStatus: null,
    ...request,
  } as Def;
  const prepared = await executor.prepareApiRequest({ environmentId: ctx.environmentId, request: def, inputs, context: ctx });
  return executor.executePreparedRequest(prepared);
}

const param = (key: string, required = false) => ({ key, label: key, type: "string" as const, required });

test("corps JSON : une valeur avec guillemets et retours à la ligne reste du JSON valide", async () => {
  respond = () => ({ json: { ok: true } });
  const name = 'Dupont "le grand"\nligne 2 \\ fin';
  const r = await run({ method: "POST", bodyType: "json", bodyTemplate: '{"name":"{name}"}', params: [param("name", true)] }, { name });
  assert.equal(r.status, "ok");
  assert.deepEqual(JSON.parse(received[0].body), { name });
  assert.equal(received[0].headers["content-type"], "application/json");
});

test("chemin : la valeur est encodée, elle ne peut pas changer de segment", async () => {
  respond = () => ({ json: {} });
  await run({ pathTemplate: "/items/{id}", params: [param("id", true)] }, { id: "a/../b c?x" });
  assert.equal(received[0].url, "/api/items/a%2F..%2Fb%20c%3Fx");
});

test("paramètre de requête facultatif laissé vide : non envoyé ; renseigné : encodé", async () => {
  respond = () => ({ json: [] });
  const request = { queryParams: [{ key: "filters", valueTemplate: "{filters}" }], params: [param("filters")] };
  await run(request, {});
  assert.equal(received[0].url, "/api/items");
  await run(request, { filters: 'name eq "a&b"' });
  assert.equal(received[0].url, `/api/items?filters=${encodeURIComponent('name eq "a&b"')}`);
});

test("authentification injectée ; paramètre obligatoire manquant refusé avant tout appel", async () => {
  respond = () => ({ json: {} });
  await run({});
  assert.equal(received[0].headers.authorization, `Basic ${Buffer.from("u:p").toString("base64")}`);
  await assert.rejects(run({ pathTemplate: "/items/{id}", params: [param("id", true)] }, {}), /id/);
  assert.equal(received.length, 0);
});

test("offset/limit : s'arrête sur une page incomplète, éléments extraits et mappés", async () => {
  const all = ["a", "b", "c", "d", "e"].map((name) => ({ name }));
  respond = (r) => {
    const q = new URL(r.url, "http://x").searchParams;
    const offset = Number(q.get("offset"));
    return { json: { data: all.slice(offset, offset + Number(q.get("limit"))) } };
  };
  const r = await run({
    pagination: { mode: "offset_limit", offsetParam: "offset", limitParam: "limit", pageSize: 2, startOffset: 0 },
    extraction: { rootPath: "data", mapping: { label: "name" } },
  });
  assert.equal(received.length, 3);
  assert.equal(r.itemCount, 5);
  assert.deepEqual(r.extracted, all.map((x) => ({ label: x.name })));
  assert.equal(r.truncated, false);
});

test("offset/limit : une page pleine suivie d'une page vide s'arrête aussi", async () => {
  respond = (r) => ({ json: new URL(r.url, "http://x").searchParams.get("offset") === "0" ? [1, 2] : [] });
  const r = await run({ pagination: { mode: "offset_limit", offsetParam: "offset", limitParam: "limit", pageSize: 2, startOffset: 0 } });
  assert.equal(received.length, 2);
  assert.equal(r.itemCount, 2);
});

test("next_link : suit un lien relatif puis s'arrête sans lien", async () => {
  respond = (r) => (r.url.includes("page=2") ? { json: { items: [3] } } : { json: { items: [1, 2], links: { next: "/api/items?page=2" } } });
  const r = await run({ pagination: { mode: "next_link", nextPath: "links.next" }, extraction: { rootPath: "items", mapping: {} } });
  assert.deepEqual(received.map((x) => x.url), ["/api/items", "/api/items?page=2"]);
  assert.deepEqual(r.extracted, [1, 2, 3]);
});

test("erreur HTTP : statut et corps de l'erreur conservés", async () => {
  respond = () => ({ status: 400, json: { messages: [{ text: "bad filter" }] } });
  const r = await run({});
  assert.equal(r.status, "http_error");
  assert.equal(r.httpStatus, 400);
  assert.deepEqual(r.rawBody, { messages: [{ text: "bad filter" }] });
});

/* ─── Jeton révoqué : un seul renouvellement par exécution ──────────────────────────────── */

/** Environnement en auth « token_request » : POST /oauth/token rend tok-1, tok-2… */
function tokenContext(environmentId: string): import("./executor.service").EnvironnementExecutionContext {
  return {
    ...context(),
    environmentId,
    authDefinition: {
      mode: "token_request",
      fields: [{ key: "secret", label: "Secret", secret: true }],
      token_request: { method: "POST", path: "/oauth/token", headers: [], body_type: "none" },
      token_extraction: { token_path: "access_token", default_ttl_seconds: 600 },
      injection: { header: "Authorization", value_template: "Bearer {access_token}" },
    },
    credentials: { secret: "s" },
  };
}

/** Faux tenant : délivre des jetons numérotés, n'accepte que ceux de `valides`. */
function tenantAJetons(valides: Set<string>) {
  let n = 0;
  return (r: Received) => {
    if (r.url === "/api/oauth/token") return { json: { access_token: `tok-${++n}` } };
    return valides.has(String(r.headers.authorization)) ? { json: [1] } : { status: 401, json: { error: "invalid token" } };
  };
}

test("401 sur un jeton en cache : jeton écarté, nouveau jeton, page rejouée une fois", async () => {
  const { setCachedToken } = await import("../tokenCache");
  setCachedToken("env-revoque", "revoque", 600);
  respond = tenantAJetons(new Set(["Bearer tok-1"]));
  const r = await run({}, {}, tokenContext("env-revoque"));
  assert.equal(r.status, "ok");
  assert.deepEqual(received.map((x) => x.url), ["/api/items", "/api/oauth/token", "/api/items"]);
  assert.deepEqual(r.steps.map((s) => s.httpStatus), [401, 200]);
  // Le nouveau jeton est gardé : l'exécution suivante ne redemande rien.
  await run({}, {}, tokenContext("env-revoque"));
  assert.deepEqual(received.map((x) => x.url), ["/api/items"]);
});

test("401 aussi avec le nouveau jeton : pas de boucle, le 401 est rendu", async () => {
  respond = tenantAJetons(new Set());
  const r = await run({}, {}, tokenContext("env-refuse"));
  assert.equal(r.status, "http_error");
  assert.equal(r.httpStatus, 401);
  assert.deepEqual(received.map((x) => x.url), ["/api/oauth/token", "/api/items", "/api/oauth/token", "/api/items"]);
});

test("auth « basic » : un 401 n'est pas rejoué (aucun jeton à renouveler)", async () => {
  respond = () => ({ status: 401, json: {} });
  const r = await run({});
  assert.equal(r.httpStatus, 401);
  assert.equal(received.length, 1);
});

test("429 : la page est rejouée après une attente ; au-delà des reprises, le 429 est rendu", async () => {
  executor.BACKOFF_429_MS.splice(0, Infinity, 1, 1, 1); // attentes réduites pour le test
  let appels = 0;
  respond = () => (++appels === 1 ? { status: 429, json: {} } : { json: { ok: true } });
  const r = await run({});
  assert.equal(r.status, "ok");
  assert.equal(r.throttled, 1);
  assert.equal(received.length, 2);

  respond = () => ({ status: 429, json: {} });
  const bloque = await run({});
  assert.equal(bloque.status, "http_error");
  assert.equal(bloque.httpStatus, 429);
  assert.equal(bloque.throttled, 3);
  assert.equal(received.length, 4);
});
