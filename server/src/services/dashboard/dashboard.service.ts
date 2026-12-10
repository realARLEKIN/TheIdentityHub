import { badRequest } from "../../lib/httpError";
import { z } from "zod";
import { HttpError } from "../../lib/httpError";
import { mapBounded } from "../../lib/concurrency";
import type { I18nMessage } from "../../lib/i18nMessage";
import { prisma } from "../../lib/prisma";
import { getSupervisionConcurrency } from "../appSettings.service";
import { widgetSchema, type Widget } from "../../schemas/dashboard.schema";
import {
  capabilityRequiresConfirmation,
  runCapability,
  type CapabilityRunOutcome,
} from "../apiCatalog/capabilityResolver.service";
import { loadEnvironnementExecutionContext } from "../apiCatalog/executor.service";
import { parseCapabilityContract } from "../apiCatalog/validation";
import {
  computeWidgetData,
  computeWidgetDetail,
  evaluateCompliance,
  type ComplianceVerdict,
  type WidgetData,
  type WidgetDetailData,
} from "./widgetData.service";

/**
 * Champs de contrat déclarés pour un lot de capabilities, reclus À CHAQUE EXÉCUTION (jamais
 * mis en cache) : c'est ce qui garantit qu'une édition de contrat (notamment la suppression
 * d'un champ) se répercute immédiatement sur les colonnes affichées, sans dépendre du mapping
 * d'extraction de telle ou telle requête qui l'implémente (cf. `computeWidgetDetail`).
 */
async function loadContractFields(capabilityKeys: string[]): Promise<Map<string, string[]>> {
  const capabilities = await prisma.apiCapability.findMany({
    where: { key: { in: capabilityKeys } },
    select: { key: true, contract: true },
  });
  return new Map(
    capabilities.map((c) => [c.key, parseCapabilityContract(c.contract).fields.map((f) => f.key)])
  );
}

/**
 * Exécution d'un dashboard.
 *
 * Principe de performance : les widgets d'un même dashboard partagent souvent la même
 * source. On collecte donc l'ENSEMBLE DISTINCT des capabilities utilisées et on n'exécute
 * chaque capability QU'UNE FOIS, quel que soit le nombre de widgets qui s'en nourrissent.
 * Le contexte d'environnement (credentials déchiffrés, URL résolue) est lui aussi chargé
 * une seule fois et réutilisé.
 *
 * Aucune donnée d'exécution n'est persistée : cohérent avec la décision d'architecture.
 */

export function parseWidgets(raw: string): Widget[] {
  try {
    return z.array(widgetSchema).parse(JSON.parse(raw));
  } catch {
    throw new HttpError(500, "Configuration de widgets illisible en base pour ce dashboard");
  }
}

/** Ligne brute de `dashboard_widgets` (colonnes JSON sérialisées). */
export type DashboardWidgetRow = {
  id: string;
  solutionId: string;
  title: string;
  type: string;
  capabilityKey: string;
  aggregation: string;
  filter: string | null;
  valueMappings: string;
  layout: string;
  severityField: string | null;
  compliance: string | null;
  position: number;
  createdAt: Date;
  updatedAt: Date;
};

/** Ligne d'entité -> widget « runtime » (validé, défauts appliqués) consommé par le calcul. */
export function widgetRowToRuntime(row: DashboardWidgetRow): Widget {
  try {
    return widgetSchema.parse({
      id: row.id,
      type: row.type,
      title: row.title,
      capabilityKey: row.capabilityKey,
      aggregation: JSON.parse(row.aggregation),
      filter: row.filter ? JSON.parse(row.filter) : null,
      valueMappings: JSON.parse(row.valueMappings),
      severityField: row.severityField,
      compliance: row.compliance ? JSON.parse(row.compliance) : null,
      layout: JSON.parse(row.layout),
    });
  } catch {
    throw new HttpError(500, `Configuration illisible pour le widget « ${row.title} »`);
  }
}

/** Représentation API d'un widget de catalogue : forme runtime + métadonnées d'entité. */
export function widgetRowToApi(row: DashboardWidgetRow) {
  return { ...widgetRowToRuntime(row), solutionId: row.solutionId, position: row.position };
}

/** Résout des références ordonnées vers les widgets runtime, en préservant l'ordre demandé. */
export function resolveWidgetIds(widgetIds: string[], rows: DashboardWidgetRow[]): Widget[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return widgetIds.map((id) => byId.get(id)).filter((r): r is DashboardWidgetRow => !!r).map(widgetRowToRuntime);
}

export type DashboardSource = {
  capabilityKey: string;
  covered: boolean;
  status?: string;
  itemCount?: number;
  itemErrors?: number;
  durationMs?: number;
  message?: I18nMessage;
};

export type DashboardWidgetResult = {
  id: string;
  title: string;
  type: Widget["type"];
  capabilityKey: string;
  /** Largeur en colonnes (1-4) déclarée à la configuration. */
  width: number;
  covered: boolean;
  data?: WidgetData;
  /** Détail ligne à ligne, pour la modale ouverte au clic sur la tuile — cf. `computeWidgetDetail`. */
  detail?: WidgetDetailData;
  /** Renseigné quand la capability est couverte mais a échoué à l'exécution. */
  error?: I18nMessage;
  /** Verdict de conformité, si le widget en déclare un et qu'il y avait de quoi juger. */
  compliance?: ComplianceVerdict;
};

export type DashboardResult = { id: string; name: string; widgets: DashboardWidgetResult[] };

export type DashboardRunOutcome =
  | { confirmationRequired: true; capabilityKeys: string[] }
  | { confirmationRequired: false; sources: DashboardSource[]; dashboards: DashboardResult[] };

/**
 * Exécute UN OU PLUSIEURS dashboards sur un environnement.
 *
 * La déduplication porte sur l'ensemble : une capability partagée par deux dashboards
 * n'est appelée qu'une fois pour tout le lot — c'est ce qui rend la vue de supervision
 * (qui affiche tous les dashboards d'un environnement) économe en appels.
 */
export async function runDashboards(input: {
  dashboards: { id: string; name: string; widgets: Widget[] }[];
  solutionId: string;
  environmentId: string;
  confirmed: boolean;
}): Promise<DashboardRunOutcome> {
  const context = await loadEnvironnementExecutionContext(input.environmentId);
  if (context.solutionId !== input.solutionId) {
    throw badRequest("Ce dashboard n'appartient pas à la solution de l'environnement ciblé");
  }

  const allWidgets = input.dashboards.flatMap((d) => d.widgets);
  // Déduplication : une capability utilisée par trois widgets — fussent-ils dans des
  // dashboards différents — n'est appelée qu'une fois.
  const capabilityKeys = [...new Set(allWidgets.map((w) => w.capabilityKey))];

  // Portillon de confirmation décidé AVANT tout appel réseau : si une seule source en
  // demande une, le dashboard entier est mis en attente (une validation pour l'ensemble).
  if (!input.confirmed) {
    // Lectures en base uniquement (aucun appel réseau) : évaluées ensemble, puis remises
    // dans l'ordre des clés.
    const verdicts = await Promise.all(
      capabilityKeys.map((key) => capabilityRequiresConfirmation(context.solutionId, key))
    );
    const gated = capabilityKeys.filter((_, index) => verdicts[index]);
    if (gated.length > 0) return { confirmationRequired: true, capabilityKeys: gated };
  }

  /*
   * Appels menés en PARALLÈLE BORNÉ (réglage « Exécution » ; 1 = séquentiel, le comportement
   * d'origine).
   *
   * Le temps de chargement d'une supervision est dominé par l'attente réseau : chaque
   * capability est un aller-retour vers le tenant. En file indienne, le temps total croissait
   * donc linéairement avec le nombre de capabilities, alors que le calcul des widgets est
   * négligeable (mesuré : 15 ms pour 5 widgets sur 50 000 lignes — inutile d'y mettre des
   * threads). Le plafond reste indispensable : c'est lui qui évite la rafale de connexions
   * vers l'API cible qui avait motivé le mode séquentiel.
   *
   * L'ordre d'achèvement n'a aucune incidence : chaque résultat est rangé sous sa clé, et
   * `sources`/`dashboards` sont reconstruits ensuite dans l'ordre des capabilities.
   */
  const concurrence = await getSupervisionConcurrency();
  const outcomes = new Map<string, CapabilityRunOutcome>();
  await mapBounded(capabilityKeys, concurrence, async (key) => {
    outcomes.set(key, await runCapability(input.environmentId, key, {}, context, { confirmed: true }));
  });
  const contractFieldsByKey = await loadContractFields(capabilityKeys);

  const sources: DashboardSource[] = capabilityKeys.map((key) => {
    const outcome = outcomes.get(key)!;
    if (!outcome.covered) return { capabilityKey: key, covered: false };
    if (outcome.confirmationRequired) return { capabilityKey: key, covered: true, status: "confirmation_required" };
    return {
      capabilityKey: key,
      covered: true,
      status: outcome.result.status,
      itemCount: outcome.result.itemCount,
      itemErrors: (outcome.result as { itemErrors?: number }).itemErrors,
      durationMs: outcome.result.durationMs,
      message: outcome.result.message,
    };
  });

  // Chaque widget puise dans le résultat PARTAGÉ de sa capability : deux widgets d'un même
  // dashboard, ou de deux dashboards distincts, se nourrissent du même appel.
  const dashboards: DashboardResult[] = input.dashboards.map((dashboard) => ({
    id: dashboard.id,
    name: dashboard.name,
    widgets: dashboard.widgets.map((widget) => {
      const outcome = outcomes.get(widget.capabilityKey)!;
      // `largeur` voyage avec le résultat : la mise en page est une propriété du widget,
      // et le consommateur (supervision) n'a pas la définition sous la main.
      const base = {
        id: widget.id,
        title: widget.title,
        type: widget.type,
        capabilityKey: widget.capabilityKey,
        width: widget.layout.w,
      };

      // Solution qui n'implémente pas la capability : état explicite, jamais une erreur.
      if (!outcome.covered) return { ...base, covered: false };
      if (outcome.confirmationRequired) return { ...base, covered: true };
      if (outcome.result.status !== "ok") return { ...base, covered: true, error: outcome.result.message };

      // Le verdict se calcule à partir des données DÉJÀ agrégées : même valeur jugée que
      // celle affichée, sans second parcours des lignes qui pourrait en diverger.
      const data = computeWidgetData(widget, outcome.result.extracted);
      const compliance = evaluateCompliance(widget, data);
      return {
        ...base,
        covered: true,
        data,
        detail: computeWidgetDetail(widget, outcome.result.extracted, contractFieldsByKey.get(widget.capabilityKey)),
        ...(compliance ? { compliance } : {}),
      };
    }),
  }));

  return { confirmationRequired: false, sources, dashboards };
}
