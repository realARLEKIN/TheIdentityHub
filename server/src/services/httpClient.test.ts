import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { fetchWithTimeout, isAbortError, nextLinkUrl } from "./httpClient";

test("le délai couvre aussi la lecture du corps : en-têtes envoyés puis silence", async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.write("{"); // puis plus rien
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  try {
    const response = await fetchWithTimeout(`http://127.0.0.1:${port}/`, {}, 200);
    const started = Date.now();
    await assert.rejects(response.text(), (err) => isAbortError(err));
    assert.ok(Date.now() - started < 2000);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

const req = "https://acme.api.example.com/v3/accounts?limit=250";

test("lien relatif résolu contre la page courante", () => {
  assert.deepEqual(nextLinkUrl(req, "/v3/accounts?page=2", req), { url: "https://acme.api.example.com/v3/accounts?page=2" });
});

test("lien absolu sur la même origine suivi tel quel", () => {
  const link = "https://acme.api.example.com/v3/accounts?cursor=abc";
  assert.deepEqual(nextLinkUrl(req, link, req), { url: link });
});

test("lien vers une autre origine refusé (les en-têtes d'auth y partiraient)", () => {
  assert.deepEqual(nextLinkUrl(req, "https://evil.example/steal", req), { otherOrigin: "https://evil.example" });
  assert.deepEqual(nextLinkUrl(req, "http://acme.api.example.com/v3/accounts", req), { otherOrigin: "http://acme.api.example.com" });
});

/** Serveur local qui répond par `handler` ; renvoie son origine et de quoi le fermer. */
async function serve(handler: http.RequestListener): Promise<{ origin: string; close: () => void }> {
  const server = http.createServer(handler);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}

/** Cible qui renvoie la méthode, les en-têtes et le corps reçus. */
const echo: http.RequestListener = (req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => res.end(JSON.stringify({ method: req.method, headers: req.headers, body })));
};

const secrets = { authorization: "Bearer s3cret", "x-api-key": "k3y", accept: "application/json" };

test("redirection vers une autre origine : seuls les en-têtes neutres suivent", async () => {
  const target = await serve(echo);
  const source = await serve((_req, res) => res.writeHead(307, { location: `${target.origin}/landing` }).end());
  try {
    const res = await fetchWithTimeout(`${source.origin}/start`, { headers: secrets }, 2000);
    const seen = (await res.json()) as { headers: Record<string, string> };
    assert.equal(seen.headers["x-api-key"], undefined);
    assert.equal(seen.headers.authorization, undefined);
    assert.equal(seen.headers.accept, "application/json");
  } finally {
    source.close();
    target.close();
  }
});

test("redirection sur la même origine : les en-têtes d'authentification suivent", async () => {
  const server = await serve((req, res) => (req.url === "/start" ? res.writeHead(307, { location: "/landing" }).end() : echo(req, res)));
  try {
    const seen = (await (await fetchWithTimeout(`${server.origin}/start`, { headers: secrets }, 2000)).json()) as { headers: Record<string, string> };
    assert.equal(seen.headers["x-api-key"], "k3y");
  } finally {
    server.close();
  }
});

test("303 après un POST : la suite part en GET, sans corps", async () => {
  const server = await serve((req, res) => (req.url === "/start" ? res.writeHead(303, { location: "/landing" }).end() : echo(req, res)));
  try {
    const res = await fetchWithTimeout(`${server.origin}/start`, { method: "POST", body: "{\"a\":1}", headers: { "content-type": "application/json" } }, 2000);
    const seen = (await res.json()) as { method: string; body: string; headers: Record<string, string> };
    assert.equal(seen.method, "GET");
    assert.equal(seen.body, "");
    assert.equal(seen.headers["content-type"], undefined);
  } finally {
    server.close();
  }
});
