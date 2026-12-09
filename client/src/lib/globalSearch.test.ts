import { test } from "node:test";
import assert from "node:assert/strict";
import { ajouterRecent, filtrerRecherche, type Searchable } from "./globalSearch";

const e = (group: Searchable["group"], title: string, subtitle?: string): Searchable => ({ group, key: `${group}:${title}`, title, subtitle });

test("groups results in a fixed order and ranks prefix matches first", () => {
  const out = filtrerRecherche(
    [e("environnement", "SailPoint ISC · PROD", "globex"), e("client", "Big Globex"), e("client", "Globex")],
    "glob"
  );
  assert.deepEqual(
    out.map((g) => [g.group, g.items.map((i) => i.title)]),
    [
      ["client", ["Globex", "Big Globex"]],
      ["environnement", ["SailPoint ISC · PROD"]],
    ]
  );
});

test("caps each group and returns nothing for an empty query", () => {
  const many = Array.from({ length: 9 }, (_, i) => e("apiRequest", `List ${i}`));
  assert.equal(filtrerRecherche(many, "list", 3)[0].items.length, 3);
  assert.deepEqual(filtrerRecherche(many, "  "), []);
});

test("recent keys move to the front without duplicates", () => {
  assert.deepEqual(ajouterRecent(["a", "b", "c"], "b", 3), ["b", "a", "c"]);
  assert.deepEqual(ajouterRecent(["a", "b", "c"], "d", 3), ["d", "a", "b"]);
});
