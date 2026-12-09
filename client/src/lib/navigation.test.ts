import { test } from "node:test";
import assert from "node:assert/strict";
import { pageTransitionKey } from "./navigation";

test("les onglets d'une même section partagent une clé de transition", () => {
  assert.equal(pageTransitionKey("/admin/auth-methods"), pageTransitionKey("/admin/solutions"));
  assert.equal(pageTransitionKey("/admin/packs"), "/admin/solutions");
  assert.equal(pageTransitionKey("/admin/api-capabilities"), pageTransitionKey("/admin/api-catalog"));
  assert.equal(pageTransitionKey("/admin/import-export"), pageTransitionKey("/admin/settings"));
});

test("toute autre adresse garde sa propre clé, sections distinctes comprises", () => {
  assert.equal(pageTransitionKey("/admin/solutions/new"), "/admin/solutions/new");
  assert.equal(pageTransitionKey("/clients/a"), "/clients/a");
  assert.notEqual(pageTransitionKey("/admin/api-catalog"), pageTransitionKey("/admin/settings"));
});
