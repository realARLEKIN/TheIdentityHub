import { authDefinitionSchema } from "../schemas/authDefinition.schema";
import { envUrlContext, resolveTemplate } from "./template";
import { runHealthCheck, type HealthResult, type ProbeDescriptor } from "./healthCheck.service";
import { msg } from "../lib/i18nMessage";
import { resolveCapability } from "./apiCatalog/capabilityResolver.service";
import { resolveRequiresConfirmation } from "./apiCatalog/validation";
import { getConfirmMethods } from "./appSettings.service";
import { env } from "../config/env";

/**
 * Orchestration d'une vérification de santé : de la Solution + des credentials jusqu'au
 * résultat, en passant par la résolution de l'URL et le choix de la sonde.
 *
 * Extrait de `healthCheck.route.ts` pour être appelé par DEUX chemins :
 *  - la vérification d'un environnement enregistré (credentials déchiffrés de la base) ;
 *  - le test « Créer et tester » du formulaire, AVANT toute création (credentials saisis,
 *    jamais écrits — un échec ne laisse donc rien derrière lui).
 *
 * Les deux doivent tester exactement la même chose, sans quoi un environnement validé à la
 * création pourrait échouer à la première vérification (ou l'inverse), ce qui ruinerait la
 * confiance dans les deux écrans à la fois.
 */

export type CheckTarget = {
  solution: { id: string; formatUrlApi: string; authMethod: { definition: string } };
  nomTenant: string;
  demoTenant: boolean;
  credentials: Record<string, string>;
  /**
   * Clé du cache de jetons. Pour un environnement enregistré c'est son identifiant ; pour un
   * test avant création, une clé éphémère — sans quoi le jeton obtenu serait rangé sous un
   * identifiant qui n'existe pas encore, ou pire, sous celui d'un autre environnement.
   */
  tokenCacheKey: string;
};

function erreurConfig(messageKey: string): HealthResult {
  const message = msg(messageKey);
  return { status: "error", durationMs: 0, message, steps: [{ label: message, ok: false }] };
}

export async function runCheckForTarget(target: CheckTarget): Promise<HealthResult> {
  let authDefinition;
  try {
    authDefinition = authDefinitionSchema.parse(JSON.parse(target.solution.authMethod.definition));
  } catch {
    return erreurConfig("healthCheck.configError.invalidAuthDefinition");
  }

  const resolvedApiUrl = resolveTemplate(target.solution.formatUrlApi, envUrlContext(target));

  // Ordre de résolution (Lot 5.4) : requête `health.probe` de la Solution en priorité ;
  // à défaut, `authDefinition.health_check`.
  const probeRequest = await resolveCapability(target.solution.id, "health.probe");

  // Le réglage de confirmation s'applique aussi à la sonde : une vérification est déclenchée
  // en masse et à répétition, elle ne doit jamais exécuter en arrière-plan une requête que
  // l'utilisateur a demandé de confirmer.
  if (
    probeRequest &&
    resolveRequiresConfirmation(probeRequest.method, probeRequest.requiresConfirmation, await getConfirmMethods())
  ) {
    return erreurConfig("healthCheck.configError.probeNeedsConfirmation");
  }

  const probeOverride: ProbeDescriptor | undefined = probeRequest
    ? {
        path: probeRequest.pathTemplate,
        method: probeRequest.method,
        // Reporté depuis la requête : sans lui, une sonde migrée depuis un `health_check`
        // portant un `expected_status` accepterait n'importe quel 2xx (régression).
        expected_status: probeRequest.expectedStatus ?? undefined,
      }
    : undefined;

  return runHealthCheck({
    authDefinition,
    credentials: target.credentials,
    resolvedApiUrl,
    environnementId: target.tokenCacheKey,
    timeoutMs: env.PROXY_TIMEOUT_MS,
    probeOverride,
  });
}
