import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { createBulkScenarioSchema } from "../../schemas/bulkScenario.schema";
import { elements, evaluer, interpoler, parcourir, referencesDe } from "./steps";

const scenario = {
  name: "Onboarding",
  steps: [
    { target: { kind: "capability", key: "isc.identities.search" }, outputs: [{ as: "identityId", fromPath: "[0].id" }] },
    {
      target: {
        kind: "condition",
        left: "{identityId}",
        operator: "isEmpty",
        then: [
          { target: { kind: "request", id: "create" } },
          { target: { kind: "forEach", items: "{groups}", separator: ";", as: "group", steps: [{ target: { kind: "request", id: "grant" } }] } },
        ],
        else: [{ target: { kind: "stop" } }],
      },
    },
    { target: { kind: "set", as: "status", value: "done for {email}" } },
  ],
};

test("le schéma accepte un arbre et applique les valeurs par défaut", () => {
  const parsed = createBulkScenarioSchema.parse(scenario);
  const cond = parsed.steps[1].target;
  assert.equal(cond.kind, "condition");
  if (cond.kind !== "condition") return;
  assert.equal(cond.right, "");
  assert.equal(cond.else[0].target.kind, "stop");
  assert.deepEqual(cond.else[0].target, { kind: "stop", outcome: "skipped" });
});

test("un alias en double est refusé, même dans une branche", () => {
  const doublon = structuredClone(scenario);
  (doublon.steps[2].target as { as: string }).as = "group";
  assert.equal(createBulkScenarioSchema.safeParse(doublon).success, false);
});

test("l'imbrication est bornée", () => {
  let steps: unknown[] = [{ target: { kind: "wait", seconds: 1 } }];
  for (let i = 0; i < 6; i++) steps = [{ target: { kind: "forEach", items: "{x}", as: `a${i}`, steps } }];
  assert.equal(createBulkScenarioSchema.safeParse({ name: "S", steps }).success, false);
});

test("le parcours donne des chemins stables, en profondeur d'abord", () => {
  const paths: string[] = [];
  parcourir(createBulkScenarioSchema.parse(scenario).steps, (_s, path) => paths.push(path));
  assert.deepEqual(paths, ["0", "1", "1.then.0", "1.then.1", "1.then.1.steps.0", "1.else.0", "2"]);
});

test("gabarits, conditions et éléments de boucle", () => {
  assert.deepEqual(referencesDe("{a} and { b }"), ["a", "b"]);
  assert.equal(interpoler("{x}-{col}-{none}", { col: "c", x: "colonne" }, { x: "sortie" }), "sortie-c-");
  assert.deepEqual(elements("{g}", ";", { g: "Finance; VPN ;;" }, {}), ["Finance", "VPN"]);
  assert.equal(evaluer("isEmpty", " ", ""), true);
  assert.equal(evaluer("equals", "Active", "active"), true);
  assert.equal(evaluer("contains", "Finance team", "FIN"), true);
  assert.equal(evaluer("matches", "a@corp.com", "@corp\\.com$"), true);
  assert.equal(evaluer("matches", "x", "("), false);
  assert.equal(evaluer("greaterThan", "10", "9"), true);
  assert.equal(evaluer("lessThan", "2026-01-01", "2026-06-01"), true);
});

test("le schéma JSON lu par l'assistant décrit les étapes imbriquées", () => {
  const js = JSON.stringify(z.toJSONSchema(createBulkScenarioSchema, { io: "input", unrepresentable: "any", target: "openapi-3.0" }));
  for (const mot of ["condition", "forEach", "isNotEmpty", "then", "else", "stop"]) assert.ok(js.includes(`"${mot}"`), mot);
});
