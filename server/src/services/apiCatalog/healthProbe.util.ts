import { authDefinitionSchema } from "../../schemas/authDefinition.schema";

/**
 * Helpers PURS de la migration health check → capability `health.probe`.
 *
 * Isolés de `healthProbeMigration.service.ts` (qui dépend de Prisma) afin de rester
 * testables en Node pur, sans base de données ni moteur Prisma.
 */

export const HEALTH_PROBE_REQUEST_NAME = "Health probe";

export type HealthCheckConfig = {
  path: string;
  method: "GET" | "HEAD" | "POST";
  expected_status?: number;
};

/**
 * Construit, à partir d'un `health_check`, les champs d'une `ApiRequest` `health.probe`
 * (hors `solutionId`/`capabilityId`, renseignés à la création). Fonction PURE.
 *
 * Note : le contrat `health.probe` = `{ ok: boolean }` traduit la réussite de l'appel HTTP,
 * pas un champ du corps de réponse. Le health check reste résolu par sa logique dédiée
 * (statut HTTP + `expected_status`), pas par l'extraction du corps ; le mapping `{ ok: "." }`
 * ne sert qu'à satisfaire la couverture de contrat si la requête est éditée ensuite dans l'UI.
 * `expected_status` est repris tel quel sur `ApiRequest.expectedStatus` : sans lui la migration
 * serait dégradante (un `expected_status: 204` deviendrait « tout 2xx accepté »).
 */
export function buildHealthProbeRequestData(health: HealthCheckConfig) {
  return {
    name: HEALTH_PROBE_REQUEST_NAME,
    description: "Sonde de santé migrée depuis le health_check de la méthode d'authentification.",
    method: health.method,
    pathTemplate: health.path,
    headers: JSON.stringify([]),
    queryParams: JSON.stringify([]),
    bodyType: "none",
    bodyTemplate: null,
    params: JSON.stringify([]),
    pagination: JSON.stringify({ mode: "none" }),
    extraction: JSON.stringify({ rootPath: "", mapping: { ok: "." } }),
    requiresConfirmation: false,
    expectedStatus: health.expected_status ?? null,
  };
}

/** Extrait un `health_check` valide d'une définition d'auth, ou `null` (malformé/absent). */
export function extractHealthCheck(definitionRaw: string): HealthCheckConfig | null {
  let parsed;
  try {
    parsed = authDefinitionSchema.parse(JSON.parse(definitionRaw));
  } catch {
    return null;
  }
  return parsed.health_check ?? null;
}
