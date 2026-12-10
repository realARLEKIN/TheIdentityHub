import test from "node:test";
import assert from "node:assert/strict";
import * as legacy from "./legacyKeys";

test("clés françaises converties, clés utilisateur et valeurs anglaises intactes", () => {
  assert.deepEqual(legacy.authDefinition({ type: "basic", champs: [{ cle: "user", secret: false }] }), {
    type: "basic",
    fields: [{ key: "user", secret: false }],
  });
  assert.deepEqual(legacy.params([{ cle: "limit", defaut: "25" }, { key: "x" }]), [{ key: "limit", defaultValue: "25" }, { key: "x" }]);
  assert.deepEqual(legacy.valueMappings([{ field: "s", entries: [{ value: "KO", couleur: "critical" }] }]), [
    { field: "s", entries: [{ value: "KO", color: "critical" }] },
  ]);
  assert.deepEqual(
    legacy.templateContent({
      zones: [{ nom: "DMZ", couleur: "#000000" }],
      systemes: [{ nom: "AD", domaine: "corp", zone: "DMZ" }],
      connexions: [{ source: "AD", destination: "AD", protocole: "LDAPS", port: 636 }],
    }),
    {
      zones: [{ name: "DMZ", color: "#000000" }],
      systems: [{ name: "AD", domain: "corp", zone: "DMZ" }],
      connections: [{ source: "AD", destination: "AD", protocol: "LDAPS", port: 636 }],
    }
  );
  assert.deepEqual(
    legacy.actionsState({
      "0": {
        appliqueLe: "2026-01-01",
        auto: true,
        resultats: [
          { index: 0, statut: "erreur", erreur: "boom" },
          { index: 1, statut: "ok", nom: "W", lien: "/w", dependances: [{ type: "widget", effet: "detache", total: 1, noms: ["a"] }] },
          { index: 2, statut: "ok", decouverte: { implementeurNom: "r", environnement: "DEV", nouveaux: [{ cle: "id" }], absents: [], ajoutes: ["id"] } },
        ],
      },
    }),
    {
      "0": {
        appliedAt: "2026-01-01",
        auto: true,
        results: [
          { index: 0, status: "error", error: "boom" },
          { index: 1, status: "ok", name: "W", link: "/w", dependencies: [{ type: "widget", effect: "detached", total: 1, names: ["a"] }] },
          { index: 2, status: "ok", discovery: { implementerName: "r", environment: "DEV", newFields: [{ key: "id" }], missingFields: [], addedFields: ["id"] } },
        ],
      },
    }
  );
});
