-- Flux CSV : chaîne d'appels du catalogue rejouée pour chaque ligne d'un fichier CSV.
-- Rattaché à la Solution, comme les requêtes et les séquences. `steps` est un document JSON
-- ordonné (convention SQLite du projet : pas de type Json natif).
CREATE TABLE "csv_flows" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "solution_id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "description" TEXT,
    "steps" TEXT NOT NULL,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "csv_flows_solution_id_fkey" FOREIGN KEY ("solution_id") REFERENCES "solutions" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "csv_flows_solution_id_idx" ON "csv_flows"("solution_id");

CREATE UNIQUE INDEX "csv_flows_solution_id_nom_key" ON "csv_flows"("solution_id", "nom");
