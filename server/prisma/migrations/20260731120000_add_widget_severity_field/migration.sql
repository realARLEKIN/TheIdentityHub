-- Ajoute le champ de sévérité d'un widget : quelle correspondance (value_mappings) tinte
-- les lignes de la modale de détail (Supervision), de "good" (vert) à "critical" (rouge).
ALTER TABLE "dashboard_widgets" ADD COLUMN "severity_field" TEXT;
