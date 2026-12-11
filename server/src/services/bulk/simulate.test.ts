import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Base jetable, posée avant l'import du runner (il lit la configuration au chargement).
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ih-bulk-simulate-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db")}`;
process.env.MASTER_KEY ??= "0".repeat(64);
process.env.MIGRATIONS_DIR ??= path.join(__dirname, "../../../prisma/migrations");

type Prisma = typeof import("../../lib/prisma")["prisma"];
let prisma: Prisma;
let environmentId = "";
let requestId = "";

before(async () => {
  const { runMigrations } = await import("../../lib/migrate");
  await runMigrations();
  prisma = (await import("../../lib/prisma")).prisma;
  const { encryptValues } = await import("../crypto");

  const auth = await prisma.authMethod.create({
    data: {
      name: "Basic",
      definition: JSON.stringify({
        mode: "basic",
        fields: [
          { key: "user", label: "User", secret: false },
          { key: "pass", label: "Pass", secret: true },
        ],
        injection: { header: "Authorization", value_template: "Basic {{base64(user:pass)}}" },
      }),
    },
  });
  // Port 9 (discard) : un appel réellement envoyé échouerait, la simulation ne doit rien envoyer.
  const solution = await prisma.solution.create({
    data: { name: "Tenant", formatUrlTenant: "http://127.0.0.1:9", formatUrlApi: "http://127.0.0.1:9/api", authMethodId: auth.id },
  });
  const client = await prisma.client.create({ data: { name: "Acme" } });
  const env = await prisma.environment.create({
    data: { clientId: client.id, solutionId: solution.id, classification: "development", tenantName: "acme-dev" },
  });
  await prisma.credential.create({ data: { environmentId: env.id, values: encryptValues({ user: "u", pass: "p" }) } });
  environmentId = env.id;

  const request = await prisma.apiRequest.create({
    data: {
      solutionId: solution.id,
      name: "Add member",
      method: "POST",
      pathTemplate: "/groups/{group}/members",
      headers: "[]",
      queryParams: "[]",
      bodyType: "json",
      bodyTemplate: '{"user":"{user}"}',
      params: JSON.stringify([
        { key: "group", label: "Group", type: "string", required: true },
        { key: "user", label: "User", type: "string", required: true },
      ]),
      pagination: JSON.stringify({ mode: "none" }),
      extraction: JSON.stringify({ rootPath: "", mapping: {} }),
    },
  });
  requestId = request.id;
});

after(async () => {
  await prisma.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("simulation from a CSV walks conditions, loops and stops without sending or waiting", async () => {
  const { createBulkScenarioSchema } = await import("../../schemas/bulkScenario.schema");
  const { planScenario } = await import("./plan.service");
  const { startBulkRun, getRun, runRows } = await import("./runner.service");

  const { steps } = createBulkScenarioSchema.parse({ name: "Onboard", steps: [
    {
      target: {
        kind: "condition",
        left: "{status}",
        operator: "equals",
        right: "active",
        then: [
          // 60 s : si la simulation attendait, le test dépasserait son délai.
          { target: { kind: "wait", seconds: 60 } },
          {
            target: {
              kind: "forEach",
              items: "{groups}",
              separator: ";",
              as: "group",
              steps: [
                {
                  target: { kind: "request", id: requestId },
                  mappings: [
                    { param: "group", source: { kind: "output", alias: "group" } },
                    { param: "user", source: { kind: "column", name: "email" } },
                  ],
                },
              ],
            },
          },
        ],
        else: [{ target: { kind: "stop", outcome: "skipped" } }],
      },
    },
  ] });
  const rows = [
    { email: "a@x.io", status: "Active", groups: "g1; g2" },
    { email: "b@x.io", status: "inactive", groups: "g3" },
  ];
  const environments = [
    { id: environmentId, solutionId: "", solutionName: "Tenant", clientName: "Acme", classification: "development", tenantName: "acme-dev" },
  ];
  environments[0].solutionId = (await prisma.environment.findUniqueOrThrow({ where: { id: environmentId } })).solutionId;

  const plan = await planScenario(steps, environments, ["email", "status", "groups"]);
  assert.equal(plan.runnable, true, JSON.stringify(plan.steps.map((s) => s.missing)));

  const runId = await startBulkRun({ scenario: { name: "Onboard", steps }, plan, rows, simulate: true });
  const debut = Date.now();
  while (getRun(runId)!.progress.status === "running") {
    assert.ok(Date.now() - debut < 5000, "simulation took too long (did it wait?)");
    await new Promise((r) => setTimeout(r, 20));
  }

  const { progress } = getRun(runId)!;
  assert.deepEqual(progress.failures, []);
  assert.equal(progress.okRows, 1);
  assert.equal(progress.skippedRows, 1);
  assert.equal(progress.callsMade, 0);
  assert.deepEqual(progress.stepStats["0"], { ok: 2, failed: 0, then: 1, else: 1 });
  assert.equal(progress.stepStats["0.then.1.steps.0"].ok, 2);

  const [ligne1, ligne2] = runRows(runId, false)!.sort((a, b) => a.row - b.row);
  assert.deepEqual(
    ligne1.simulated!.map((c) => `${c.method} ${c.url} ${c.body}`),
    [
      'POST http://127.0.0.1:9/api/groups/g1/members {"user":"a@x.io"}',
      'POST http://127.0.0.1:9/api/groups/g2/members {"user":"a@x.io"}',
    ]
  );
  assert.equal(ligne2.skipped, true);
  assert.deepEqual(ligne2.simulated, []);
});
