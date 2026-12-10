import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

// Base jetable, configurée avant l'import.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ih-widget-update-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db")}`;
process.env.MASTER_KEY ??= "0".repeat(64);
process.env.MIGRATIONS_DIR ??= path.join(__dirname, "../../../prisma/migrations");

let prisma: typeof import("../../lib/prisma").prisma;
let server: Server;
let base: string;
let widgetId: string;

const MAPPINGS = [{ field: "status", entries: [{ value: "OK", label: "OK", color: "good" }, { value: "KO", label: "KO", color: "critical" }] }];

before(async () => {
  const { runMigrations } = await import("../../lib/migrate");
  await runMigrations();
  ({ prisma } = await import("../../lib/prisma"));
  const express = (await import("express")).default;
  const { dashboardWidgetRouter } = await import("../../routes/dashboardWidget.route");
  const { errorHandler } = await import("../../middleware/errorHandler");
  const app = express();
  app.use(express.json());
  app.use("/api/dashboard-widgets", dashboardWidgetRouter);
  app.use(errorHandler);
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const auth = await prisma.authMethod.create({ data: { name: "a", definition: "{}" } });
  const sol = await prisma.solution.create({ data: { name: "s", formatUrlTenant: "x", formatUrlApi: "x", authMethodId: auth.id } });
  const w = await prisma.dashboardWidget.create({
    data: {
      solutionId: sol.id,
      title: "Clusters by status",
      type: "pie",
      capabilityKey: "isc.clusters",
      aggregation: JSON.stringify({ mode: "countBy", field: "status" }),
      valueMappings: JSON.stringify(MAPPINGS),
      layout: JSON.stringify({ w: 1 }),
    },
  });
  widgetId = w.id;
});

after(async () => {
  server.close();
  await prisma.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("une mise à jour partielle d'un widget garde ses correspondances et leur sévérité", async () => {
  const { apercuLot, appliquerLot } = await import("./actions.service");
  const lot = { actions: [{ op: "update" as const, type: "widget" as const, id: widgetId, data: { severityField: "status" } }] };
  const [apercu] = await apercuLot(lot);
  assert.deepEqual(apercu.errors, []);
  const [resultat] = await appliquerLot(lot, base);
  assert.equal(resultat.status, "ok", resultat.error);
  const row = await prisma.dashboardWidget.findUniqueOrThrow({ where: { id: widgetId } });
  assert.equal(row.severityField, "status");
  assert.deepEqual(JSON.parse(row.valueMappings), MAPPINGS);
});

test("une propriété inconnue est refusée, pas ignorée", async () => {
  const { apercuLot } = await import("./actions.service");
  const [apercu] = await apercuLot({ actions: [{ op: "update", type: "widget" as const, id: widgetId, data: { severity: "critical" } }] });
  assert.ok(apercu.errors.some((e) => e.includes("severity")), apercu.errors.join(" ; "));
});

test("la sévérité par valeur est documentée et visible dans le contexte", async () => {
  const { documentationActions } = await import("./actions.service");
  assert.match(documentationActions(), /good, neutral, warning, serious or critical/);
  const { blocConfiguration } = await import("./context.service");
  assert.match(await blocConfiguration(), /"color":"critical"/);
});

test("l'export d'un dashboard transporte la sévérité de chaque valeur", async () => {
  const { exportDashboards } = await import("../exportImport/dashboard.ie");
  const w = await prisma.dashboardWidget.findUniqueOrThrow({ where: { id: widgetId } });
  const d = await prisma.dashboard.create({ data: { solutionId: w.solutionId, name: "Platform health", widgetIds: JSON.stringify([widgetId]) } });
  const [exporte] = await exportDashboards(prisma, [d.id]);
  assert.deepEqual(exporte.widgets[0].valueMappings, MAPPINGS);
});

test("aucune mise à jour ne réécrit un champ que l'assistant n'a pas envoyé", async () => {
  const { ACTION_TYPES } = await import("./actions.registry");
  for (const [key, def] of Object.entries(ACTION_TYPES as Record<string, import("./actions.registry").TypeAction>)) {
    if (def.complet) continue; // complété de l'état actuel avant l'envoi
    const vide = def.update.schema.safeParse({});
    assert.ok(vide.success, `${key} : une mise à jour vide devrait être valide (champs partiels)`);
    assert.deepEqual(vide.data, {}, `${key} : une valeur par défaut écraserait un champ non envoyé`);
  }
});

test("modifier une requête lue par le comparateur ou le modèle d'identité est signalé et bloque le mode automatique", async () => {
  const w = await prisma.dashboardWidget.findUniqueOrThrow({ where: { id: widgetId } });
  const cap = await prisma.apiCapability.create({ data: { key: "isc.sources.list", label: "Sources", kind: "collection", contract: JSON.stringify({ fields: [] }) } });
  const vide = JSON.stringify([]);
  const req = await prisma.apiRequest.create({
    data: { solutionId: w.solutionId, capabilityId: cap.id, name: "ISC - List sources", method: "GET", pathTemplate: "/sources/v1", headers: vide, queryParams: vide, params: vide, pagination: JSON.stringify({ mode: "none" }), extraction: JSON.stringify({ rootPath: "", mapping: {} }) },
  });
  const { apercuLot } = await import("./actions.service");
  const [risque] = await apercuLot({ actions: [{ op: "update", type: "request" as const, id: req.id, data: { pathTemplate: "/v3/sources" } }] });
  assert.equal(risque.critical, true);
  const kinds = risque.impacts!.map((i) => i.kind);
  assert.ok(kinds.includes("visualizer") && kinds.includes("comparator"), JSON.stringify(risque.impacts));

  const [renommage] = await apercuLot({ actions: [{ op: "update", type: "request" as const, id: req.id, data: { name: "Sources (ISC)" } }] });
  assert.equal(renommage.critical, undefined);

  const { blocConfiguration } = await import("./context.service");
  assert.match(await blocConfiguration(), /ISC - List sources.*⚠ read by: identity model SailPoint ISC/);
});

test("dupliquer puis modifier la copie dans le même lot laisse l'original intact", async () => {
  const { apercuLot, appliquerLot } = await import("./actions.service");
  const lot = {
    actions: [
      { op: "duplicate" as const, type: "widget" as const, id: widgetId, ref: "copie", data: {} },
      { op: "update" as const, type: "widget" as const, id: "$ref:copie", data: { title: "Clusters (copy)" } },
    ],
  };
  const apercu = await apercuLot(lot);
  assert.deepEqual(apercu.map((a) => a.errors), [[], []]);
  const results = await appliquerLot(lot, base);
  assert.deepEqual(results.map((r) => r.status), ["ok", "ok"], JSON.stringify(results));
  const copie = await prisma.dashboardWidget.findUniqueOrThrow({ where: { id: results[0].id! } });
  assert.equal(copie.title, "Clusters (copy)");
  assert.deepEqual(JSON.parse(copie.valueMappings), MAPPINGS);
  assert.equal((await prisma.dashboardWidget.findUniqueOrThrow({ where: { id: widgetId } })).title, "Clusters by status");
});

test("une création qui ressemble à un objet existant est signalée", async () => {
  const w = await prisma.dashboardWidget.findUniqueOrThrow({ where: { id: widgetId } });
  const { apercuLot } = await import("./actions.service");
  const [widget, requete, capability] = await apercuLot({
    actions: [
      { op: "create", type: "widget", data: { solutionId: w.solutionId, title: "Autre", type: "pie", capabilityKey: "isc.clusters", aggregation: { field: "status", mode: "countBy" } } },
      { op: "create", type: "request", data: { solutionId: w.solutionId, name: "Sources bis", method: "GET", pathTemplate: "/sources/v1" } },
      { op: "create", type: "capability", data: { key: "isc.sources.list", label: "x", kind: "collection" } },
    ],
  });
  assert.match(widget.warnings?.join() ?? "", /Clusters by status/);
  assert.match(requete.warnings?.join() ?? "", /ISC - List sources/);
  assert.match(capability.warnings?.join() ?? "", /isc\.sources\.list/);
});

test("lecture : bloc ih-read et définition de l'objet ouvert à l'écran", async () => {
  const { extraireLecture, lireDefinitions } = await import("./reading.service");
  const req = await prisma.apiRequest.findFirstOrThrow({ where: { name: "ISC - List sources" } });
  const lectures = extraireLecture('```ih-read\n[{ "type": "request", "id": "' + req.id + '" }, { "type": "nope", "id": "x" }]\n```');
  assert.equal(lectures?.length, 2);
  const texte = await lireDefinitions(lectures!);
  assert.match(texte, /"pathTemplate": "\/sources\/v1"/);
  assert.match(texte, /"pagination": \{\n  "mode": "none"/);
  assert.match(texte, /Unknown type/);
  assert.equal(extraireLecture("pas de bloc"), null);

  const { construirePromptSysteme } = await import("./context.service");
  const { reglagesAssistant } = await import("./assistantSettings.service");
  const prompt = await construirePromptSysteme(await reglagesAssistant(), { path: `/admin/api-catalog?solution=${req.solutionId}&request=${req.id}` }, "en");
  assert.match(prompt, /Object on screen: `request`[\s\S]*"\/sources\/v1"/);
});
