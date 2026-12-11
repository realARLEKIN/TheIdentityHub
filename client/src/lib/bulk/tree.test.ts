import { test } from "node:test";
import assert from "node:assert/strict";
import type { BulkStep } from "../types";
import { aliasAvant, deplacer, etapeA, inserer, listeA, parcourir, supprimer } from "./tree";

const appel = (id: string, outputs: { as: string; fromPath: string }[] = []): BulkStep => ({
  target: { kind: "request", id },
  mappings: [],
  outputs,
  onError: "stopRow",
});
const arbre = (): BulkStep[] => [
  appel("search", [{ as: "identityId", fromPath: "id" }]),
  {
    target: {
      kind: "condition",
      left: "{identityId}",
      operator: "isEmpty",
      right: "",
      then: [appel("create"), { target: { kind: "forEach", items: "{groups}", separator: ";", as: "group", steps: [appel("grant")] }, mappings: [], outputs: [], onError: "stopRow" }],
      else: [],
    },
    mappings: [],
    outputs: [],
    onError: "stopRow",
  },
  appel("close"),
];
const ids = (steps: BulkStep[]) => {
  const out: string[] = [];
  parcourir(steps, (s, p) => out.push(`${p}:${s.target.kind === "request" ? s.target.id : s.target.kind}`));
  return out;
};

test("lecture par chemin", () => {
  assert.equal((etapeA(arbre(), "1.then.1.steps.0")!.target as { id: string }).id, "grant");
  assert.equal(listeA(arbre(), "1.else")?.length, 0);
  assert.equal(listeA(arbre(), "0.then"), undefined);
});

test("insertion et suppression sans muter l'original", () => {
  const a = arbre();
  const b = inserer(a, "1.else", 0, appel("update"));
  assert.equal(listeA(a, "1.else")?.length, 0);
  assert.equal((etapeA(b, "1.else.0")!.target as { id: string }).id, "update");
  assert.deepEqual(ids(supprimer(b, "1")), ["0:search", "1:close"]);
});

test("déplacement : même liste, vers une branche, refus dans son propre sous-arbre", () => {
  const vers = deplacer(arbre(), "0", "", 3)!;
  assert.deepEqual(ids(vers.steps).filter((x) => !x.includes(".")), ["0:condition", "1:close", "2:search"]);
  assert.equal(vers.path, "2");
  const dansBranche = deplacer(arbre(), "2", "1.else", 0)!;
  assert.equal(dansBranche.path, "1.else.0");
  assert.equal((etapeA(dansBranche.steps, "1.else.0")!.target as { id: string }).id, "close");
  // Retirer l'étape 0 décale la condition : la branche visée devient 0.then.
  const decale = deplacer(arbre(), "0", "1.then", 0)!;
  assert.equal(decale.path, "0.then.0");
  assert.equal((etapeA(decale.steps, "0.then.0")!.target as { id: string }).id, "search");
  assert.equal(deplacer(arbre(), "1", "1.then", 0), null);
});

test("alias visibles avant une étape", () => {
  assert.deepEqual(aliasAvant(arbre(), "1.then.1.steps.0"), ["identityId", "group"]);
  assert.deepEqual(aliasAvant(arbre(), "2"), ["identityId"]);
});
