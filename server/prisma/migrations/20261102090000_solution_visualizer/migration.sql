-- Visualiseur rattaché à une Solution (ex. "isc-identity"). Null = aucun.

-- AlterTable
ALTER TABLE "solutions" ADD COLUMN "visualizer" TEXT;

-- Les Solutions qui portent déjà les appels du visualiseur SailPoint ISC (starter pack installé)
-- lui sont rattachées d'office : rien à refaire pour qui l'utilisait déjà.
UPDATE "solutions" SET "visualizer" = 'isc-identity' WHERE "id" IN (SELECT r."solution_id" FROM "api_requests" r JOIN "api_capabilities" c ON c."id" = r."capability_id" WHERE c."cle" = 'isc.sources.list');
