import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCsv } from "./csv";

test("rows longer than the header keep only text cells", () => {
  const { columns, rows, delimiter } = parseCsv("id;name\nabc;Source A;\ndef;Source B;extra\n", true);
  assert.equal(delimiter, ";");
  assert.deepEqual(columns, ["id", "name"]);
  assert.deepEqual(rows, [
    { id: "abc", name: "Source A" },
    { id: "def", name: "Source B" },
  ]);
  for (const row of rows) for (const v of Object.values(row)) assert.equal(typeof v, "string");
});
