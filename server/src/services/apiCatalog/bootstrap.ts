import { seedDefaultCapabilities } from "./capabilities.seed";
import { migrateHealthChecksToProbes } from "./healthProbeMigration.service";

/**
 * Amorçage du catalogue d'appels API au démarrage : d'abord les capabilities par défaut
 * (uniquement si le référentiel est vide), PUIS la migration idempotente des health
 * checks historiques vers des requêtes `health.probe`.
 *
 * L'ordre importe : la migration s'appuie sur la capability `health.probe` si elle
 * existe. Si l'utilisateur l'a supprimée, la migration n'a rien à faire — c'est un
 * état légitime, pas une erreur.
 */
export async function bootstrapApiCatalog(): Promise<void> {
  await seedDefaultCapabilities();
  await migrateHealthChecksToProbes();
}

/**
 * Enveloppe non bloquante utilisée au démarrage de l'application : `createApp()` est
 * synchrone (l'hôte Electron l'appelle ainsi) et ni le référentiel ni la migration de
 * confort ne doivent empêcher l'app de se lancer.
 */
export function bootstrapApiCatalogSafe(): void {
  bootstrapApiCatalog().catch((err) => {
    console.error("Amorçage du catalogue d'appels API impossible :", err);
  });
}
