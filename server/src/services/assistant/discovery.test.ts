import { test } from "node:test";
import assert from "node:assert/strict";
import { comparerChamps, resumeDecouverte } from "./discovery.logic";

test("comparerChamps : nouveaux et absents, insensible à la casse", () => {
  const { newFields, missingFields } = comparerChamps(
    [{ key: "id" }, { key: "Name" }, { key: "legacyField" }],
    [
      { key: "id", type: "string", presentInAll: true },
      { key: "name", type: "string", presentInAll: true },
      { key: "connectorAttributes", type: "object", presentInAll: false },
    ]
  );
  assert.deepEqual(newFields.map((f) => f.key), ["connectorAttributes"]);
  assert.deepEqual(missingFields, ["legacyField"]);
});

test("resumeDecouverte : noms et types seulement", () => {
  const texte = resumeDecouverte({
    implementerId: "r1",
    implementerType: "request",
    implementerName: "ISC - List sources",
    environment: "Acme · PROD (acme)",
    rootPathUsed: "",
    sampledItems: 3,
    newFields: [{ key: "connectorAttributes", type: "object", presentInAll: false }],
    missingFields: ["legacyField"],
    addedFields: ["connectorAttributes"],
  });
  assert.match(texte, /connectorAttributes \(object\)/);
  assert.match(texte, /absents de l'échantillon : legacyField/);
  assert.match(texte, /ajoutés au contrat par l'utilisateur : connectorAttributes/);
});

test("comparerChamps : suit le mapping d'extraction", () => {
  const { newFields, missingFields } = comparerChamps(
    [{ key: "id" }, { key: "displayName" }, { key: "raw" }],
    [
      { key: "id", type: "string", presentInAll: true },
      { key: "name", type: "string", presentInAll: true },
    ],
    { id: "id", displayName: "name", raw: "." }
  );
  assert.deepEqual(newFields, []);
  assert.deepEqual(missingFields, []);
});
