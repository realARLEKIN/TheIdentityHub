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

test("package < v17 : sections renommées, package v17 laissé tel quel", () => {
  const ancien = {
    formatVersion: 16,
    environnements: [{ ref: "e", nomTenant: "acme", actif: true }],
    dashboards: [{ nom: "D", widgets: [{ titre: "W", valueMappings: [{ field: "s", entries: [{ value: "KO", couleur: "critical" }] }] }] }],
    procedures: [{ nom: "P", contenu: "# x", tags: [] }],
    flowMatrixTemplates: [{ nom: "T", contenu: { zones: [], systemes: [{ nom: "AD" }], connexions: [] } }],
    bulkScenarios: [{ nom: "B", ordre: 2, steps: [{ nom: "s1" }] }],
  };
  assert.deepEqual(legacy.upgradeLegacyPackage(ancien), {
    formatVersion: 16,
    environments: [{ ref: "e", tenantName: "acme", active: true }],
    dashboards: [{ name: "D", widgets: [{ title: "W", valueMappings: [{ field: "s", entries: [{ value: "KO", color: "critical" }] }] }] }],
    procedures: [{ name: "P", content: "# x", tags: [] }],
    flowMatrixTemplates: [{ name: "T", content: { zones: [], systems: [{ name: "AD" }], connections: [] } }],
    bulkScenarios: [{ name: "B", position: 2, steps: [{ name: "s1" }] }],
  });
  const actuel = { formatVersion: 17, procedures: [{ nom: "garde ce nom" }] };
  assert.equal(legacy.upgradeLegacyPackage(actuel), actuel);
});

test("définition d'authentification : en-têtes de la requête de jeton et de l'injection", async () => {
  const { authDefinitionSchema } = await import("../schemas/authDefinition.schema");
  const jeton = legacy.authDefinition({
    mode: "token_request",
    champs: [{ cle: "client_id", label: "Client ID", secret: false }],
    token_request: { method: "POST", path: "/oauth/token", headers: [{ nom: "Accept", value_template: "application/json" }], body_type: "none" },
    token_extraction: { token_path: "access_token" },
    injection: { header: "Authorization", value_template: "Bearer {access_token}" },
  });
  assert.ok(authDefinitionSchema.safeParse(jeton).success, JSON.stringify(jeton));
  const custom = legacy.authDefinition({ mode: "custom", fields: [{ key: "k", label: "K", secret: true }], injection: { headers: [{ nom: "X-Api-Key", value_template: "{k}" }] } });
  assert.ok(authDefinitionSchema.safeParse(custom).success, JSON.stringify(custom));
});
