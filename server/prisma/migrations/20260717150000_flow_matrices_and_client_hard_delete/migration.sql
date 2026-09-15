-- Migration écrite à la main (backfill de données impossible à générer par `prisma migrate dev`) :
-- 1. Nouvelle entité FlowMatrix : un Client peut avoir plusieurs matrices de flux, une par classification.
-- 2. Les Zones/Systèmes existants sont rattachés à une matrice "production" créée pour chaque client concerné.
-- 3. Suppression de la colonne clients.actif (le cycle de vie passe à la suppression réelle).

-- CreateTable
CREATE TABLE "flow_matrices" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "client_id" TEXT NOT NULL,
    "classification" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "flow_matrices_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Backfill : une matrice "production" par client possédant déjà des zones ou systèmes
INSERT INTO "flow_matrices" ("id", "client_id", "classification", "created_at", "updated_at")
SELECT lower(hex(randomblob(16))), "client_id", 'production', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (SELECT "client_id" FROM "zones" UNION SELECT "client_id" FROM "systemes");

-- CreateIndex
CREATE UNIQUE INDEX "flow_matrices_client_id_classification_key" ON "flow_matrices"("client_id", "classification");

-- CreateIndex
CREATE INDEX "flow_matrices_client_id_idx" ON "flow_matrices"("client_id");

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

CREATE TABLE "new_zones" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "matrix_id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "couleur" TEXT NOT NULL DEFAULT '#64748b',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "zones_matrix_id_fkey" FOREIGN KEY ("matrix_id") REFERENCES "flow_matrices" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_zones" ("id", "matrix_id", "nom", "couleur", "created_at", "updated_at")
SELECT z."id", fm."id", z."nom", z."couleur", z."created_at", z."updated_at"
FROM "zones" z JOIN "flow_matrices" fm ON fm."client_id" = z."client_id";
DROP TABLE "zones";
ALTER TABLE "new_zones" RENAME TO "zones";
CREATE INDEX "zones_matrix_id_idx" ON "zones"("matrix_id");

CREATE TABLE "new_systemes" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "matrix_id" TEXT NOT NULL,
    "zone_id" TEXT,
    "nom" TEXT NOT NULL,
    "description" TEXT,
    "ip" TEXT,
    "domaine" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "systemes_matrix_id_fkey" FOREIGN KEY ("matrix_id") REFERENCES "flow_matrices" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "systemes_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zones" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_systemes" ("id", "matrix_id", "zone_id", "nom", "description", "ip", "domaine", "created_at", "updated_at")
SELECT s."id", fm."id", s."zone_id", s."nom", s."description", s."ip", s."domaine", s."created_at", s."updated_at"
FROM "systemes" s JOIN "flow_matrices" fm ON fm."client_id" = s."client_id";
DROP TABLE "systemes";
ALTER TABLE "new_systemes" RENAME TO "systemes";
CREATE INDEX "systemes_matrix_id_idx" ON "systemes"("matrix_id");
CREATE INDEX "systemes_zone_id_idx" ON "systemes"("zone_id");

CREATE TABLE "new_clients" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "nom" TEXT NOT NULL,
    "logo" TEXT,
    "description" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);
INSERT INTO "new_clients" ("id", "nom", "logo", "description", "created_at", "updated_at")
SELECT "id", "nom", "logo", "description", "created_at", "updated_at" FROM "clients";
DROP TABLE "clients";
ALTER TABLE "new_clients" RENAME TO "clients";

PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
