-- Plafond configurable du nombre d'items récupérés (pagination d'une requête, lignes
-- itérées d'une séquence), en remplacement des constantes en dur PAGINATION_ITEM_CAP /
-- SEQUENCE_ITEM_CAP. 0 = pas de limite.
ALTER TABLE "app_settings" ADD COLUMN "max_iteration_items" INTEGER NOT NULL DEFAULT 0;
