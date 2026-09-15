-- CreateTable
CREATE TABLE "zones" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "client_id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "couleur" TEXT NOT NULL DEFAULT '#64748b',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "zones_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "systemes" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "client_id" TEXT NOT NULL,
    "zone_id" TEXT,
    "nom" TEXT NOT NULL,
    "description" TEXT,
    "ip" TEXT,
    "domaine" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "systemes_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "systemes_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zones" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "connexions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "source_id" TEXT NOT NULL,
    "destination_id" TEXT NOT NULL,
    "protocole" TEXT NOT NULL,
    "port" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "connexions_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "systemes" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "connexions_destination_id_fkey" FOREIGN KEY ("destination_id") REFERENCES "systemes" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "zones_client_id_idx" ON "zones"("client_id");

-- CreateIndex
CREATE INDEX "systemes_client_id_idx" ON "systemes"("client_id");

-- CreateIndex
CREATE INDEX "systemes_zone_id_idx" ON "systemes"("zone_id");

-- CreateIndex
CREATE INDEX "connexions_source_id_idx" ON "connexions"("source_id");

-- CreateIndex
CREATE INDEX "connexions_destination_id_idx" ON "connexions"("destination_id");
