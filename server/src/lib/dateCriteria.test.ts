import { before, test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import * as serveur from "./dateCriteria";

/*
 * Le client garde une copie de ce module pour afficher la date calculée pendant la saisie.
 * Ce test vérifie que les deux copies répondent pareil : une correction faite d'un seul côté
 * ferait diverger l'aperçu et le dashboard. Chemin calculé : le client reste hors du build serveur.
 */
let client: typeof serveur;
before(async () => {
  client = await import(path.join(__dirname, "../../../client/src/lib/dateCriteria.ts"));
});

const MAINTENANT = new Date("2026-03-15T10:30:00Z");

const VALEURS: unknown[] = [
  "2026-03-04", "2026-03-04T08:00:00Z", "2026-03-04T23:30:00+02:00", "2026-03-04 08:00", "03/04/2026", "13/04/2026",
  "04/13/2026", "3/4/26", "2026/03/04", "04.03.2026", "31/02/2026", "2026-13-01", "1772611200", "1772611200000",
  1772611200, 1772611200000, -1, 0, "0", "", "  ", "n/a", null, undefined, true, {}, [], "2026-03-04T08:00:00.123Z",
];
const REFERENCES = [
  "today", "now", "today - 30d", "today + 1w", "now - 2h", "now - 15min", "today - 1mo", "today - 13mo", "today+1d",
  "TODAY - 3D", "2026-03-31", "31/01/2026", "2026-03-04T08:00:00Z", "today - x", "yesterday", "", "today - 0d",
];

test("copie client des critères de date : mêmes lectures que le serveur", () => {
  for (const format of serveur.DATE_FORMATS) {
    for (const v of VALEURS) {
      assert.deepEqual(client.lireDate(v, format), serveur.lireDate(v, format), `lireDate(${JSON.stringify(v)}, ${format})`);
    }
  }
});

test("copie client des critères de date : mêmes références et mêmes comparaisons que le serveur", () => {
  for (const format of serveur.DATE_FORMATS) {
    for (const expr of REFERENCES) {
      const ref = serveur.resoudreReference(expr, format, MAINTENANT);
      assert.deepEqual(client.resoudreReference(expr, format, MAINTENANT), ref, `resoudreReference(${expr}, ${format})`);
      if (!ref) continue;
      for (const v of VALEURS) {
        const donnee = serveur.lireDate(v, format);
        if (!donnee) continue;
        for (const op of serveur.DATE_OPERATORS) {
          assert.equal(client.comparerDates(op, donnee, ref), serveur.comparerDates(op, donnee, ref), `${op} ${JSON.stringify(v)} / ${expr} (${format})`);
        }
      }
    }
  }
});

test("des entrées couvrent bien chaque chemin (sinon le test ne compare que des null)", () => {
  assert.ok(VALEURS.filter((v) => serveur.lireDate(v, "auto")).length >= 8);
  assert.ok(REFERENCES.filter((r) => serveur.resoudreReference(r, "auto", MAINTENANT)).length >= 8);
});
