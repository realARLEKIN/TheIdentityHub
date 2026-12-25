-- Spécification d'un client (une par client), liée à l'une de ses matrices de flux
CREATE TABLE "specifications" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "client_id" TEXT NOT NULL,
    "matrix_id" TEXT,
    "platform" TEXT NOT NULL DEFAULT 'isc',
    "language" TEXT NOT NULL DEFAULT 'en',
    "content" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "specifications_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "specifications_matrix_id_fkey" FOREIGN KEY ("matrix_id") REFERENCES "flow_matrices" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "specifications_client_id_key" ON "specifications"("client_id");
CREATE INDEX "specifications_matrix_id_idx" ON "specifications"("matrix_id");
