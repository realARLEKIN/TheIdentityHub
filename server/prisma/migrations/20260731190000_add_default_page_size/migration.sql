-- Nombre de lignes par page par défaut pour les tableaux paginés de la plateforme (modale
-- de détail d'un widget, etc.), réglable depuis les paramètres d'Exécution. 50 par défaut.
ALTER TABLE "app_settings" ADD COLUMN "default_page_size" INTEGER NOT NULL DEFAULT 50;
