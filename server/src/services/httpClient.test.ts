import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { fetchWithTimeout, isAbortError } from "./httpClient";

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
