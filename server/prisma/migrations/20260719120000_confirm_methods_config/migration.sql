-- Configuration globale : méthodes HTTP demandant confirmation avant exécution.
ALTER TABLE "app_settings" ADD COLUMN "confirm_methods" TEXT NOT NULL DEFAULT '["POST","PUT","PATCH","DELETE"]';

-- `mutating` (booléen dérivé de la méthode) devient `requires_confirmation` (tri-état) :
-- NULL = suivre la config globale, 1/0 = surcharge explicite pour cette requête.
-- Reconstruction de table : SQLite ne sait pas passer une colonne NOT NULL en NULLABLE.
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

CREATE TABLE "new_api_requests" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "solution_id" TEXT NOT NULL,
    "folder_id" TEXT,
    "capability_id" TEXT,
    "nom" TEXT NOT NULL,
    "description" TEXT,
    "method" TEXT NOT NULL,
    "path_template" TEXT NOT NULL,
    "headers" TEXT NOT NULL,
    "query_params" TEXT NOT NULL,
    "body_type" TEXT NOT NULL DEFAULT 'none',
    "body_template" TEXT,
    "params" TEXT NOT NULL,
    "pagination" TEXT NOT NULL,
    "extraction" TEXT NOT NULL,
    "requires_confirmation" BOOLEAN,
    "expected_status" INTEGER,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "api_requests_solution_id_fkey" FOREIGN KEY ("solution_id") REFERENCES "solutions" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "api_requests_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "api_request_folders" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "api_requests_capability_id_fkey" FOREIGN KEY ("capability_id") REFERENCES "api_capabilities" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- Conservation du comportement à l'identique : une requête dont `mutating` correspondait déjà
-- au défaut dérivé de sa méthode passe à NULL (elle suivra la config globale, dont le défaut
-- reprend exactement POST/PUT/PATCH/DELETE). Seules les vraies surcharges restent explicites.
INSERT INTO "new_api_requests" ("id","solution_id","folder_id","capability_id","nom","description","method","path_template","headers","query_params","body_type","body_template","params","pagination","extraction","requires_confirmation","expected_status","created_at","updated_at")
SELECT "id","solution_id","folder_id","capability_id","nom","description","method","path_template","headers","query_params","body_type","body_template","params","pagination","extraction",
       CASE WHEN "mutating" = (CASE WHEN "method" IN ('POST','PUT','PATCH','DELETE') THEN 1 ELSE 0 END)
            THEN NULL ELSE "mutating" END,
       "expected_status","created_at","updated_at"
FROM "api_requests";

DROP TABLE "api_requests";
ALTER TABLE "new_api_requests" RENAME TO "api_requests";

CREATE INDEX "api_requests_solution_id_idx" ON "api_requests"("solution_id");
CREATE INDEX "api_requests_folder_id_idx" ON "api_requests"("folder_id");
CREATE INDEX "api_requests_capability_id_idx" ON "api_requests"("capability_id");
CREATE UNIQUE INDEX "api_requests_solution_id_nom_key" ON "api_requests"("solution_id", "nom");

PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
