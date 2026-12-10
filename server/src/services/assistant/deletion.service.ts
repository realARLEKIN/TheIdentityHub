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

export type EffetDependance = "supprime" | "detache" | "casse";
export type Dependance = { type: string; effet: EffetDependance; total: number; noms: string[] };
export type EtapeSuppression = { methode: "DELETE" | "PUT"; chemin: string; corps?: unknown };
export type PlanSuppression = { erreurs: string[]; nom: string | null; dependances: Dependance[]; etapes: EtapeSuppression[] };

const NOMS_MAX = 8;

function dep(type: string, effet: EffetDependance, noms: (string | null | undefined)[]): Dependance[] {
  const liste = noms.map((n) => n ?? "—");
  return liste.length ? [{ type, effet, total: liste.length, noms: liste.slice(0, NOMS_MAX) }] : [];
}

type CibleScenario = { kind?: string; id?: string; key?: string };
/** Scénarios d'opération en masse dont une étape vise l'objet (lien porté dans le JSON `steps`). */
export async function scenariosVisant(test: (cible: CibleScenario) => boolean): Promise<string[]> {
  const scenarios = await prisma.bulkScenario.findMany({ select: { nom: true, steps: true } });
  return scenarios
    .filter((s) => {
      try {
        return (JSON.parse(s.steps) as { target?: CibleScenario }[]).some((e) => e.target && test(e.target));
      } catch {
        return false;
      }
    })
    .map((s) => s.nom);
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
    prisma.environnement.findMany({ where, select: { nomTenant: true, classification: true } }),
    prisma.apiRequest.findMany({ where, select: { id: true, nom: true } }),
    prisma.apiSequence.findMany({ where, select: { id: true, nom: true } }),
    prisma.apiRequestFolder.findMany({ where, select: { nom: true } }),
    prisma.dashboard.findMany({ where, select: { nom: true } }),
    prisma.dashboardWidget.findMany({ where, select: { titre: true } }),
    prisma.procedure.findMany({ where, select: { nom: true } }),
    prisma.comparatorType.findMany({ where, select: { label: true } }),
  ]);
  const visees = new Set([...requetes.map((r) => r.id), ...sequences.map((s) => s.id)]);
  return [
    ...dep("environnement", "supprime", envs.map((e) => `${e.nomTenant} (${e.classification})`)),
    ...dep("request", "supprime", requetes.map((r) => r.nom)),
    ...dep("sequence", "supprime", sequences.map((s) => s.nom)),
    ...dep("folder", "supprime", dossiers.map((d) => d.nom)),
    ...dep("dashboard", "supprime", dashboards.map((d) => d.nom)),
    ...dep("widget", "supprime", widgets.map((w) => w.titre)),
    ...dep("procedure", "supprime", procedures.map((p) => p.nom)),
    ...dep("comparatorType", "supprime", typesComparateur.map((c) => c.label)),
    ...dep("bulkScenario", "casse", await scenariosVisant((c) => Boolean(c.id && visees.has(c.id)))),
  ];
}

export async function planSuppression(type: string, id: string | undefined): Promise<PlanSuppression> {
  const def = typeAction(type) as TypeAction | null;
  if (!def) return { erreurs: [`type inconnu : ${type}`], nom: null, dependances: [], etapes: [] };
  if (!id || id.startsWith("$ref:")) return { erreurs: ["une suppression doit désigner un objet existant par son « id »"], nom: null, dependances: [], etapes: [] };
  const actuel = await def.lire(id);
  if (!actuel) return { erreurs: [`aucun objet ${def.label} d'id ${id}`], nom: null, dependances: [], etapes: [] };

  const nom = ["nom", "titre", "label", "cle", "nomTenant"].map((k) => actuel[k]).find((v): v is string => typeof v === "string" && Boolean(v.trim())) ?? null;
  const chemin = def.update.chemin(id);
  const supprimer: EtapeSuppression = { methode: "DELETE", chemin };
  const enCascade: EtapeSuppression = { methode: "DELETE", chemin: `${chemin}?cascade=true` };
  const plan = (dependances: Dependance[], etapes: EtapeSuppression[] = [supprimer]): PlanSuppression => ({ erreurs: [], nom, dependances, etapes });

  switch (type) {
    case "client": {
      const [envs, matrices] = await Promise.all([
        prisma.environnement.findMany({ where: { clientId: id }, select: { nomTenant: true, classification: true } }),
        prisma.flowMatrix.findMany({ where: { clientId: id }, select: { classification: true } }),
      ]);
      return plan(
        [...dep("environnement", "supprime", envs.map((e) => `${e.nomTenant} (${e.classification})`)), ...dep("flowMatrix", "supprime", matrices.map((m) => m.classification))],
        [enCascade]
      );
    }
    case "authMethod": {
      const solutions = await prisma.solution.findMany({ where: { authMethodId: id }, select: { id: true, nom: true } });
      return plan([...dep("solution", "supprime", solutions.map((s) => s.nom)), ...(await dependancesSolutions(solutions.map((s) => s.id)))], [enCascade]);
    }
    case "solution":
      return plan(await dependancesSolutions([id]), [enCascade]);
    case "environnement": {
      const credentials = await prisma.credential.count({ where: { environnementId: id } });
      return plan(credentials ? [{ type: "credential", effet: "supprime", total: credentials, noms: [] }] : []);
    }
    case "capability": {
      // La route refuse tant qu'une implémentation existe : on les détache d'abord (elles restent au catalogue).
      const cle = String(actuel.cle);
      const [requetes, sequences, widgets] = await Promise.all([
        prisma.apiRequest.findMany({ where: { capabilityId: id }, select: { id: true, nom: true } }),
        prisma.apiSequence.findMany({ where: { capabilityId: id }, select: { id: true, nom: true } }),
        prisma.dashboardWidget.findMany({ where: { capabilityKey: cle }, select: { titre: true } }),
      ]);
      return plan(
        [
          ...dep("request", "detache", requetes.map((r) => r.nom)),
          ...dep("sequence", "detache", sequences.map((s) => s.nom)),
          ...dep("widget", "casse", widgets.map((w) => w.titre)),
          ...dep("bulkScenario", "casse", await scenariosVisant((c) => c.kind === "capability" && c.key === cle)),
        ],
        [
          ...requetes.map((r): EtapeSuppression => ({ methode: "PUT", chemin: `/api/api-catalog/requests/${r.id}`, corps: { capabilityId: null } })),
          ...sequences.map((s): EtapeSuppression => ({ methode: "PUT", chemin: `/api/api-catalog/sequences/${s.id}`, corps: { capabilityId: null } })),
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
        [...dep("sequence", "supprime", sequences.map((s) => s.nom)), ...dep("bulkScenario", "casse", await scenariosVisant((c) => Boolean(c.id && visees.has(c.id))))],
        [...sequences.map((s): EtapeSuppression => ({ methode: "DELETE", chemin: `/api/api-catalog/sequences/${s.id}` })), supprimer]
      );
    }
    case "sequence":
      return plan(dep("bulkScenario", "casse", await scenariosVisant((c) => c.id === id)));
    case "folder": {
      const [requetes, sousDossiers] = await Promise.all([
        prisma.apiRequest.findMany({ where: { folderId: id }, select: { nom: true } }),
        prisma.apiRequestFolder.findMany({ where: { parentId: id }, select: { nom: true } }),
      ]);
      // La route remonte le contenu d'un niveau : rien n'est perdu.
      return plan([...dep("request", "detache", requetes.map((r) => r.nom)), ...dep("folder", "detache", sousDossiers.map((d) => d.nom))]);
    }
    case "widget": {
      const dashboards = (await prisma.dashboard.findMany({ select: { nom: true, widgetIds: true } })).filter((d) => d.widgetIds.includes(id));
      return plan(dep("dashboard", "detache", dashboards.map((d) => d.nom)));
    }
    case "flowMatrix": {
      const [zones, systemes, connexions] = await Promise.all([
        prisma.zone.findMany({ where: { matrixId: id }, select: { nom: true } }),
        prisma.systeme.findMany({ where: { matrixId: id }, select: { nom: true } }),
        prisma.connexion.count({ where: { source: { matrixId: id } } }),
      ]);
      return plan([
        ...dep("zone", "supprime", zones.map((z) => z.nom)),
        ...dep("systeme", "supprime", systemes.map((s) => s.nom)),
        ...(connexions ? [{ type: "connexion", effet: "supprime" as const, total: connexions, noms: [] }] : []),
      ]);
    }
    case "zone": {
      const [enfants, systemes] = await Promise.all([
        prisma.zone.findMany({ where: { parentId: id }, select: { nom: true } }),
        prisma.systeme.findMany({ where: { zoneId: id }, select: { nom: true } }),
      ]);
      return plan([...dep("zone", "detache", enfants.map((z) => z.nom)), ...dep("systeme", "detache", systemes.map((s) => s.nom))]);
    }
    case "systeme": {
      const connexions = await prisma.connexion.count({ where: { OR: [{ sourceId: id }, { destinationId: id }] } });
      return plan(connexions ? [{ type: "connexion", effet: "supprime", total: connexions, noms: [] }] : []);
    }
    default:
      // dashboard, procedure, bulkScenario, connexion, flowMatrixTemplate, knowledge : aucune dépendance.
      return plan([]);
  }
}

/** Résumé pour l'historique de l'assistant. */
export function resumeDependances(dependances: Dependance[]): string {
  const effets: Record<EffetDependance, string> = { supprime: "supprimés avec", detache: "détachés (conservés)", casse: "référence désormais manquante" };
  return dependances.map((d) => `${d.total} ${d.type} ${effets[d.effet]}${d.noms.length ? ` (${d.noms.join(", ")}${d.total > d.noms.length ? "…" : ""})` : ""}`).join(" ; ");
}
