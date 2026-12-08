import { before, test } from "node:test";
import assert from "node:assert/strict";

// Configuration Docker : écoute sur toutes les interfaces. Posée avant l'import (env lu au chargement).
process.env.HOST = "0.0.0.0";
process.env.ACCESS_TOKEN ??= "x".repeat(32);
process.env.DATABASE_URL ??= "file:./unused.db";
process.env.MASTER_KEY ??= "0".repeat(64);

let adresseLocale: typeof import("./actions.service").adresseLocale;
before(async () => {
  ({ adresseLocale } = await import("./actions.service"));
});

test("en écoute sur 0.0.0.0, l'assistant rappelle l'API par la boucle locale, pas par l'IP du conteneur", () => {
  assert.equal(adresseLocale("172.17.0.2", 3000), "http://127.0.0.1:3000");
  assert.equal(adresseLocale("::ffff:172.17.0.2", 3000), "http://127.0.0.1:3000");
});
