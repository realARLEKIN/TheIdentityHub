import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "./prisma";

/**
 * Applique les migrations Prisma sans dépendre du CLI `prisma`.
 *
 * Le CLI pèse ~40 Mo et doit lancer un binaire "schema engine" séparé : impossible
 * à embarquer proprement dans l'exécutable portable. Comme nos migrations SQLite sont
 * du DDL pur généré par Prisma, on rejoue les fichiers SQL nous-mêmes.
 *
 * La table `_prisma_migrations` est renseignée au format exact de Prisma (même
 * checksum sha256 du fichier) : le CLI reste utilisable en développement sur une base
 * créée ici, et inversement.
 */

function resolveMigrationsDir(): string {
  // dist/lib/migrate.js -> ../../prisma/migrations
  return process.env.MIGRATIONS_DIR ?? path.join(__dirname, "../../prisma/migrations");
}

/**
 * Découpe un fichier de migration en instructions individuelles.
 * SQLite (via Prisma) n'exécute qu'une instruction par appel.
 * Nos migrations ne contiennent que du DDL : aucun littéral chaîne ne peut contenir
 * de `;` ou de `--`, ce découpage est donc sûr ici.
 */
function splitSqlStatements(sql: string): string[] {
  /*
   * Fins de ligne ramenées à `\n` AVANT tout le reste.
   *
   * Sous Windows, git extrait les fichiers en CRLF (`core.autocrlf`). Découpé sur `\n`, chaque
   * ligne gardait alors son `\r` final, que `/--.*$/` ne sait pas franchir (`.` ne consomme pas
   * `\r`, et `$` sans drapeau `m` n'est que la fin de chaîne) : les commentaires n'étaient PAS
   * retirés. Un `;` dans un commentaire découpait ensuite une instruction en deux — fragment de
   * commentaire seul (SQLITE_MISUSE, « not an error »), puis texte libre (erreur de syntaxe).
   *
   * Constaté le 2026-10-07 : une migration écrite sous Linux (en LF) passait ses tests, puis
   * bloquait au premier lancement de l'exe construit sous Windows, sur TOUTE base existante.
   * Le contenu des migrations embarquées dépend des fins de ligne de l'arbre de travail du
   * poste qui construit ; le découpage, lui, ne doit pas en dépendre.
   */
  const normalized = sql.replace(/\r\n?/g, "\n");
  const withoutBlockComments = normalized.replace(/\/\*[\s\S]*?\*\//g, "");
  const withoutLineComments = withoutBlockComments
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n");

  return withoutLineComments
    .split(";")
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

async function ensureMigrationsTable(): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
      "id"                    TEXT PRIMARY KEY NOT NULL,
      "checksum"              TEXT NOT NULL,
      "finished_at"           DATETIME,
      "migration_name"        TEXT NOT NULL,
      "logs"                  TEXT,
      "rolled_back_at"        DATETIME,
      "started_at"            DATETIME NOT NULL DEFAULT current_timestamp,
      "applied_steps_count"   INTEGER UNSIGNED NOT NULL DEFAULT 0
    )
  `);
}

async function listAppliedMigrations(): Promise<Set<string>> {
  const rows = await prisma.$queryRawUnsafe<{ migration_name: string }[]>(
    `SELECT "migration_name" FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL`
  );
  return new Set(rows.map((row) => row.migration_name));
}

export async function runMigrations(): Promise<string[]> {
  const migrationsDir = resolveMigrationsDir();

  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Dossier de migrations introuvable : ${migrationsDir}`);
  }

  await ensureMigrationsTable();
  const applied = await listAppliedMigrations();

  // Les noms de migration Prisma sont préfixés d'un timestamp : l'ordre alphabétique
  // est l'ordre chronologique.
  const migrationNames = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => fs.existsSync(path.join(migrationsDir, name, "migration.sql")))
    .sort();

  const freshlyApplied: string[] = [];

  for (const name of migrationNames) {
    if (applied.has(name)) continue;

    const sqlPath = path.join(migrationsDir, name, "migration.sql");
    const sqlBuffer = fs.readFileSync(sqlPath);
    const checksum = crypto.createHash("sha256").update(sqlBuffer).digest("hex");
    const statements = splitSqlStatements(sqlBuffer.toString("utf8"));

    // Hors transaction : certaines migrations Prisma/SQLite pilotent `PRAGMA foreign_keys`,
    // qui est ignoré à l'intérieur d'une transaction.
    for (const statement of statements) {
      await prisma.$executeRawUnsafe(statement);
    }

    await prisma.$executeRawUnsafe(
      `INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "started_at", "applied_steps_count")
       VALUES (?, ?, current_timestamp, ?, current_timestamp, ?)`,
      crypto.randomUUID(),
      checksum,
      name,
      statements.length
    );

    freshlyApplied.push(name);
  }

  return freshlyApplied;
}
