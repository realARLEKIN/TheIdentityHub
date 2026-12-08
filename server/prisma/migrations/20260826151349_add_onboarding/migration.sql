-- CreateTable
CREATE TABLE "onboarding_config" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
    "document" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "onboarding_fiches" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "client_id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "answers" TEXT NOT NULL DEFAULT '{}',
    "notes" TEXT NOT NULL DEFAULT '{}',
    "resolved_mode" TEXT,
    "triggered_rules" TEXT NOT NULL DEFAULT '[]',
    "config_version" INTEGER NOT NULL DEFAULT 0,
    "statut" TEXT NOT NULL DEFAULT 'draft',
    "redacteur" TEXT,
    "version_label" TEXT,
    "validated_at" DATETIME,
    "signataire" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "onboarding_fiches_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "onboarding_fiches_client_id_idx" ON "onboarding_fiches"("client_id");

-- CreateIndex
CREATE UNIQUE INDEX "onboarding_fiches_client_id_nom_key" ON "onboarding_fiches"("client_id", "nom");
