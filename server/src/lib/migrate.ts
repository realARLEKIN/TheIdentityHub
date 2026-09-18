import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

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
  const withoutBlockComments = sql.replace(/\/\*[\s\S]*?\*\//g, "");
  const withoutLineComments = withoutBlockComments
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n");

  return withoutLineComments
    .split(";")
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

/**
 * URL de base forcée à UNE connexion.
 *
 * Prisma tient un pool de plusieurs connexions SQLite, et chaque `$executeRawUnsafe` peut
 * partir sur une connexion différente. Or une reconstruction de table (convention Prisma sous
 * SQLite) enchaîne `PRAGMA foreign_keys=OFF` → `CREATE new_x` → `DROP x` → `RENAME new_x`, et :
 *  - `PRAGMA foreign_keys` ne vaut que pour la connexion qui l'exécute : sur une autre, le
 *    `DROP` s'exécute clés étrangères ACTIVES (refus, ou suppression implicite des lignes liées
 *    sur une base déjà peuplée) ;
 *  - une connexion dont le schéma en cache est antérieur au `DROP` refuse le `RENAME`
 *    (« there is already another table or index with this name ») — échec constaté en CI
 *    Linux sur une base neuve, jamais reproduit sous Windows : il dépend de l'ordonnancement.
 * Une connexion unique rend l'enchaînement déterministe.
 */
function urlConnexionUnique(url: string): string {
  if (/[?&]connection_limit=/.test(url)) return url.replace(/connection_limit=\d+/, "connection_limit=1");
  return `${url}${url.includes("?") ? "&" : "?"}connection_limit=1`;
}

async function ensureMigrationsTable(prisma: PrismaClient): Promise<void> {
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

async function listAppliedMigrations(prisma: PrismaClient): Promise<Set<string>> {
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

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL non défini : impossible d'appliquer les migrations");

  // Client dédié, à connexion unique (cf. urlConnexionUnique), fermé à la fin : l'application
  // garde ensuite son propre client et son pool habituel.
  const prisma = new PrismaClient({ datasources: { db: { url: urlConnexionUnique(url) } } });
  try {
    return await appliquerMigrations(prisma, migrationsDir);
  } finally {
    await prisma.$disconnect();
  }
}

async function appliquerMigrations(prisma: PrismaClient, migrationsDir: string): Promise<string[]> {
  await ensureMigrationsTable(prisma);
  const applied = await listAppliedMigrations(prisma);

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
