-- CreateTable
CREATE TABLE "api_sequences" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "solution_id" TEXT NOT NULL,
    "capability_id" TEXT,
    "nom" TEXT NOT NULL,
    "description" TEXT,
    "steps" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "api_sequences_solution_id_fkey" FOREIGN KEY ("solution_id") REFERENCES "solutions" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "api_sequences_capability_id_fkey" FOREIGN KEY ("capability_id") REFERENCES "api_capabilities" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "api_sequences_solution_id_idx" ON "api_sequences"("solution_id");

-- CreateIndex
CREATE INDEX "api_sequences_capability_id_idx" ON "api_sequences"("capability_id");

-- CreateIndex
CREATE UNIQUE INDEX "api_sequences_solution_id_nom_key" ON "api_sequences"("solution_id", "nom");
