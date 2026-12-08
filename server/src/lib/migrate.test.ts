import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { splitSqlStatements } from "./migrate";

const sql = [
  "-- Commentaire avec ; point-virgule",
  'CREATE TABLE "A" ("id" TEXT NOT NULL); -- fin ; de ligne',
  "/* bloc ;",
  "   sur deux lignes ; */",
  'CREATE INDEX "A_id" ON "A"("id");',
  "",
].join("\n");

const expected = ['CREATE TABLE "A" ("id" TEXT NOT NULL)', 'CREATE INDEX "A_id" ON "A"("id")'];

test("commentaires retirés : un ; dans un commentaire ne coupe pas d'instruction", () => {
  assert.deepEqual(splitSqlStatements(sql), expected);
});

test("fins de ligne Windows (CRLF, constaté le 2026-10-07) : même découpage", () => {
  assert.deepEqual(splitSqlStatements(sql.replace(/\n/g, "\r\n")), expected);
});

test("chaque migration livrée se découpe à l'identique en LF et en CRLF, sans fragment vide", () => {
  const dir = path.join(__dirname, "../../prisma/migrations");
  const names = fs.readdirSync(dir).filter((n) => fs.existsSync(path.join(dir, n, "migration.sql")));
  assert.ok(names.length > 0);
  for (const name of names) {
    const lf = fs.readFileSync(path.join(dir, name, "migration.sql"), "utf8").replace(/\r\n?/g, "\n");
    const statements = splitSqlStatements(lf);
    assert.ok(statements.length > 0, name);
    assert.deepEqual(splitSqlStatements(lf.replace(/\n/g, "\r\n")), statements, name);
    for (const s of statements) assert.doesNotMatch(s, /^(--|\/\*)/, `${name} : ${s.slice(0, 40)}`);
  }
});
