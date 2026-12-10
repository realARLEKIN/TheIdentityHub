/**
 * Résolution des URL de tenant, côté écran uniquement.
 *
 * MIROIR de `server/src/services/template.ts` (`DEMO_SUFFIX`, `supportsDemoPlaceholder`,
 * `envUrlContext`) — toute modification de l'un doit être reportée dans l'autre. Le repo n'a
 * pas de paquet partagé client/serveur, et il a déjà accepté ce compromis un cran plus bas
 * (les types de `lib/types.ts` sont recopiés à la main depuis les schémas serveur).
 *
 * Ce que fait ce fichier ne sert QU'À AFFICHER un aperçu : l'URL réellement appelée est
 * toujours celle que le serveur résout au moment de l'exécution. Un écart entre les deux se
 * verrait donc comme un aperçu faux, jamais comme un appel parti au mauvais endroit.
 */

/** Suffixe substitué au marqueur {demo} pour un tenant de démonstration. */
export const DEMO_SUFFIX = "-demo";

/** Un format d'URL de Solution sait-il accueillir un tenant de démonstration ? */
export function supportsDemoPlaceholder(...formats: string[]): boolean {
  return formats.some((format) => format.includes("{demo}"));
}

/** Aperçu de l'URL d'API d'un environnement, marqueurs {tenant} et {demo} substitués. */
export function resolveEnvUrl(formatUrlApi: string, tenantName: string, demoTenant: boolean): string {
  return formatUrlApi
    .replace(/\{tenant\}/g, tenantName)
    .replace(/\{demo\}/g, demoTenant ? DEMO_SUFFIX : "");
}
