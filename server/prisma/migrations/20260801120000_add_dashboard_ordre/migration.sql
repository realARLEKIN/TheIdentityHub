-- Rang d'affichage des dashboards (glisser-déposer), pilote aussi l'ordre de rendu en
-- Supervision — jusqu'ici triés uniquement par nom.
ALTER TABLE "dashboards" ADD COLUMN "ordre" INTEGER NOT NULL DEFAULT 0;
