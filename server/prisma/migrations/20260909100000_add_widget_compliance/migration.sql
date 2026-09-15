-- AlterTable
-- Colonne nullable : NULL = widget sans niveau de conformité, exactement le comportement
-- actuel. Les widgets déjà enregistrés restent donc inchangés.
ALTER TABLE "dashboard_widgets" ADD COLUMN "compliance" TEXT;
