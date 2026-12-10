import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Base jetable, configurée avant l'import.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ih-dependants-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db")}`;
process.env.MASTER_KEY ??= "0".repeat(64);
process.env.MIGRATIONS_DIR ??= path.join(__dirname, "../../prisma/migrations");

let mod: typeof import("./solutionDependents");
let prisma: typeof import("../lib/prisma").prisma;

before(async () => {
  const { runMigrations } = await import("../lib/migrate");
  await runMigrations();
  mod = await import("./solutionDependents");
  ({ prisma } = await import("../lib/prisma"));
});

after(async () => {
  await prisma.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("une solution sans environnement mais avec un catalogue compte comme ayant des dépendants", async () => {
  const auth = await prisma.authMethod.create({ data: { name: "a", definition: "{}" } });
  const sol = await prisma.solution.create({
    data: { name: "s", formatUrlTenant: "x", formatUrlApi: "x", authMethodId: auth.id },
  });
  assert.equal(mod.aDesDependants(await mod.compterDependantsSolutions([sol.id])), false);

  await prisma.apiRequest.create({ data: { solutionId: sol.id, name: "r", method: "GET", pathTemplate: "/x", headers: "[]", queryParams: "[]", params: "[]", pagination: "{}", extraction: "{}" } });
  const deps = await mod.compterDependantsSolutions([sol.id]);
  assert.equal(deps.environments, 0);
  assert.equal(deps.apiRequests, 1);
  assert.equal(mod.aDesDependants(deps), true);
});
