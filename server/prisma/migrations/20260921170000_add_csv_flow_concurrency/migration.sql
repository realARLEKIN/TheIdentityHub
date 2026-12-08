-- Nombre de LIGNES d'un fichier CSV traitées en parallèle par un flux. 1 = une ligne après
-- l'autre. 4 par défaut : compromis entre durée du lot et charge imposée au tenant appelé.
ALTER TABLE "app_settings" ADD COLUMN "csv_flow_concurrency" INTEGER NOT NULL DEFAULT 4;
