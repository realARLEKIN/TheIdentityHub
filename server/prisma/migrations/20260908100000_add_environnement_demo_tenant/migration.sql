-- AlterTable
-- Ajout simple d'une colonne avec valeur par défaut : pas de reconstruction de table,
-- les environnements existants passent donc tous à "non démo", ce qui préserve
-- exactement l'URL qu'ils résolvaient jusqu'ici.
ALTER TABLE "environnements" ADD COLUMN "demo_tenant" BOOLEAN NOT NULL DEFAULT false;
