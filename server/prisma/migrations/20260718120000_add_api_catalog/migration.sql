-- Catalogue d'appels API ("mini Postman" intégré) :
-- capabilities (contrats de sortie), dossiers et requêtes rattachés à la Solution.
-- Aucun secret n'est stocké ici : les requêtes ne portent que des templates résolus
-- au runtime à partir des `inputs` et du contexte `env`.

-- CreateTable
CREATE TABLE "api_capabilities" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cle" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "kind" TEXT NOT NULL,
    "contract" TEXT NOT NULL,
    "builtin" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "api_request_folders" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "solution_id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "api_request_folders_solution_id_fkey" FOREIGN KEY ("solution_id") REFERENCES "solutions" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "api_requests" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "solution_id" TEXT NOT NULL,
    "folder_id" TEXT,
    "capability_id" TEXT,
    "nom" TEXT NOT NULL,
    "description" TEXT,
    "method" TEXT NOT NULL,
    "path_template" TEXT NOT NULL,
    "headers" TEXT NOT NULL,
    "query_params" TEXT NOT NULL,
    "body_type" TEXT NOT NULL DEFAULT 'none',
    "body_template" TEXT,
    "params" TEXT NOT NULL,
    "pagination" TEXT NOT NULL,
    "extraction" TEXT NOT NULL,
    "mutating" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "api_requests_solution_id_fkey" FOREIGN KEY ("solution_id") REFERENCES "solutions" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "api_requests_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "api_request_folders" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "api_requests_capability_id_fkey" FOREIGN KEY ("capability_id") REFERENCES "api_capabilities" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "api_capabilities_cle_key" ON "api_capabilities"("cle");

-- CreateIndex
CREATE INDEX "api_request_folders_solution_id_idx" ON "api_request_folders"("solution_id");

-- CreateIndex
CREATE UNIQUE INDEX "api_request_folders_solution_id_nom_key" ON "api_request_folders"("solution_id", "nom");

-- CreateIndex
CREATE INDEX "api_requests_solution_id_idx" ON "api_requests"("solution_id");

-- CreateIndex
CREATE INDEX "api_requests_folder_id_idx" ON "api_requests"("folder_id");

-- CreateIndex
CREATE INDEX "api_requests_capability_id_idx" ON "api_requests"("capability_id");

-- CreateIndex
CREATE UNIQUE INDEX "api_requests_solution_id_nom_key" ON "api_requests"("solution_id", "nom");
