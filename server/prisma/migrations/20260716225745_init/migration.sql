-- CreateTable
CREATE TABLE "clients" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "nom" TEXT NOT NULL,
    "logo" TEXT,
    "description" TEXT,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "solutions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "nom" TEXT NOT NULL,
    "logo" TEXT,
    "format_url_tenant" TEXT NOT NULL,
    "format_url_api" TEXT NOT NULL,
    "auth_definition" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "environnements" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "client_id" TEXT NOT NULL,
    "solution_id" TEXT NOT NULL,
    "classification" TEXT NOT NULL,
    "nom_tenant" TEXT NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "environnements_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "environnements_solution_id_fkey" FOREIGN KEY ("solution_id") REFERENCES "solutions" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "credentials" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "environnement_id" TEXT NOT NULL,
    "valeurs" TEXT NOT NULL,
    "date_maj" DATETIME NOT NULL,
    CONSTRAINT "credentials_environnement_id_fkey" FOREIGN KEY ("environnement_id") REFERENCES "environnements" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "environnements_client_id_idx" ON "environnements"("client_id");

-- CreateIndex
CREATE INDEX "environnements_solution_id_idx" ON "environnements"("solution_id");

-- CreateIndex
CREATE UNIQUE INDEX "credentials_environnement_id_key" ON "credentials"("environnement_id");
