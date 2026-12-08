import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

// Configuration lue au chargement : posée avant l'import dynamique.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ih-uploads-"));
process.env.DATABASE_URL ??= "file:./unused.db";
process.env.MASTER_KEY ??= "0".repeat(64);
process.env.UPLOAD_DIR = dir;

let server: Server;
let url: string;

before(async () => {
  const express = (await import("express")).default;
  const { uploadsRouter } = await import("./uploads.route");
  const { errorHandler } = await import("../middleware/errorHandler");
  const app = express();
  app.use("/api/uploads", uploadsRouter);
  app.use(errorHandler);
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/uploads/logo`;
});

after(() => {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function upload(name: string, size: number) {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(size)]), name);
  const res = await fetch(url, { method: "POST", body: form });
  return { status: res.status, body: (await res.json()) as { path?: string; i18n?: { key: string; params?: Record<string, unknown> } } };
}

test("fichier de plus de 2 Mo : 400 traduisible, pas 500", async () => {
  const r = await upload("logo.png", 3 * 1024 * 1024);
  assert.equal(r.status, 400);
  assert.deepEqual(r.body.i18n, { key: "uploads.errors.tooLarge", params: { max: 2 } });
});

test("extension non autorisée : 400 traduisible", async () => {
  const r = await upload("evil.html", 10);
  assert.equal(r.status, 400);
  assert.equal(r.body.i18n?.key, "uploads.errors.extension");
});

test("logo valide : enregistré sous un nom aléatoire", async () => {
  const r = await upload("logo.PNG", 10);
  assert.equal(r.status, 201);
  assert.match(r.body.path!, /^\/uploads\/[0-9a-f-]{36}\.png$/);
  assert.ok(fs.existsSync(path.join(dir, path.basename(r.body.path!))));
});
