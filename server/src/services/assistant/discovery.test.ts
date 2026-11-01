import { test } from "node:test";
import assert from "node:assert/strict";
import { comparerChamps, resumeDecouverte } from "./discovery.logic";

test("comparerChamps : nouveaux et absents, insensible à la casse", () => {
  const { nouveaux, absents } = comparerChamps(
    [{ cle: "id" }, { cle: "Name" }, { cle: "legacyField" }],
    [
      { cle: "id", type: "string", presentInAll: true },
      { cle: "name", type: "string", presentInAll: true },
      { cle: "connectorAttributes", type: "object", presentInAll: false },
    ]
  );
  assert.deepEqual(nouveaux.map((f) => f.cle), ["connectorAttributes"]);
  assert.deepEqual(absents, ["legacyField"]);
});

test("resumeDecouverte : noms et types seulement", () => {
  const texte = resumeDecouverte({
    implementeurId: "r1",
    implementeurType: "request",
    implementeurNom: "ISC - List sources",
    environnement: "Acme · PROD (acme)",
    rootPathUsed: "",
    sampledItems: 3,
    nouveaux: [{ cle: "connectorAttributes", type: "object", presentInAll: false }],
    absents: ["legacyField"],
    ajoutes: ["connectorAttributes"],
  });
  assert.match(texte, /connectorAttributes \(object\)/);
  assert.match(texte, /absents de l'échantillon : legacyField/);
  assert.match(texte, /ajoutés au contrat par l'utilisateur : connectorAttributes/);
});

test("comparerChamps : suit le mapping d'extraction", () => {
  const { nouveaux, absents } = comparerChamps(
    [{ cle: "id" }, { cle: "displayName" }, { cle: "raw" }],
    [
      { cle: "id", type: "string", presentInAll: true },
      { cle: "name", type: "string", presentInAll: true },
    ],
    { id: "id", displayName: "name", raw: "." }
  );
  assert.deepEqual(nouveaux, []);
  assert.deepEqual(absents, []);
});
