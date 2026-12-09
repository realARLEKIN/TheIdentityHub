import { test } from "node:test";
import assert from "node:assert/strict";
import { positionDeReprise } from "./useSlidingIndicator";

const position = { left: 10, top: 0, width: 80, height: 2 };

test("un changement d'onglet reprend la position de l'ancienne barre", () => {
  assert.deepEqual(positionDeReprise({ position, quitteeA: 1000 }, 1100), position);
});

test("un retour tardif dans la section, ou une barre encore montée, ne fait rien glisser", () => {
  assert.equal(positionDeReprise({ position, quitteeA: 1000 }, 5000), null);
  assert.equal(positionDeReprise({ position, quitteeA: -Infinity }, 1000), null);
  assert.equal(positionDeReprise(undefined, 1000), null);
});
