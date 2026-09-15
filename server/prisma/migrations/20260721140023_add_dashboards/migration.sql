-- CreateTable
CREATE TABLE "dashboards" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "solution_id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "description" TEXT,
    "widgets" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "dashboards_solution_id_fkey" FOREIGN KEY ("solution_id") REFERENCES "solutions" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "dashboards_solution_id_idx" ON "dashboards"("solution_id");

-- CreateIndex
CREATE UNIQUE INDEX "dashboards_solution_id_nom_key" ON "dashboards"("solution_id", "nom");
