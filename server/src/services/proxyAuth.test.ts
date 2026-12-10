import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { buildAuthHeaders, fetchToken } from "./proxyAuth.service";
import { clearCachedToken } from "./tokenCache";

type Def = Parameters<typeof fetchToken>[1];

let server: http.Server;
let base: string;
let calls: { url: string; body: string; headers: http.IncomingHttpHeaders }[] = [];
let respond: () => { status?: number; text: string } = () => ({ text: "{}" });

before(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      calls.push({ url: req.url!, body, headers: req.headers });
      const { status = 200, text } = respond();
      res.writeHead(status, { "content-type": "application/json" }).end(text);
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/`;
});

after(() => server.close());

const def: Def = {
  mode: "token_request",
  fields: [{ key: "client_id", label: "Id", secret: false }, { key: "client_secret", label: "Secret", secret: true }],
  token_request: { method: "POST", path: "/oauth/token", headers: [], body_type: "form_urlencoded", body_template: "grant_type=client_credentials&client_id={client_id}&client_secret={client_secret}" },
  token_extraction: { token_path: "data.access_token", expires_in_path: "expires_in" },
  injection: { header: "Authorization", value_template: "Bearer {access_token}" },
};
const credentials = { client_id: "app", client_secret: "a&b=c" };

test("requête de jeton : URL jointe, corps encodé, jeton extrait", async () => {
  calls = [];
  respond = () => ({ text: JSON.stringify({ data: { access_token: "tok-1" }, expires_in: 600 }) });
  const r = await fetchToken(undefined, def, credentials, base, 2000);
  assert.deepEqual(r, { kind: "ok", status: 200, token: "tok-1" });
  assert.equal(calls[0].url, "/api/oauth/token");
  assert.equal(calls[0].headers["content-type"], "application/x-www-form-urlencoded");
  assert.equal(calls[0].body, "grant_type=client_credentials&client_id=app&client_secret=a%26b%3Dc");
});

test("échecs distingués : HTTP, JSON illisible, champ absent, injoignable", async () => {
  respond = () => ({ status: 401, text: "{}" });
  assert.deepEqual(await fetchToken(undefined, def, credentials, base, 2000), { kind: "http", status: 401 });
  respond = () => ({ text: "<html>" });
  assert.deepEqual(await fetchToken(undefined, def, credentials, base, 2000), { kind: "invalidJson", status: 200 });
  respond = () => ({ text: JSON.stringify({ token: "x" }) });
  assert.deepEqual(await fetchToken(undefined, def, credentials, base, 2000), { kind: "missingToken", status: 200 });
  assert.equal((await fetchToken(undefined, def, credentials, "http://127.0.0.1:1/", 2000)).kind, "network");
});

test("proxy : jeton injecté, mis en cache sous l'environnement, redemandé après effacement", async () => {
  calls = [];
  let n = 0;
  respond = () => ({ text: JSON.stringify({ data: { access_token: `tok-${++n}` }, expires_in: 600 }) });
  assert.deepEqual(await buildAuthHeaders("env-a", def, credentials, base, 2000), { Authorization: "Bearer tok-1" });
  assert.deepEqual(await buildAuthHeaders("env-a", def, credentials, base, 2000), { Authorization: "Bearer tok-1" });
  assert.equal(calls.length, 1);
  clearCachedToken("env-a");
  assert.deepEqual(await buildAuthHeaders("env-a", def, credentials, base, 2000), { Authorization: "Bearer tok-2" });
});

test("proxy : un échec d'authentification lève une erreur 502 lisible", async () => {
  clearCachedToken("env-b");
  respond = () => ({ status: 403, text: "{}" });
  await assert.rejects(buildAuthHeaders("env-b", def, credentials, base, 2000), (err: Error & { status?: number }) => err.status === 502 && /HTTP 403/.test(err.message));
});

test("corps JSON de la requête de jeton : un mot de passe avec guillemets reste du JSON valide", async () => {
  calls = [];
  respond = () => ({ text: JSON.stringify({ data: { access_token: "t" } }) });
  const json: Def = { ...def, token_request: { ...def.token_request, body_type: "json", body_template: '{"username":"{client_id}","password":"{client_secret}"}' } };
  await fetchToken(undefined, json, { client_id: "bob", client_secret: 'p"w\\d\n' }, base, 2000);
  assert.deepEqual(JSON.parse(calls[0].body), { username: "bob", password: 'p"w\\d\n' });
});

test("cache vidé en entier (Solution ou méthode modifiée) : chaque environnement redemande un jeton", async () => {
  const { clearAllCachedTokens } = await import("./tokenCache");
  calls = [];
  let n = 0;
  respond = () => ({ text: JSON.stringify({ data: { access_token: `t-${++n}` }, expires_in: 600 }) });
  await buildAuthHeaders("env-x", def, credentials, base, 2000);
  await buildAuthHeaders("env-y", def, credentials, base, 2000);
  clearAllCachedTokens();
  await buildAuthHeaders("env-x", def, credentials, base, 2000);
  await buildAuthHeaders("env-y", def, credentials, base, 2000);
  assert.equal(calls.length, 4);
});
