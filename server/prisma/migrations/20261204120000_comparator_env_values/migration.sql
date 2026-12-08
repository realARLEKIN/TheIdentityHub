ALTER TABLE "environnements" ADD COLUMN "comparator_values" TEXT NOT NULL DEFAULT '{}';
ALTER TABLE "comparator_types" ADD COLUMN "list_deltas" TEXT;
