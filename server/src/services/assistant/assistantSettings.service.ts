import { prisma } from "../../lib/prisma";

export const ASSISTANT_SETTINGS_ID = "default";

export type AssistantSettingsRow = Awaited<ReturnType<typeof lireReglagesAssistant>>;

let cache: { valeur: AssistantSettingsRow; lu: number } | null = null;
/** Le journal lit les réglages à CHAQUE écriture de l'API : un cache court évite une requête par appel. */
const DUREE_CACHE_MS = 5_000;

export async function lireReglagesAssistant() {
  return prisma.assistantSettings.upsert({
    where: { id: ASSISTANT_SETTINGS_ID },
    update: {},
    create: { id: ASSISTANT_SETTINGS_ID },
  });
}

export async function reglagesAssistant(): Promise<AssistantSettingsRow> {
  if (cache && Date.now() - cache.lu < DUREE_CACHE_MS) return cache.valeur;
  const valeur = await lireReglagesAssistant();
  cache = { valeur, lu: Date.now() };
  return valeur;
}

export function invaliderReglagesAssistant() {
  cache = null;
}
