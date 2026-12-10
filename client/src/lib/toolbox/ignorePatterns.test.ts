import { test } from "node:test";
import assert from "node:assert/strict";
import { compileIgnorePatterns, diffSideBySideIgnoring, ignoreInRows } from "./ignorePatterns";

const { regexes, invalid } = compileIgnorePatterns("https://[^/]+/\n\n(unclosed");

test("compile : lignes vides sautées, expressions invalides signalées", () => {
  assert.equal(regexes.length, 1);
  assert.deepEqual(invalid, ["(unclosed"]);
});

test("texte : l'hôte ignoré rend la ligne égale, le texte d'origine reste affiché", () => {
  const rows = diffSideBySideIgnoring("url=https://api.c.com/x\nname=a", "url=https://api.prod.c.com/x\nname=b", regexes);
  assert.equal(rows[0].type, "equal");
  assert.equal(rows[0].type === "equal" && rows[0].right.text, "url=https://api.prod.c.com/x");
  assert.equal(rows[1].type, "modified");
});

test("structuré : une valeur qui ne diffère que par la partie ignorée devient identique", () => {
  const rows = ignoreInRows(
    [
      { key: "a", label: "a", status: "different", left: { u: "https://api.c.com/v" }, right: { u: "https://api.prod.c.com/v" } },
      { key: "b", label: "b", status: "different", left: 1, right: 2 },
    ],
    regexes
  );
  assert.deepEqual(rows.map((r) => r.status), ["both", "different"]);
});
