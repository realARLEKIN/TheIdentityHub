-- Assistant (chatbot) : réglages, conversations, base de connaissances du configurateur et
-- journal des activités de configuration (route + nom d'objet, jamais de corps de requête).

-- CreateTable
CREATE TABLE "assistant_settings" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "modele" TEXT NOT NULL DEFAULT '',
    "chemin_cli" TEXT NOT NULL DEFAULT '',
    "inclure_configuration" BOOLEAN NOT NULL DEFAULT true,
    "journal_actif" BOOLEAN NOT NULL DEFAULT true,
    "consignes" TEXT NOT NULL DEFAULT '',
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "assistant_conversations" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "titre" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "assistant_messages" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "conversation_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "contenu" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "assistant_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "assistant_conversations" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "assistant_knowledge" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "titre" TEXT NOT NULL,
    "contenu" TEXT NOT NULL,
    "tags" TEXT NOT NULL DEFAULT '[]',
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "activity_logs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "methode" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "libelle" TEXT,
    "statut" INTEGER NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "assistant_messages_conversation_id_idx" ON "assistant_messages"("conversation_id");

-- CreateIndex
CREATE INDEX "activity_logs_created_at_idx" ON "activity_logs"("created_at");

