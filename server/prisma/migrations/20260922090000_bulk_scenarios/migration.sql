-- Opérations en masse : le « flux CSV » devient un SCÉNARIO, et se détache de la Solution.
--
-- Un scénario peut désormais enchaîner des appels de PLUSIEURS solutions (lire une identité
-- ici, ouvrir un ticket là) : la solution n'est plus une propriété du scénario, mais de chacune
-- de ses étapes, qui la porte déjà par sa cible. Le rattachement unique devenait une contrainte
-- sans contrepartie.
--
-- Le nom devient unique GLOBALEMENT (il ne peut plus être qualifié par une solution) : la copie
-- numérote les homonymes éventuels plutôt que d'en perdre un.
CREATE TABLE "bulk_scenarios" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "nom" TEXT NOT NULL,
    "description" TEXT,
    "steps" TEXT NOT NULL,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

INSERT INTO "bulk_scenarios" ("id", "nom", "description", "steps", "ordre", "created_at", "updated_at")
SELECT
    "id",
    CASE WHEN "rang" = 1 THEN "nom" ELSE "nom" || ' (' || "rang" || ')' END,
    "description",
    "steps",
    "ordre",
    "created_at",
    "updated_at"
FROM (
    SELECT *, ROW_NUMBER() OVER (PARTITION BY "nom" ORDER BY "created_at") AS "rang"
    FROM "csv_flows"
);

DROP TABLE "csv_flows";

CREATE UNIQUE INDEX "bulk_scenarios_nom_key" ON "bulk_scenarios"("nom");

-- Le réglage suit le vocabulaire : ce ne sont plus « les lignes d'un flux CSV » mais les lignes
-- d'une opération en masse.
ALTER TABLE "app_settings" RENAME COLUMN "csv_flow_concurrency" TO "bulk_concurrency";
