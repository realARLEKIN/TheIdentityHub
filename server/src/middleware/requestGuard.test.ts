import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";

// Configuration lue au chargement du module : posée avant l'import dynamique.
const TOKEN = "t".repeat(40);
process.env.DATABASE_URL ??= "file:./unused.db";
process.env.MASTER_KEY ??= "0".repeat(64);
process.env.ACCESS_TOKEN = TOKEN;
process.env.ALLOWED_HOSTS = "hub.internal";

let server: http.Server;
let port: number;

before(async () => {
  const express = (await import("express")).default;
  const { requestGuard } = await import("./requestGuard");
  const app = express();
  app.use(requestGuard);
  app.all("*", (_req, res) => res.json({ ok: true }));
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  port = (server.address() as AddressInfo).port;
});

after(() => server.close());

/** `fetch` ne laisse pas fixer l'en-tête Host : requête brute. */
function call(method: string, path: string, headers: Record<string, string>): Promise<{ status: number; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      res.resume();
      resolve({ status: res.statusCode!, headers: res.headers });
    });
    req.on("error", reject);
    req.end();
  });
}

const auth = { authorization: `Bearer ${TOKEN}` };

test("Host étranger refusé (DNS rebinding), même avec le jeton", async () => {
  assert.equal((await call("GET", "/api/x", { ...auth, host: "evil.example" })).status, 403);
});

test("Host de confiance (boucle locale, ALLOWED_HOSTS) accepté avec le jeton", async () => {
  assert.equal((await call("GET", "/api/x", auth)).status, 200);
  assert.equal((await call("GET", "/api/x", { ...auth, host: "hub.internal" })).status, 200);
});

test("sans jeton ou avec un mauvais jeton : 401", async () => {
  assert.equal((await call("GET", "/api/x", {})).status, 401);
  assert.equal((await call("GET", "/api/x", { authorization: "Bearer wrong" })).status, 401);
});

test("écriture depuis une origine étrangère refusée (CSRF)", async () => {
  assert.equal((await call("POST", "/api/x", { ...auth, origin: "https://evil.example" })).status, 403);
  assert.equal((await call("POST", "/api/x", { ...auth, "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await call("POST", "/api/x", { ...auth, origin: "null" })).status, 403);
});

test("écriture depuis l'application (autre port en dev) acceptée", async () => {
  assert.equal((await call("POST", "/api/x", { ...auth, origin: "http://localhost:5173" })).status, 200);
});

test("?access_token= : posé en cookie HttpOnly, puis retiré de l'URL", async () => {
  const res = await call("GET", `/page?a=1&access_token=${TOKEN}`, {});
  assert.equal(res.status, 303);
  assert.equal(res.headers.location, "/page?a=1");
  const cookie = res.headers["set-cookie"]![0];
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.equal((await call("GET", "/api/x", { cookie: cookie.split(";")[0] })).status, 200);
});
