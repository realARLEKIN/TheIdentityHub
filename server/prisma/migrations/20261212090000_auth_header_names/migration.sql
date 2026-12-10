-- Données seulement : la conversion est dans DATA_STEPS (src/lib/migrate.ts). Instruction sans effet.
UPDATE "auth_methods" SET "definition" = "definition" WHERE 0;
