/*
  Warnings:

  - You are about to drop the column `auth_definition` on the `solutions` table. All the data in the column will be lost.
  - Added the required column `auth_method_id` to the `solutions` table without a default value. This is not possible if the table is not empty.

*/
-- CreateTable
CREATE TABLE "auth_methods" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "nom" TEXT NOT NULL,
    "definition" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "app_settings" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
    "primary_color" TEXT NOT NULL DEFAULT '#2563eb',
    "logo" TEXT,
    "updated_at" DATETIME NOT NULL
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_solutions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "nom" TEXT NOT NULL,
    "logo" TEXT,
    "format_url_tenant" TEXT NOT NULL,
    "format_url_api" TEXT NOT NULL,
    "auth_method_id" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "solutions_auth_method_id_fkey" FOREIGN KEY ("auth_method_id") REFERENCES "auth_methods" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_solutions" ("created_at", "format_url_api", "format_url_tenant", "id", "logo", "nom", "updated_at") SELECT "created_at", "format_url_api", "format_url_tenant", "id", "logo", "nom", "updated_at" FROM "solutions";
DROP TABLE "solutions";
ALTER TABLE "new_solutions" RENAME TO "solutions";
CREATE INDEX "solutions_auth_method_id_idx" ON "solutions"("auth_method_id");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
