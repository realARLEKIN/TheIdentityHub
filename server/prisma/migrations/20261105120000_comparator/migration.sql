CREATE TABLE "comparator_types" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "solution_id" TEXT NOT NULL,
    "cle" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "list_capability" TEXT NOT NULL,
    "detail_capability" TEXT,
    "match_path" TEXT NOT NULL DEFAULT 'name',
    "id_path" TEXT NOT NULL DEFAULT 'id',
    "list_key" TEXT NOT NULL DEFAULT 'name',
    "ignore" TEXT NOT NULL DEFAULT '[]',
    "resolve" TEXT NOT NULL DEFAULT '[]',
    "secrets" TEXT NOT NULL DEFAULT '[]',
    "protected_paths" TEXT NOT NULL DEFAULT '[]',
    "update_capability" TEXT,
    "update_mode" TEXT NOT NULL DEFAULT 'jsonPatch',
    "writable_fields" TEXT,
    "create_capability" TEXT,
    "write_extras" TEXT NOT NULL DEFAULT '{}',
    "always_include" TEXT NOT NULL DEFAULT '[]',
    "write_status" TEXT NOT NULL DEFAULT 'unsupported',
    "write_enabled" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "comparator_types_solution_id_fkey" FOREIGN KEY ("solution_id") REFERENCES "solutions" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "comparator_snapshots" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "environnement_id" TEXT NOT NULL,
    "type_id" TEXT NOT NULL,
    "type_label" TEXT NOT NULL,
    "object_id" TEXT,
    "object_name" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "before" TEXT,
    "applied" TEXT NOT NULL,
    "undone_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "comparator_types_solution_id_idx" ON "comparator_types"("solution_id");

CREATE UNIQUE INDEX "comparator_types_solution_id_cle_key" ON "comparator_types"("solution_id", "cle");

CREATE INDEX "comparator_snapshots_environnement_id_idx" ON "comparator_snapshots"("environnement_id");
