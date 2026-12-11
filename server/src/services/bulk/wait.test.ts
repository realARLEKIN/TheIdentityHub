import { test } from "node:test";
import assert from "node:assert/strict";
import { createBulkScenarioSchema } from "../../schemas/bulkScenario.schema";
import { attendre } from "./wait";

test("une étape d'attente est bornée entre 1 et 300 secondes", () => {
  const scenario = (seconds: number) => ({ name: "S", steps: [{ target: { kind: "wait", seconds } }] });
  assert.equal(createBulkScenarioSchema.safeParse(scenario(5)).success, true);
  assert.equal(createBulkScenarioSchema.safeParse(scenario(0)).success, false);
  assert.equal(createBulkScenarioSchema.safeParse(scenario(301)).success, false);
  assert.equal(createBulkScenarioSchema.safeParse(scenario(1.5)).success, false);
});

test("attendre rend la main dès que le lot est annulé", async () => {
  const state = { cancelled: false };
  const debut = Date.now();
  setTimeout(() => (state.cancelled = true), 50);
  await attendre(10_000, state);
  assert.ok(Date.now() - debut < 1000);
});

test("attendre patiente la durée demandée", async () => {
  const debut = Date.now();
  await attendre(120, { cancelled: false });
  assert.ok(Date.now() - debut >= 115);
});
