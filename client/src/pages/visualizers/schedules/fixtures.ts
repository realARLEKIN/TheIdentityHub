import type { CronFlavor } from "@/lib/cron";

/**
 * MAQUETTE — données fictives, à la forme de ce que les API renvoient, pour valider l'agenda avant
 * de brancher la lecture réelle :
 *   - SailPoint ISC : GET /sources/v1/{id}/schedules (ACCOUNT_AGGREGATION / GROUP_AGGREGATION,
 *     cronExpression Quartz) et GET /workflows (déclencheur SCHEDULED : cronString, frequency, timeZone) ;
 *   - Saviynt : pas d'API de lecture des déclencheurs ; les tables Quartz (qrtz_triggers +
 *     qrtz_cron_triggers) lues par un contrôle d'analytique à l'exécution (fetchRuntimeControlsData),
 *     durée de la dernière exécution par fetchJobMetadata.
 */

export type ScheduleStatus = "active" | "paused" | "disabled";

export type ScheduleItem = {
  id: string;
  name: string;
  /** Clé de catégorie (couleur, filtre). */
  category: string;
  /** Objet planifié : source, job… */
  target: string;
  cron: string;
  flavor: CronFlavor;
  timeZone?: string;
  /** Durée de la dernière exécution, en minutes (estimation de la place sur l'agenda). */
  durationMin: number;
  status: ScheduleStatus;
  /** Chaîne de déclencheurs (Saviynt) : jobs exécutés l'un après l'autre. */
  chain?: { name: string; durationMin: number }[];
  /** Appel d'où vient la ligne. */
  origin: string;
  /** Extrait de la réponse de l'API. */
  raw: unknown;
};

export type ScheduleSnapshot = {
  id: string;
  platform: "isc" | "saviynt";
  label: string;
  timeZone: string;
  categories: { key: string; palette: number }[];
  items: ScheduleItem[];
  /** Appels qui alimentent la vue (affichés comme « sources de lecture »). */
  reads: string[];
};

// ─── SailPoint ISC ────────────────────────────────────────────────────────────

const SRC = "GET /sources/v1/{id}/schedules";
const WF = "GET /workflows";

function iscSource(source: string, type: "ACCOUNT_AGGREGATION" | "GROUP_AGGREGATION", cron: string, durationMin: number): ScheduleItem {
  return {
    id: `isc-${source}-${type}`,
    name: `${source} — ${type === "ACCOUNT_AGGREGATION" ? "accounts" : "entitlements"}`,
    category: type === "ACCOUNT_AGGREGATION" ? "accountAggregation" : "groupAggregation",
    target: source,
    cron,
    flavor: "quartz",
    durationMin,
    status: "active",
    origin: SRC.replace("{id}", `<${source} id>`),
    raw: { type, cronExpression: cron },
  };
}

function iscWorkflow(name: string, cron: string, durationMin: number, enabled = true): ScheduleItem {
  return {
    id: `isc-wf-${name}`,
    name,
    category: "workflow",
    target: "Workflow",
    cron,
    flavor: "unix",
    timeZone: "Europe/Paris",
    durationMin,
    status: enabled ? "active" : "disabled",
    origin: WF,
    raw: { name, enabled, trigger: { type: "SCHEDULED", attributes: { frequency: "cronSchedule", cronString: cron, timeZone: "Europe/Paris" } } },
  };
}

const ISC: ScheduleSnapshot = {
  id: "mock-isc",
  platform: "isc",
  label: "Acme · PROD (acme) — SailPoint ISC",
  timeZone: "Europe/Paris",
  categories: [
    { key: "accountAggregation", palette: 0 },
    { key: "groupAggregation", palette: 1 },
    { key: "workflow", palette: 2 },
    { key: "scheduledSearch", palette: 3 },
  ],
  reads: [SRC, `${WF} (trigger.type = SCHEDULED)`, "GET /scheduled-searches"],
  items: [
    iscSource("Workday", "ACCOUNT_AGGREGATION", "0 0 5,13,21 * * ?", 40),
    iscSource("Active Directory", "ACCOUNT_AGGREGATION", "0 30 */4 * * ?", 25),
    iscSource("Active Directory", "GROUP_AGGREGATION", "0 0 2 * * ?", 15),
    iscSource("Entra ID", "ACCOUNT_AGGREGATION", "0 15 1,7,13,19 * * ?", 20),
    iscSource("Entra ID", "GROUP_AGGREGATION", "0 45 2 ? * MON-FRI", 10),
    iscSource("ServiceNow", "ACCOUNT_AGGREGATION", "0 0 3 * * ?", 10),
    iscSource("SAP ECC", "ACCOUNT_AGGREGATION", "0 0 22 ? * SUN", 90),
    iscSource("SAP ECC", "GROUP_AGGREGATION", "0 0 1 ? * SUN", 60),
    iscWorkflow("Leaver — disable dormant accounts", "0 6 * * 1-5", 5),
    iscWorkflow("Weekly access report to managers", "30 8 * * 1", 10),
    iscWorkflow("Orphan account check", "0 * * * *", 3),
    iscWorkflow("Contractor end-date sync", "*/15 7-19 * * 1-5", 2),
    iscWorkflow("Legacy cleanup (disabled)", "0 0 * * 6", 15, false),
    {
      id: "isc-search-priv",
      name: "Privileged accounts created this week",
      category: "scheduledSearch",
      target: "Search",
      cron: "0 0 7 ? * MON",
      flavor: "quartz",
      durationMin: 5,
      status: "active",
      origin: "GET /scheduled-searches",
      raw: { schedule: { type: "WEEKLY", days: { type: "LIST", values: ["MON"] }, hours: { type: "LIST", values: ["7"] } } },
    },
  ],
};

// ─── Saviynt ──────────────────────────────────────────────────────────────────

const SAV_READ = "POST /ECM/api/v5/fetchRuntimeControlsData (qrtz_triggers × qrtz_cron_triggers)";

function savJob(trigger: string, job: string, group: string, cron: string, durationMin: number, state: "WAITING" | "PAUSED" = "WAITING", chain?: { name: string; durationMin: number }[]): ScheduleItem {
  return {
    id: `sav-${trigger}`,
    name: trigger,
    category: chain ? "chain" : group,
    target: `${group} · ${job}`,
    cron,
    flavor: "quartz",
    timeZone: "UTC",
    durationMin: chain ? chain.reduce((n, c) => n + c.durationMin, 0) : durationMin,
    status: state === "PAUSED" ? "paused" : "active",
    chain,
    origin: SAV_READ,
    raw: { TRIGGER_NAME: trigger, TRIGGER_GROUP: "GRAILS_JOBS", JOB_NAME: job, JOB_GROUP: group, TRIGGER_STATE: state, CRON_EXPRESSION: cron, TIME_ZONE_ID: "UTC" },
  };
}

const SAVIYNT: ScheduleSnapshot = {
  id: "mock-saviynt",
  platform: "saviynt",
  label: "Acme · PROD (acme-eic) — Saviynt",
  timeZone: "UTC",
  categories: [
    { key: "DATA", palette: 0 },
    { key: "Schema", palette: 5 },
    { key: "Analytics", palette: 1 },
    { key: "Utility", palette: 2 },
    { key: "chain", palette: 4 },
  ],
  reads: [SAV_READ, "POST /ECM/api/v5/fetchJobMetadata (last run duration)"],
  items: [
    savJob("Nightly_Chain", "TriggerChainJob", "Utility", "0 0 0 * * ? *", 0, "WAITING", [
      { name: "AD_FullImport", durationMin: 45 },
      { name: "Entra_Import", durationMin: 30 },
      { name: "UserUpdateRules", durationMin: 20 },
    ]),
    savJob("AD_IncrementalImport", "ApplicationDataImportJob", "DATA", "0 0 7-19/2 ? * MON-FRI *", 10),
    savJob("Workday_UserImport", "SchemaUserJob", "Schema", "0 0 4,16 * * ? *", 35),
    savJob("HR_SFTP_Pull", "FileTransferJob", "Utility", "0 45 3 * * ? *", 5),
    savJob("SAP_UserProvisioning", "EcmSapUserJob", "Utility", "0 15 0/6 * * ? *", 15),
    savJob("SOD_Analytics_Daily", "AnalyticsJob", "Analytics", "0 0 3 * * ? *", 50),
    savJob("ES_Analytics_Weekly", "AnalyticsESJob", "Analytics", "0 0 23 ? * SUN *", 120),
    savJob("PAA_SystemDefault", "JRMRecommentationJob", "Utility", "0 01 02 ? * SAT *", 30),
    savJob("WSRETRY_All", "WSRetryJob", "Utility", "0 0/10 * * * ? *", 2),
    savJob("Provisioning", "ProvisioningJob", "Utility", "0 0/5 * * * ? *", 1),
    savJob("Legacy_LDAP_Import", "ApplicationDataImportJob", "DATA", "0 0 2 * * ? *", 25, "PAUSED"),
  ],
};

export const MOCK_SNAPSHOTS: ScheduleSnapshot[] = [ISC, SAVIYNT];
