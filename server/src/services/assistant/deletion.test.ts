import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Base jetable, configurée avant l'import.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ih-deletion-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db")}`;
process.env.MASTER_KEY ??= "0".repeat(64);
process.env.MIGRATIONS_DIR ??= path.join(__dirname, "../../../prisma/migrations");

/** Type affiché dans le plan pour chaque modèle rattaché à une solution. */
const TYPE_DU_MODELE: Record<string, string> = {
  Environnement: "environnement",
  ApiRequestFolder: "folder",
  ApiRequest: "request",
  ApiSequence: "sequence",
  Dashboard: "dashboard",
  DashboardWidget: "widget",
  Procedure: "procedure",
  ComparatorType: "comparatorType",
};

let prisma: typeof import("../../lib/prisma").prisma;
let Prisma: typeof import("@prisma/client").Prisma;

before(async () => {
  const { runMigrations } = await import("../../lib/migrate");
  await runMigrations();
  ({ prisma } = await import("../../lib/prisma"));
  ({ Prisma } = await import("@prisma/client"));
});

after(async () => {
  await prisma.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("le plan de suppression d'une solution liste tout ce que la base ou la route efface avec elle", async () => {
  const { planSuppression } = await import("./deletion.service");
  // Modèles qui pointent vers une solution, lus dans le schéma : un nouveau modèle fait échouer ce test.
  const modeles = Prisma.dmmf.datamodel.models.filter((m) =>
    m.fields.some((f) => f.type === "Solution" && (f.relationFromFields?.length ?? 0) > 0)
  );
  for (const m of modeles) assert.ok(TYPE_DU_MODELE[m.name], `${m.name} dépend d'une solution mais n'est pas dans le plan`);

  const auth = await prisma.authMethod.create({ data: { nom: "a", definition: "{}" } });
  const sol = await prisma.solution.create({ data: { nom: "s", formatUrlTenant: "x", formatUrlApi: "x", authMethodId: auth.id } });
  const client = await prisma.client.create({ data: { nom: "c" } });

  // Une ligne de chaque modèle, champs obligatoires remplis d'une valeur quelconque.
  for (const m of modeles) {
    const data: Record<string, unknown> = {};
    for (const f of m.fields) {
      if (f.kind !== "scalar" || !f.isRequired || f.hasDefaultValue || f.isUpdatedAt) continue;
      if (f.name === "solutionId") data[f.name] = sol.id;
      else if (f.name === "clientId") data[f.name] = client.id;
      else data[f.name] = ({ String: "x", Int: 0, Float: 0, Boolean: false, DateTime: new Date() } as Record<string, unknown>)[f.type];
    }
    const delegue = (prisma as unknown as Record<string, { create(a: unknown): Promise<unknown> }>)[m.name[0].toLowerCase() + m.name.slice(1)];
    await delegue.create({ data });
  }

  const plan = await planSuppression("solution", sol.id);
  assert.deepEqual(plan.erreurs, []);
  for (const m of modeles) {
    const d = plan.dependances.find((x) => x.type === TYPE_DU_MODELE[m.name]);
    assert.equal(d?.effet, "supprime", `${m.name} absent du plan`);
    assert.equal(d?.total, 1, `${m.name} mal compté`);
  }
});
