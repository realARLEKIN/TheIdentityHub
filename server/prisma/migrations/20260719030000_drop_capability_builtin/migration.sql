-- Retrait de la notion de capability « système » : toutes les capabilities sont désormais
-- éditables et supprimables par l'utilisateur, qui choisit lui-même ce qu'il conserve.
-- Reconstruction de table (convention SQLite du projet) plutôt que DROP COLUMN, pour rester
-- compatible quelle que soit la version de SQLite embarquée.
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

CREATE TABLE "new_api_capabilities" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cle" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "kind" TEXT NOT NULL,
    "contract" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);
INSERT INTO "new_api_capabilities" ("id", "cle", "label", "description", "kind", "contract", "created_at", "updated_at")
SELECT "id", "cle", "label", "description", "kind", "contract", "created_at", "updated_at" FROM "api_capabilities";
DROP TABLE "api_capabilities";
ALTER TABLE "new_api_capabilities" RENAME TO "api_capabilities";
CREATE UNIQUE INDEX "api_capabilities_cle_key" ON "api_capabilities"("cle");

PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
