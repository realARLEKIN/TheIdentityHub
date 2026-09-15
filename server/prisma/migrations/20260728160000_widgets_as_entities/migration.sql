-- Les widgets deviennent des objets de catalogue réutilisables (comme les requêtes).
-- Cette migration : (1) crée la table, (2) éclate les widgets embarqués de chaque dashboard
-- en lignes, (3) remplace la colonne `widgets` du dashboard par `widget_ids` (références
-- ordonnées), en préservant les tableaux de bord existants.

-- CreateTable
CREATE TABLE "dashboard_widgets" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "solution_id" TEXT NOT NULL,
    "titre" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "capability_key" TEXT NOT NULL,
    "aggregation" TEXT NOT NULL,
    "filter" TEXT,
    "value_mappings" TEXT NOT NULL,
    "layout" TEXT NOT NULL,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "dashboard_widgets_solution_id_fkey" FOREIGN KEY ("solution_id") REFERENCES "solutions" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "dashboard_widgets_solution_id_idx" ON "dashboard_widgets"("solution_id");

-- Data migration : chaque widget embarqué d'un dashboard devient une ligne. `json_extract`
-- rend les sous-objets (aggregation, valueMappings, layout, filter) sous forme de texte JSON,
-- directement stockable. `w.key` = index dans le tableau => rang.
INSERT INTO "dashboard_widgets" ("id", "solution_id", "titre", "type", "capability_key", "aggregation", "filter", "value_mappings", "layout", "ordre", "created_at", "updated_at")
SELECT
    json_extract(w.value, '$.id'),
    d."solution_id",
    COALESCE(json_extract(w.value, '$.titre'), 'Widget'),
    COALESCE(json_extract(w.value, '$.type'), 'stat'),
    COALESCE(json_extract(w.value, '$.capabilityKey'), ''),
    COALESCE(json_extract(w.value, '$.aggregation'), '{"mode":"count"}'),
    json_extract(w.value, '$.filter'),
    COALESCE(json_extract(w.value, '$.valueMappings'), '[]'),
    COALESCE(json_extract(w.value, '$.layout'), '{"w":1}'),
    w.key,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "dashboards" d, json_each(d."widgets") w
WHERE json_extract(w.value, '$.id') IS NOT NULL;

-- Nouvelle colonne de références ordonnées.
ALTER TABLE "dashboards" ADD COLUMN "widget_ids" TEXT NOT NULL DEFAULT '[]';

-- Peuple les références depuis les widgets embarqués (ordre du tableau préservé).
UPDATE "dashboards" SET "widget_ids" = COALESCE(
    (SELECT json_group_array(json_extract(w.value, '$.id')) FROM json_each("dashboards"."widgets") w WHERE json_extract(w.value, '$.id') IS NOT NULL),
    '[]'
);

-- L'ancienne colonne embarquée n'a plus lieu d'être.
ALTER TABLE "dashboards" DROP COLUMN "widgets";
