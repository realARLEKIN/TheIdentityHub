import { test } from "node:test";
import assert from "node:assert/strict";
import { iso3166, normalizeNames } from "./transformText";
import { evaluateTransform, type EvalContext } from "./identityData";

test("iso3166 : exemples de la documentation SailPoint et entrées acceptées", () => {
  assert.equal(iso3166("United States of America"), "US");
  assert.equal(iso3166("ES", "numeric"), "724");
  assert.equal(iso3166("ESP"), "ES");
  assert.equal(iso3166("724", "alpha3"), "ESP");
  assert.equal(iso3166("España"), "ES");
  assert.equal(iso3166("spain", "alpha3"), "ESP");
  assert.equal(iso3166("4", "alpha2"), "AF", "code numérique sans zéros de tête");
  assert.equal(iso3166("Atlantis"), null);
  assert.equal(iso3166("Congo"), "CG");
});

test("normalizeNames : exemples de la documentation SailPoint", () => {
  assert.equal(normalizeNames("jOHN VON SmITh"), "John von Smith");
  assert.equal(normalizeNames("Dr. JOHN D. O'BRIEN"), "Dr. John D. O'Brien");
  assert.equal(normalizeNames("MARY-JANE DE LA CRUZ"), "Mary-Jane de la Cruz");
  assert.equal(normalizeNames("henry ford iii"), "Henry Ford III");
  assert.equal(normalizeNames("ronald MCDONALD"), "Ronald McDonald");
  assert.equal(normalizeNames("DE SOUZA"), "De Souza", "particule en tête : capitale");
  assert.equal(normalizeNames("ANGUS MACDONALD"), null, "Mac… : règle ISC incertaine, non comparé");
});

test("evaluateTransform : iso3166 et normalizeNames dans une chaîne", () => {
  const ctx: EvalContext = { accounts: new Map([["hr", { COUNTRY: "Germany", LN: "o'neil" }]]), sourceIdByName: new Map([["HR", "hr"]]), identity: {}, transforms: new Map() };
  const acct = (n: string) => ({ type: "accountAttribute", attributes: { sourceName: "HR", attributeName: n } });
  assert.deepEqual(evaluateTransform({ type: "iso3166", attributes: { input: acct("COUNTRY"), format: "alpha3" } }, ctx), { ok: true, value: "DEU" });
  assert.deepEqual(evaluateTransform({ type: "iso3166", attributes: { input: "Narnia" } }, ctx), { ok: true, value: null });
  assert.deepEqual(evaluateTransform({ type: "normalizeNames", attributes: { input: acct("LN") } }, ctx), { ok: true, value: "O'Neil" });
  assert.equal((evaluateTransform({ type: "normalizeNames", attributes: { input: "MACKENZIE" } }, ctx) as { reason: { code: string } }).reason.code, "nameMac");
});
