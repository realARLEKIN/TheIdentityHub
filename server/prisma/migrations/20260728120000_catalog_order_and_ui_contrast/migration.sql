-- Classement manuel (glisser-déposer) des requêtes et séquences du catalogue.
-- Défaut 0 : à égalité, l'ordre historique par `nom` est préservé pour les objets existants.
ALTER TABLE "api_requests" ADD COLUMN "ordre" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "api_sequences" ADD COLUMN "ordre" INTEGER NOT NULL DEFAULT 0;

-- Niveau de contraste de l'interface, piloté depuis le Branding. "soft" par défaut.
ALTER TABLE "app_settings" ADD COLUMN "ui_contrast" TEXT NOT NULL DEFAULT 'soft';
