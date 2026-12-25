import { prisma } from "../../lib/prisma";
import { typeAction, type TypeAction } from "./actions.registry";

/**
 * Suppressions proposées par l'assistant (`op: "delete"`), soumises au réglage « Suppressions »
 * (désactivé par défaut) et TOUJOURS validées d'un clic, même en mode automatique.
 *
 * Avant toute chose, on calcule le plan : ce qui sera supprimé avec l'objet (dépendances que
 * la base ou la route effacent en cascade, ou qu'il faut effacer d'abord), ce qui sera seulement
 * détaché (conservé, lien retiré), et ce qui pointera ensuite vers un objet disparu (références
 * portées dans du JSON, que rien ne nettoie). La carte affiche ce plan avant le clic.
 *
 * L'exécution passe par les routes DELETE de l'application (mêmes contrôles, même journal), avec
 * `?cascade=true` là où la route le prévoit (client, méthode d'authentification, solution).
 */

export type EffetDependance = "deleted" | "detached" | "broken";
export type Dependance = { type: string; effect: EffetDependance; total: number; names: string[] };
export type EtapeSuppression = { method: "DELETE" | "PUT"; chemin: string; corps?: unknown };
export type PlanSuppression = { errors: string[]; name: string | null; dependencies: Dependance[]; etapes: EtapeSuppression[] };

const NOMS_MAX = 8;

function dep(type: string, effect: EffetDependance, names: (string | null | undefined)[]): Dependance[] {
  const liste = names.map((n) => n ?? "—");
  return liste.length ? [{ type, effect, total: liste.length, names: liste.slice(0, NOMS_MAX) }] : [];
}

type CibleScenario = { kind?: string; id?: string; key?: string };
/** Scénarios d'opération en masse dont une étape vise l'objet (lien porté dans le JSON `steps`). */
type EtapeBrute = { target?: CibleScenario & { then?: EtapeBrute[]; else?: EtapeBrute[]; steps?: EtapeBrute[] } };

/** Cibles de toutes les étapes, branches des conditions et corps des boucles compris. */
function ciblesImbriquees(steps: EtapeBrute[]): CibleScenario[] {
  return (Array.isArray(steps) ? steps : []).flatMap((e) =>
    e.target ? [e.target, ...ciblesImbriquees([...(e.target.then ?? []), ...(e.target.else ?? []), ...(e.target.steps ?? [])])] : []
  );
}

export async function scenariosVisant(test: (cible: CibleScenario) => boolean): Promise<string[]> {
  const scenarios = await prisma.bulkScenario.findMany({ select: { name: true, steps: true } });
  return scenarios
    .filter((s) => {
      try {
        return ciblesImbriquees(JSON.parse(s.steps)).some(test);
      } catch {
        return false;
      }
    })
    .map((s) => s.name);
}

export function etapesSequence(steps: string): { requestId?: string }[] {
  try {
    const v = JSON.parse(steps);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** Tout ce qu'une solution emporte avec elle (environnements par la route, le reste par la base). */
async function dependancesSolutions(solutionIds: string[]): Promise<Dependance[]> {
  const where = { solutionId: { in: solutionIds } };
  const [envs, requetes, sequences, dossiers, dashboards, widgets, procedures, typesComparateur] = await Promise.all([
    prisma.environment.findMany({ where, select: { tenantName: true, classification: true } }),
    prisma.apiRequest.findMany({ where, select: { id: true, name: true } }),
    prisma.apiSequence.findMany({ where, select: { id: true, name: true } }),
    prisma.apiRequestFolder.findMany({ where, select: { name: true } }),
    prisma.dashboard.findMany({ where, select: { name: true } }),
    prisma.dashboardWidget.findMany({ where, select: { title: true } }),
    prisma.procedure.findMany({ where, select: { name: true } }),
    prisma.comparatorType.findMany({ where, select: { label: true } }),
  ]);
  const visees = new Set([...requetes.map((r) => r.id), ...sequences.map((s) => s.id)]);
  return [
    ...dep("environment", "deleted", envs.map((e) => `${e.tenantName} (${e.classification})`)),
    ...dep("request", "deleted", requetes.map((r) => r.name)),
    ...dep("sequence", "deleted", sequences.map((s) => s.name)),
    ...dep("folder", "deleted", dossiers.map((d) => d.name)),
    ...dep("dashboard", "deleted", dashboards.map((d) => d.name)),
    ...dep("widget", "deleted", widgets.map((w) => w.title)),
    ...dep("procedure", "deleted", procedures.map((p) => p.name)),
    ...dep("comparatorType", "deleted", typesComparateur.map((c) => c.label)),
    ...dep("bulkScenario", "broken", await scenariosVisant((c) => Boolean(c.id && visees.has(c.id)))),
  ];
}

export async function planSuppression(type: string, id: string | undefined): Promise<PlanSuppression> {
  const def = typeAction(type) as TypeAction | null;
  if (!def) return { errors: [`unknown type: ${type}`], name: null, dependencies: [], etapes: [] };
  if (!id || id.startsWith("$ref:")) return { errors: ["a deletion must name an existing object by its \"id\""], name: null, dependencies: [], etapes: [] };
  const actuel = await def.lire(id);
  if (!actuel) return { errors: [`no ${def.label} with id ${id}`], name: null, dependencies: [], etapes: [] };

  const name = ["name", "title", "label", "key", "tenantName"].map((k) => actuel[k]).find((v): v is string => typeof v === "string" && Boolean(v.trim())) ?? null;
  const chemin = def.update.chemin(id);
  const supprimer: EtapeSuppression = { method: "DELETE", chemin };
  const enCascade: EtapeSuppression = { method: "DELETE", chemin: `${chemin}?cascade=true` };
  const plan = (dependencies: Dependance[], etapes: EtapeSuppression[] = [supprimer]): PlanSuppression => ({ errors: [], name, dependencies, etapes });

  switch (type) {
    case "client": {
      const [envs, matrices, specification] = await Promise.all([
        prisma.environment.findMany({ where: { clientId: id }, select: { tenantName: true, classification: true } }),
        prisma.flowMatrix.findMany({ where: { clientId: id }, select: { classification: true } }),
        prisma.specification.findUnique({ where: { clientId: id }, select: { platform: true } }),
      ]);
      return plan(
        [...dep("environment", "deleted", envs.map((e) => `${e.tenantName} (${e.classification})`)), ...dep("flowMatrix", "deleted", matrices.map((m) => m.classification)), ...dep("specification", "deleted", specification ? [specification.platform] : [])],
        [enCascade]
      );
    }
    case "authMethod": {
      const solutions = await prisma.solution.findMany({ where: { authMethodId: id }, select: { id: true, name: true } });
      return plan([...dep("solution", "deleted", solutions.map((s) => s.name)), ...(await dependancesSolutions(solutions.map((s) => s.id)))], [enCascade]);
    }
    case "solution":
      return plan(await dependancesSolutions([id]), [enCascade]);
    case "environment": {
      const credentials = await prisma.credential.count({ where: { environmentId: id } });
      return plan(credentials ? [{ type: "credential", effect: "deleted", total: credentials, names: [] }] : []);
    }
    case "capability": {
      // La route refuse tant qu'une implémentation existe : on les détache d'abord (elles restent au catalogue).
      const key = String(actuel.key);
      const [requetes, sequences, widgets] = await Promise.all([
        prisma.apiRequest.findMany({ where: { capabilityId: id }, select: { id: true, name: true } }),
        prisma.apiSequence.findMany({ where: { capabilityId: id }, select: { id: true, name: true } }),
        prisma.dashboardWidget.findMany({ where: { capabilityKey: key }, select: { title: true } }),
      ]);
      return plan(
        [
          ...dep("request", "detached", requetes.map((r) => r.name)),
          ...dep("sequence", "detached", sequences.map((s) => s.name)),
          ...dep("widget", "broken", widgets.map((w) => w.title)),
          ...dep("bulkScenario", "broken", await scenariosVisant((c) => c.kind === "capability" && c.key === key)),
        ],
        [
          ...requetes.map((r): EtapeSuppression => ({ method: "PUT", chemin: `/api/api-catalog/requests/${r.id}`, corps: { capabilityId: null } })),
          ...sequences.map((s): EtapeSuppression => ({ method: "PUT", chemin: `/api/api-catalog/sequences/${s.id}`, corps: { capabilityId: null } })),
          supprimer,
        ]
      );
    }
    case "request": {
      // La route refuse tant qu'une séquence l'utilise : ces séquences sont supprimées d'abord.
      const sequences = (await prisma.apiSequence.findMany({ where: { solutionId: String(actuel.solutionId) } })).filter((s) =>
        etapesSequence(s.steps).some((e) => e.requestId === id)
      );
      const visees = new Set([id, ...sequences.map((s) => s.id)]);
      return plan(
        [...dep("sequence", "deleted", sequences.map((s) => s.name)), ...dep("bulkScenario", "broken", await scenariosVisant((c) => Boolean(c.id && visees.has(c.id))))],
        [...sequences.map((s): EtapeSuppression => ({ method: "DELETE", chemin: `/api/api-catalog/sequences/${s.id}` })), supprimer]
      );
    }
    case "sequence":
      return plan(dep("bulkScenario", "broken", await scenariosVisant((c) => c.id === id)));
    case "folder": {
      const [requetes, sousDossiers] = await Promise.all([
        prisma.apiRequest.findMany({ where: { folderId: id }, select: { name: true } }),
        prisma.apiRequestFolder.findMany({ where: { parentId: id }, select: { name: true } }),
      ]);
      // La route remonte le contenu d'un niveau : rien n'est perdu.
      return plan([...dep("request", "detached", requetes.map((r) => r.name)), ...dep("folder", "detached", sousDossiers.map((d) => d.name))]);
    }
    case "widget": {
      const dashboards = (await prisma.dashboard.findMany({ select: { name: true, widgetIds: true } })).filter((d) => d.widgetIds.includes(id));
      return plan(dep("dashboard", "detached", dashboards.map((d) => d.name)));
    }
    case "flowMatrix": {
      const [zones, systems, connections] = await Promise.all([
        prisma.zone.findMany({ where: { matrixId: id }, select: { name: true } }),
        prisma.system.findMany({ where: { matrixId: id }, select: { name: true } }),
        prisma.connection.count({ where: { source: { matrixId: id } } }),
      ]);
      return plan([
        ...dep("zone", "deleted", zones.map((z) => z.name)),
        ...dep("system", "deleted", systems.map((s) => s.name)),
        ...(connections ? [{ type: "connection", effect: "deleted" as const, total: connections, names: [] }] : []),
      ]);
    }
    case "zone": {
      const [children, systems] = await Promise.all([
        prisma.zone.findMany({ where: { parentId: id }, select: { name: true } }),
        prisma.system.findMany({ where: { zoneId: id }, select: { name: true } }),
      ]);
      return plan([...dep("zone", "detached", children.map((z) => z.name)), ...dep("system", "detached", systems.map((s) => s.name))]);
    }
    case "system": {
      const connections = await prisma.connection.count({ where: { OR: [{ sourceId: id }, { destinationId: id }] } });
      return plan(connections ? [{ type: "connection", effect: "deleted", total: connections, names: [] }] : []);
    }
    default:
      // dashboard, procedure, bulkScenario, connexion, flowMatrixTemplate, knowledge : aucune dépendance.
      return plan([]);
  }
}

/** Résumé pour l'historique de l'assistant. */
export function resumeDependances(dependencies: Dependance[]): string {
  const effets: Record<EffetDependance, string> = { deleted: "deleted with it", detached: "detached (kept)", broken: "now pointing to a missing object" };
  return dependencies.map((d) => `${d.total} ${d.type} ${effets[d.effect]}${d.names.length ? ` (${d.names.join(", ")}${d.total > d.names.length ? "…" : ""})` : ""}`).join(" ; ");
}
