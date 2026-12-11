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
let solutionId = "";
let requestId = "";

/** Requête du catalogue sur la solution de test ; `params` liste les clés obligatoires. */
async function creerRequete(
  method: string,
  pathTemplate: string,
  params: string[],
  extra: { bodyTemplate?: string; capabilityId?: string } = {}
) {
  const request = await prisma.apiRequest.create({
    data: {
      solutionId,
      name: `${method} ${pathTemplate}`,
      method,
      pathTemplate,
      headers: "[]",
      queryParams: "[]",
      bodyType: extra.bodyTemplate ? "json" : "none",
      bodyTemplate: extra.bodyTemplate ?? null,
      params: JSON.stringify(params.map((key) => ({ key, label: key, type: "string", required: true }))),
      pagination: JSON.stringify({ mode: "none" }),
      extraction: JSON.stringify({ rootPath: "", mapping: {} }),
      capabilityId: extra.capabilityId ?? null,
    },
  });
  return request.id;
}

async function creerCapability(key: string) {
  const capability = await prisma.apiCapability.create({
    data: { key, label: key, kind: "item", contract: JSON.stringify({ fields: [] }) },
  });
  return capability.id;
}

/** Planifie puis simule le scénario sur les lignes, et attend la fin (5 s au plus : aucune attente réelle). */
async function simuler(rawSteps: unknown[], rows: Record<string, string>[]) {
  const { createBulkScenarioSchema } = await import("../../schemas/bulkScenario.schema");
  const { planScenario } = await import("./plan.service");
  const { startBulkRun, getRun, runRows } = await import("./runner.service");

  const { steps } = createBulkScenarioSchema.parse({ name: "Scenario", steps: rawSteps });
  const environments = [
    { id: environmentId, solutionId, solutionName: "Tenant", clientName: "Acme", classification: "development", tenantName: "acme-dev" },
  ];
  const plan = await planScenario(steps, environments, Object.keys(rows[0]));
  assert.equal(plan.runnable, true, JSON.stringify(plan.steps.map((s) => [s.path, s.resolved, s.missing])));

  const runId = await startBulkRun({ scenario: { name: "Scenario", steps }, plan, rows, simulate: true });
  const debut = Date.now();
  while (getRun(runId)!.progress.status === "running") {
    assert.ok(Date.now() - debut < 5000, "simulation took too long (did it wait?)");
    await new Promise((r) => setTimeout(r, 20));
  }
  return { progress: getRun(runId)!.progress, rows: runRows(runId, false)!.sort((a, b) => a.row - b.row) };
}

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
  solutionId = solution.id;
  const client = await prisma.client.create({ data: { name: "Acme" } });
  const env = await prisma.environment.create({
    data: { clientId: client.id, solutionId, classification: "development", tenantName: "acme-dev" },
  });
  await prisma.credential.create({ data: { environmentId: env.id, values: encryptValues({ user: "u", pass: "p" }) } });
  environmentId = env.id;

  requestId = await creerRequete("POST", "/groups/{group}/members", ["group", "user"], { bodyTemplate: '{"user":"{user}"}' });
});

after(async () => {
  await prisma.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("simulation from a CSV walks conditions, loops and stops without sending or waiting", async () => {
  const { progress, rows } = await simuler([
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
  ], [
    { email: "a@x.io", status: "Active", groups: "g1; g2" },
    { email: "b@x.io", status: "inactive", groups: "g3" },
  ]);

  assert.deepEqual(progress.failures, []);
  assert.equal(progress.okRows, 1);
  assert.equal(progress.skippedRows, 1);
  assert.equal(progress.callsMade, 0);
  assert.deepEqual(progress.stepStats["0"], { ok: 2, failed: 0, then: 1, else: 1 });
  assert.equal(progress.stepStats["0.then.1.steps.0"].ok, 2);

  const [ligne1, ligne2] = rows;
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

test("simulation resolves sequence and capability steps, chaining outputs through markers", async () => {
  const { MARQUEUR_SIMULATION } = await import("./runner.service");

  // Séquence directe : source (recherche de l'utilisateur) puis une étape itérée.
  const chercher = await creerRequete("GET", "/users/{login}", ["login"]);
  const droits = await creerRequete("GET", "/users/{id}/entitlements", ["id"]);
  const sequence = await prisma.apiSequence.create({
    data: {
      solutionId,
      name: "Find user with entitlements",
      steps: JSON.stringify([
        { role: "source", requestId: chercher, inputBindings: [] },
        { role: "iterate", requestId: droits, inputBindings: [{ param: "id", fromPath: "id" }] },
      ]),
    },
  });

  // Capability servie par une requête.
  await creerRequete("POST", "/users/{id}/disable", ["id", "reason"], {
    bodyTemplate: '{"reason":"{reason}"}',
    capabilityId: await creerCapability("user.disable"),
  });
  // Capability servie par une séquence (aucune requête ne l'implémente).
  const lister = await creerRequete("GET", "/users/{id}/accounts", ["id"]);
  await prisma.apiSequence.create({
    data: {
      solutionId,
      name: "List accounts",
      capabilityId: await creerCapability("user.accounts"),
      steps: JSON.stringify([{ role: "source", requestId: lister, inputBindings: [] }]),
    },
  });

  const { progress, rows } = await simuler(
    [
      {
        target: {
          kind: "condition",
          left: "{action}",
          operator: "equals",
          right: "leave",
          then: [
            {
              name: "Find user",
              target: { kind: "sequence", id: sequence.id },
              mappings: [{ param: "login", source: { kind: "column", name: "login" } }],
              outputs: [{ as: "uid", fromPath: "id" }],
            },
            {
              target: { kind: "capability", key: "user.accounts" },
              mappings: [{ param: "id", source: { kind: "output", alias: "uid" } }],
            },
            {
              target: { kind: "capability", key: "user.disable" },
              mappings: [
                { param: "id", source: { kind: "output", alias: "uid" } },
                { param: "reason", source: { kind: "constant", value: "leaver" } },
              ],
            },
          ],
          else: [{ target: { kind: "stop", outcome: "skipped" } }],
        },
      },
    ],
    [
      { login: "jdoe", action: "leave" },
      { login: "asmith", action: "stay" },
    ]
  );

  assert.deepEqual(progress.failures, []);
  assert.equal(progress.okRows, 1);
  assert.equal(progress.skippedRows, 1);
  assert.equal(progress.callsMade, 0);
  for (const path of ["0.then.0", "0.then.1", "0.then.2"]) assert.equal(progress.stepStats[path].ok, 1, path);

  // Sortie inconnue en simulation : la suite reçoit le marqueur visible, encodé dans l'URL.
  const uid = encodeURIComponent(`${MARQUEUR_SIMULATION}uid»`);
  const [ligne1, ligne2] = rows;
  assert.deepEqual(
    ligne1.simulated!.map((c) => `${c.method} ${c.url}${c.body ? ` ${c.body}` : ""}`),
    [
      // Séquence : seule la requête source est montrée (l'itération dépend de sa réponse).
      "GET http://127.0.0.1:9/api/users/jdoe",
      `GET http://127.0.0.1:9/api/users/${uid}/accounts`,
      `POST http://127.0.0.1:9/api/users/${uid}/disable {"reason":"leaver"}`,
    ]
  );
  assert.equal(ligne2.skipped, true);
  assert.deepEqual(ligne2.simulated, []);
});
