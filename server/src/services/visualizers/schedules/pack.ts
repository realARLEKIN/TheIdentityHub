import type { ApiRequestDefinition, CapabilityContract } from "../../../schemas/apiCatalog.schema";
import { ISC_COMPARATOR_PACK, type CatalogEntry } from "../../comparator/packs";
import { ISC_STARTER_PACK } from "../isc/starterPack";

/**
 * Appels du catalogue lus par l'agenda des planifications. Comme pour les autres visualiseurs, rien
 * n'appelle la plateforme en dur : ces appels s'installent dans le catalogue de la Solution, où ils
 * restent visibles, testables et modifiables (version d'API, nom du contrôle Saviynt…).
 *
 * SailPoint ISC (Identity Security API, chemins `/<ressource>/v1`, vérifiés contre
 * sailpoint-oss/api-specs) :
 *   - fuseau du tenant : GET /org-config/v1 (`timeZone`, celui où tournent les tâches planifiées) ;
 *   - sources puis GET /sources/v1/{sourceId}/schedules (ACCOUNT_AGGREGATION / GROUP_AGGREGATION, cron Quartz) ;
 *   - workflows : GET /workflows/v1, déclencheur `SCHEDULED` (cronString, frequency, timeZone) ;
 *   - recherches planifiées : GET /scheduled-searches/v1 (schedule structuré, timeZoneId) ;
 *   - campagnes de certification : GET /campaign-templates/v1 (`scheduled`) puis
 *     GET /campaign-templates/v1/{id}/schedule pour les modèles planifiés.
 *
 * Saviynt : aucune API ne rend les déclencheurs. Un contrôle d'analytique (ES) fait une requête SQL
 * standard sur les tables Quartz (voir SAVIYNT_JOB_SCHEDULES_SQL) et l'appel
 * fetchRuntimeControlsDataV2 en lit le résultat, page par page.
 */

export const SCHEDULES_FOLDER = "Background schedules (visualizer)";

/** Nom par défaut du contrôle d'analytique Saviynt (modifiable dans le corps de la requête du catalogue). */
export const SAVIYNT_ANALYTICS_NAME = "IdentityHub - Job schedules";

/**
 * Requête standard du contrôle Saviynt (MySQL) : un déclencheur par ligne, avec sa catégorie (groupe
 * du job), son nom, son état, son cron et son fuseau ; plus la durée moyenne et maximale de ses
 * exécutions des 30 derniers jours (historique des jobs, ecmimportjob), pour placer chaque bloc à la
 * bonne hauteur sur l'agenda. Les alias en minuscules sont les champs lus par l'application.
 * `jobcategory` regroupe les groupes de jobs à la casse près (ControlCenter = CONTROLCENTER) ;
 * `jobgroup` reste tel quel, car la clé d'un job Quartz, elle, distingue la casse.
 * Saviynt embarque Quartz 1.x : pas de colonne SCHED_NAME, un déclencheur est identifié par son nom
 * et son groupe seulement.
 */
export const SAVIYNT_JOB_SCHEDULES_SQL = `SELECT
  UPPER(TRIM(t.JOB_GROUP)) AS jobcategory,
  t.JOB_GROUP        AS jobgroup,
  t.JOB_NAME         AS jobname,
  t.TRIGGER_NAME     AS triggername,
  t.TRIGGER_GROUP    AS triggergroup,
  t.TRIGGER_STATE    AS triggerstate,
  c.CRON_EXPRESSION  AS cronexpression,
  c.TIME_ZONE_ID     AS timezone,
  t.NEXT_FIRE_TIME   AS nextfiretime,
  t.PREV_FIRE_TIME   AS prevfiretime,
  h.avgseconds       AS avgseconds,
  h.maxseconds       AS maxseconds,
  h.runs             AS runs30d
FROM qrtz_triggers t
JOIN qrtz_cron_triggers c
  ON c.TRIGGER_NAME = t.TRIGGER_NAME
 AND c.TRIGGER_GROUP = t.TRIGGER_GROUP
LEFT JOIN (
  SELECT j.TRIGGERNAME AS triggername,
         ROUND(AVG(TIMESTAMPDIFF(SECOND, j.JOBSTARTDATE, j.JOBENDDATE))) AS avgseconds,
         MAX(TIMESTAMPDIFF(SECOND, j.JOBSTARTDATE, j.JOBENDDATE)) AS maxseconds,
         COUNT(*) AS runs
  FROM ecmimportjob j
  WHERE j.JOBENDDATE IS NOT NULL
    AND j.JOBSTARTDATE >= DATE_SUB(NOW(), INTERVAL 30 DAY)
  GROUP BY j.TRIGGERNAME
) h ON h.triggername = t.TRIGGER_NAME
ORDER BY jobcategory, t.TRIGGER_NAME`;

export type SchedulePackEntry = CatalogEntry & { required: boolean; usage: { fr: string; en: string } };

const f = (key: string, type: CapabilityContract["fields"][number]["type"] = "string", required = false) => ({ key, label: key, type, required });
const json = [{ name: "Accept", valueTemplate: "application/json" }];
const paged = { mode: "offset_limit" as const, offsetParam: "offset", limitParam: "limit", pageSize: 250, startOffset: 0 };

function req(name: string, description: string, method: ApiRequestDefinition["method"], pathTemplate: string, o: Partial<CatalogEntry["request"]> & { mapping: Record<string, string>; rootPath?: string }): CatalogEntry["request"] {
  const { mapping, rootPath = "", ...rest } = o;
  return { name, description, method, pathTemplate, headers: json, queryParams: [], bodyType: "none", bodyTemplate: null, params: [], pagination: { mode: "none" }, extraction: { rootPath, mapping }, expectedStatus: null, requiresConfirmation: null, ...rest };
}

const reuse = (entries: CatalogEntry[], key: string): CatalogEntry => {
  const e = entries.find((x) => x.capability.key === key)!;
  return { capability: e.capability, request: e.request };
};

export const ISC_SCHEDULES_PACK: SchedulePackEntry[] = [
  {
    capability: { key: "isc.orgConfig.get", label: "ISC — Org config", description: "Tenant settings, including the time zone scheduled tasks run in.", kind: "item", contract: { fields: [f("orgName"), f("timeZone"), f("raw", "object")] } },
    request: req("ISC - Org config", "Tenant settings (time zone of scheduled tasks). Needs idn:org-configs:read.", "GET", "/org-config/v1", { mapping: { orgName: "orgName", timeZone: "timeZone", raw: "." } }),
    required: false,
    usage: { fr: "Fuseau du tenant (affichage de l'agenda)", en: "Tenant time zone (agenda display)" },
  },
  { ...reuse(ISC_STARTER_PACK, "isc.sources.list"), required: true, usage: { fr: "Sources du tenant", en: "Sources of the tenant" } },
  {
    capability: { key: "isc.sources.schedules", label: "ISC — Source schedules", description: "Aggregation schedules of one source (type, Quartz cron). Parameter: sourceId.", kind: "collection", contract: { fields: [f("type", "string", true), f("cronExpression"), f("raw", "object")] } },
    request: req("ISC - Source schedules", "Account and entitlement aggregation schedules of a source.", "GET", "/sources/v1/{sourceId}/schedules", {
      params: [{ key: "sourceId", label: "Source ID", type: "string", required: true }],
      mapping: { type: "type", cronExpression: "cronExpression", raw: "." },
    }),
    required: true,
    usage: { fr: "Agrégations planifiées de chaque source", en: "Scheduled aggregations of every source" },
  },
  { ...reuse(ISC_COMPARATOR_PACK.catalog, "isc.workflows.list"), required: false, usage: { fr: "Workflows à déclencheur planifié", en: "Workflows with a scheduled trigger" } },
  {
    capability: { key: "isc.scheduledSearches.list", label: "ISC — Scheduled searches", description: "Scheduled searches with their schedule.", kind: "collection", contract: { fields: [f("id", "string", true), f("name"), f("raw", "object")] } },
    request: req("ISC - List scheduled searches", "All scheduled searches (paginated).", "GET", "/scheduled-searches/v1", { pagination: paged, mapping: { id: "id", name: "name", raw: "." } }),
    required: false,
    usage: { fr: "Recherches planifiées", en: "Scheduled searches" },
  },
  {
    capability: { key: "isc.campaignTemplates.list", label: "ISC — Campaign templates", description: "Certification campaign templates; `scheduled` tells which ones have a schedule.", kind: "collection", contract: { fields: [f("id", "string", true), f("name"), f("scheduled", "boolean"), f("raw", "object")] } },
    request: req("ISC - List campaign templates", "All certification campaign templates (paginated).", "GET", "/campaign-templates/v1", { pagination: paged, mapping: { id: "id", name: "name", scheduled: "scheduled", raw: "." } }),
    required: false,
    usage: { fr: "Modèles de campagnes de certification", en: "Certification campaign templates" },
  },
  {
    capability: { key: "isc.campaignTemplates.schedule", label: "ISC — Campaign template schedule", description: "Schedule of one campaign template (404 when it has none). Parameter: id.", kind: "item", contract: { fields: [f("type"), f("raw", "object")] } },
    request: req("ISC - Campaign template schedule", "Schedule of a campaign template.", "GET", "/campaign-templates/v1/{id}/schedule", {
      params: [{ key: "id", label: "Campaign template ID", type: "string", required: true }],
      mapping: { type: "type", raw: "." },
    }),
    required: false,
    usage: { fr: "Planification des campagnes de certification", en: "Certification campaign schedules" },
  },
];

export const SAVIYNT_SCHEDULES_PACK: SchedulePackEntry[] = [
  {
    capability: {
      key: "sav.jobSchedules.list",
      label: "Saviynt — Job schedules",
      description: `Job triggers with their category, name, state and cron, read through the runtime analytics control "${SAVIYNT_ANALYTICS_NAME}" (SQL on the Quartz tables).`,
      kind: "collection",
      contract: { fields: [f("triggername"), f("raw", "object")] },
    },
    request: req("Saviynt - Job schedules (analytics)", `Runs the analytics control "${SAVIYNT_ANALYTICS_NAME}" (POST fetchRuntimeControlsDataV2), 500 rows per page, offset and max in the body. Change analyticsname if the control has another name.`, "POST", "/ECM/api/v5/fetchRuntimeControlsDataV2", {
      bodyType: "json",
      bodyTemplate: JSON.stringify({ analyticsname: SAVIYNT_ANALYTICS_NAME, attributes: {} }),
      pagination: { mode: "offset_limit", offsetParam: "offset", limitParam: "max", pageSize: 500, startOffset: 0, location: "body" },
      requiresConfirmation: false,
      rootPath: "results",
      mapping: { triggername: "triggername", raw: "." },
    }),
    required: true,
    usage: { fr: "Déclencheurs de jobs (contrôle d'analytique SQL)", en: "Job triggers (SQL analytics control)" },
  },
];

export const SCHEDULE_PACKS = { isc: ISC_SCHEDULES_PACK, saviynt: SAVIYNT_SCHEDULES_PACK } as const;
