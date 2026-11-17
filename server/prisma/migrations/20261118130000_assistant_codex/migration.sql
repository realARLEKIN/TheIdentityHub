-- Assistant : fournisseur ChatGPT via le CLI Codex (connexion par compte ChatGPT, sans clé d'API).
ALTER TABLE "assistant_settings" ADD COLUMN "codex_modele" TEXT NOT NULL DEFAULT '';
ALTER TABLE "assistant_settings" ADD COLUMN "chemin_codex" TEXT NOT NULL DEFAULT '';
