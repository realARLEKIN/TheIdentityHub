ALTER TABLE "app_settings" ADD COLUMN "pack_registry_url" TEXT;

CREATE TABLE "installed_packs" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "installed_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
