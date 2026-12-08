-- Nombre de capabilities appelées EN PARALLÈLE lors d'une exécution de tableaux de bord
-- (supervision). 1 = comportement séquentiel d'origine ; 4 par défaut, un compromis entre
-- le temps de chargement et la charge imposée au tenant appelé.
ALTER TABLE "app_settings" ADD COLUMN "supervision_concurrency" INTEGER NOT NULL DEFAULT 4;
