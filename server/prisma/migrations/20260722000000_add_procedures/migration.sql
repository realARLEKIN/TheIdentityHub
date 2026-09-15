-- CreateTable
CREATE TABLE "procedures" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "solution_id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "contenu" TEXT NOT NULL,
    "tags" TEXT NOT NULL DEFAULT '[]',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "procedures_solution_id_fkey" FOREIGN KEY ("solution_id") REFERENCES "solutions" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "procedures_solution_id_idx" ON "procedures"("solution_id");

-- CreateIndex
CREATE UNIQUE INDEX "procedures_solution_id_nom_key" ON "procedures"("solution_id", "nom");
