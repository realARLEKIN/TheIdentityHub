-- Assistant : actions proposées (création / modification d'objets), appliquées sur clic.
-- Réglage d'activation, et état d'application des blocs d'actions de chaque message.

-- AlterTable
ALTER TABLE "assistant_settings" ADD COLUMN "actions_actives" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "assistant_messages" ADD COLUMN "actions_etat" TEXT;
