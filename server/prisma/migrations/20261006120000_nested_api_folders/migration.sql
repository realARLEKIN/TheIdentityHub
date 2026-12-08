-- Dossiers imbriqués dans le catalogue d'API : un dossier peut en contenir d'autres (une
-- collection Postman est un arbre). Le rattachement est facultatif — sans parent, un dossier
-- est à la racine du catalogue de sa Solution, ce que deviennent tous les dossiers existants.
--
-- `ON DELETE SET NULL` n'est qu'un filet : la route de suppression fait remonter le contenu
-- d'un niveau (dans le parent du dossier supprimé), dans une transaction.
ALTER TABLE "api_request_folders" ADD COLUMN "parent_id" TEXT REFERENCES "api_request_folders" ("id") ON DELETE SET NULL;

-- Le nom n'est plus unique par Solution mais par dossier parent : deux sous-dossiers `Users`
-- sous `v1` et `v2` sont légitimes.
DROP INDEX "api_request_folders_solution_id_nom_key";
CREATE UNIQUE INDEX "api_request_folders_solution_id_parent_id_nom_key" ON "api_request_folders"("solution_id", "parent_id", "nom");

-- Piège SQLite : dans un index unique, deux NULL sont DISTINCTS. L'index ci-dessus laisserait
-- donc passer deux dossiers RACINE de même nom ; cet index partiel les refuse.
CREATE UNIQUE INDEX "api_request_folders_racine_nom_key" ON "api_request_folders"("solution_id", "nom") WHERE "parent_id" IS NULL;

CREATE INDEX "api_request_folders_parent_id_idx" ON "api_request_folders"("parent_id");
