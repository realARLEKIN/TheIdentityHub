-- Assistant : fournisseur OpenAI (issue #1).
ALTER TABLE "assistant_settings" ADD COLUMN "fournisseur" TEXT NOT NULL DEFAULT 'claude';
ALTER TABLE "assistant_settings" ADD COLUMN "openai_modele" TEXT NOT NULL DEFAULT '';
ALTER TABLE "assistant_settings" ADD COLUMN "openai_url" TEXT NOT NULL DEFAULT '';
ALTER TABLE "assistant_settings" ADD COLUMN "openai_api" TEXT NOT NULL DEFAULT 'responses';
ALTER TABLE "assistant_settings" ADD COLUMN "openai_cle" TEXT;
