import type { ScheduleItem } from "./plan";
import { normalizeZone } from "./zone";

/** Lecture des lignes de plateforme en planifications (fonctions pures, testées sans base). */

type Row = Record<string, unknown>;

/** Durée supposée d'une exécution quand la plateforme ne la donne pas (minutes). */
export const ESTIMATED_MINUTES: Record<string, number> = { accountAggregation: 15, groupAggregation: 10, workflow: 2, scheduledSearch: 2, campaign: 15, saviynt: 5 };

export const rawOf = (r: Row): Row => (r.raw && typeof r.raw === "object" ? (r.raw as Row) : r);
export const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/** Champ lu sans tenir compte de la casse (Saviynt rend les alias en minuscules ou en majuscules selon la version). */
export function field(row: Row, name: string): unknown {
  if (name in row) return row[name];
  const k = Object.keys(row).find((x) => x.toLowerCase() === name.toLowerCase());
  return k ? row[k] : undefined;
}

const SAV_STATE: Record<string, ScheduleItem["status"]> = { PAUSED: "paused", PAUSED_BLOCKED: "paused", COMPLETE: "disabled" };

export function saviyntItem(r: Row): ScheduleItem | null {
  const raw = rawOf(r);
  const g = (k: string) => str(field(raw, k));
  const trigger = g("triggername");
  const cron = g("cronexpression");
  if (!trigger || !cron) return null;
  const group = g("jobgroup") || "Other";
  // Catégorie insensible à la casse (colonne jobcategory de la requête, sinon calculée ici pour un
  // contrôle créé avec une version antérieure de la requête).
  const category = (g("jobcategory") || group).trim().toUpperCase();
  const job = g("jobname");
  const state = g("triggerstate").toUpperCase();
  const avg = Number(field(raw, "avgseconds"));
  const max = Number(field(raw, "maxseconds"));
  const history = Number.isFinite(avg) && avg > 0;
  return {
    id: `sav:${g("triggergroup")}:${trigger}`,
    name: trigger,
    category,
    target: job ? `${group} · ${job}` : group,
    // Deux déclencheurs du même job ne tournent pas en parallèle : le second attend le premier.
    targetKey: job ? `job:${group}:${job}` : null,
    status: SAV_STATE[state] ?? "active",
    timeZone: normalizeZone(g("timezone")) ?? "UTC",
    timeZoneSource: normalizeZone(g("timezone")) ? "item" : "utc",
    source: { kind: "cron", expression: cron },
    durationMin: history ? Math.max(1, Math.ceil(avg / 60)) : ESTIMATED_MINUTES.saviynt,
    durationSource: history ? "history" : "estimate",
    maxDurationMin: Number.isFinite(max) && max > 0 ? Math.ceil(max / 60) : undefined,
    origin: "sav.jobSchedules.list",
    raw,
    note: state === "ERROR" || state === "BLOCKED" ? state : undefined,
  };
}

