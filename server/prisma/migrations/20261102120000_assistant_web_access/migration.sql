-- Assistant : accès web en lecture (recherche, lecture de pages) pour vérifier la documentation
-- des éditeurs, limité par défaut à leurs domaines de documentation.

-- AlterTable
ALTER TABLE "assistant_settings" ADD COLUMN "acces_web" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "assistant_settings" ADD COLUMN "domaines_web" TEXT NOT NULL DEFAULT 'developer.sailpoint.com
documentation.sailpoint.com
docs.saviynt.com
learn.microsoft.com';
