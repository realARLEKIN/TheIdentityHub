import { prisma } from "../../lib/prisma";
import {
  buildHealthProbeRequestData,
  extractHealthCheck,
  HEALTH_PROBE_REQUEST_NAME,
} from "./healthProbe.util";

/**
 * Migration du health check historique vers la capability `health.probe`.
 *
 * Décisions du Lot 5.4, appliquées SANS raccourci :
 * 1. Ne rien supprimer. Le champ `health_check` de `AuthMethod.definition` reste en place
 *    et reste lu en repli (cf. healthCheck.route.ts). C'est une dépréciation, pas une suppression.
 * 2. Migration idempotente au démarrage (l'app est portable, personne ne lance de script) :
 *    pour chaque `AuthMethod` portant un `health_check`, créer sur CHACUNE de ses Solutions
 *    une `ApiRequest` « Health probe » portant la capability `health.probe`. Ne rien créer si
 *    une requête `health.probe` (ou un même nom) existe déjà sur la Solution.
 * 3. L'ordre de résolution du health check (requête → health_check → unverified) est traité
 *    dans healthCheck.route.ts.
 * 4. Cas limites : AuthMethod sans Solution (rien à créer), plusieurs Solutions partageant
 *    l'AuthMethod (une requête par Solution), `health_check` malformé (ignoré + journalisé,
 *    ne fait jamais échouer le démarrage).
 */

const HEALTH_PROBE_CAPABILITY_KEY = "health.probe";

export { HEALTH_PROBE_REQUEST_NAME } from "./healthProbe.util";

/**
 * Migration idempotente. Ne lève jamais : toute erreur est journalisée et n'empêche pas
 * le démarrage (migration de confort). Retourne un petit résumé (utile aux logs/tests).
 */
export async function migrateHealthChecksToProbes(): Promise<{ created: number; skipped: number }> {
  const capability = await prisma.apiCapability.findUnique({ where: { key: HEALTH_PROBE_CAPABILITY_KEY } });
  if (!capability) {
    console.warn("[health.probe] Capability introuvable : migration du health check ignorée.");
    return { created: 0, skipped: 0 };
  }

  const authMethods = await prisma.authMethod.findMany({ include: { solutions: { select: { id: true } } } });

  let created = 0;
  let skipped = 0;

  for (const authMethod of authMethods) {
    const health = extractHealthCheck(authMethod.definition);
    if (!health) {
      // Pas de sonde configurée, ou définition malformée : rien à migrer pour cette méthode.
      continue;
    }
    // Cas limite : AuthMethod sans aucune Solution → rien à créer.
    for (const solution of authMethod.solutions) {
      try {
        // Idempotence : ne rien créer si une requête health.probe existe déjà sur la Solution,
        // ou si une requête porte déjà le nom réservé (contrainte d'unicité solutionId+nom).
        const existing = await prisma.apiRequest.findFirst({
          where: {
            solutionId: solution.id,
            OR: [{ capabilityId: capability.id }, { name: HEALTH_PROBE_REQUEST_NAME }],
          },
          select: { id: true },
        });
        if (existing) {
          skipped += 1;
          continue;
        }

        await prisma.apiRequest.create({
          data: {
            solutionId: solution.id,
            capabilityId: capability.id,
            ...buildHealthProbeRequestData(health),
          },
        });
        created += 1;
      } catch (err) {
        // Ne jamais faire échouer le démarrage sur une migration de confort.
        console.warn(
          `[health.probe] Migration ignorée pour la solution ${solution.id} :`,
          (err as Error).message
        );
        skipped += 1;
      }
    }
  }

  if (created > 0) {
    console.info(`[health.probe] Migration : ${created} requête(s) créée(s), ${skipped} ignorée(s).`);
  }
  return { created, skipped };
}
