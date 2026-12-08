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
