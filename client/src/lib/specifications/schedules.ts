import type { TFunction } from "i18next";
import { describeRule } from "../scheduleText";
import { isReadId, isReplaceableId } from "./platform";
import { point, type SpecPlatform, type SpecSchedule, type TenantFacts } from "./types";

/** Catégories d'ISC, dans l'ordre du document ; celles de Saviynt sont les noms de ses groupes de travaux. */
export const SCHEDULE_CATEGORIES = ["accountAggregation", "groupAggregation", "otherAggregation", "workflow", "scheduledSearch", "campaign"];
export const SAVIYNT_CATEGORIES = ["DATA", "SCHEMA", "ANALYTICS", "UTILITY"];
export const categoryName = (category: string, t: TFunction) => t(`visualizer.schedules.category.${category}`, { defaultValue: category });
export const sortSchedules = (list: SpecSchedule[]) => [...list].sort((a, b) => SCHEDULE_CATEGORIES.indexOf(a.category) - SCHEDULE_CATEGORIES.indexOf(b.category) || a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

/** Le fuseau que toutes partagent ; vide s'il y en a plusieurs ou s'il en manque un. */
export const commonZone = (list: SpecSchedule[]) => (new Set(list.map((s) => s.timeZone)).size === 1 ? list[0].timeZone : "");

/** Modèle d'une nouvelle intégration : ce qui se planifie toujours, l'heure restant à convenir. */
export function standardSchedules(t: TFunction, platform: SpecPlatform = "isc"): SpecSchedule[] {
  const row = (category: string, name: string): SpecSchedule => ({ id: `standard-${category}-${name}`.slice(0, 100), category, name, when: "", timeZone: "", enabled: true, platform: "", ...point("toConfirm", t("specifications.draft.scheduleWhen", { type: categoryName(category, t), name })) });
  if (platform === "saviynt") return [row("DATA", t("specifications.standard.systems.hr")), row("DATA", "Active Directory"), row("UTILITY", t("specifications.draft.rules.standardJob"))];
  return [row("accountAggregation", t("specifications.standard.systems.hr")), row("accountAggregation", "Active Directory"), row("groupAggregation", "Active Directory")];
}

/** Un fuseau que le tenant n'a pas donné reste vide : il se demande, il ne se suppose pas. */
export function schedulesFromTenant(facts: TenantFacts, t: TFunction, lang: string): SpecSchedule[] {
  return sortSchedules(
    facts.schedules.map(({ summary, ended, provisioning: _p, ...s }) => ({
      ...s,
      when: summary ? describeRule(summary, t, lang, Infinity).replace(/^./, (c) => c.toUpperCase()) : "",
      ...(!summary ? point("toConfirm", t("specifications.draft.scheduleUnread", { name: s.name })) : ended ? point("toConfirm", t("specifications.draft.scheduleEnded", { name: s.name })) : point("read")),
    }))
  );
}

/** Lue sur un tenant ou posée par le modèle : une relecture la remplace. Une planification ajoutée à la main reste. */
export const isReplaceable = (s: SpecSchedule) => isReplaceableId(s.id);

/** `partial` : une lecture a échoué, donc une absence ne prouve rien et ce qui avait été lu reste. */
export function mergeSchedules(current: SpecSchedule[], read: SpecSchedule[], partial: boolean): SpecSchedule[] {
  const same = (a: SpecSchedule, b: SpecSchedule) => a.name === b.name && a.when === b.when && a.timeZone === b.timeZone && a.enabled === b.enabled;
  const fresh = read.map((r) => current.find((c) => c.id === r.id && same(c, r)) ?? r);
  return [...fresh, ...current.filter((c) => !read.some((r) => r.id === c.id) && (!isReplaceable(c) || (partial && isReadId(c.id))))];
}

/** « 12 Account aggregation, 3 Workflow », pour la revue d'une lecture. */
export function schedulesFinding(facts: TenantFacts, t: TFunction): [string, string] {
  const counts = [...new Set([...SCHEDULE_CATEGORIES, ...facts.schedules.map((s) => s.category).sort()])].map((c) => [c, facts.schedules.filter((s) => s.category === c)] as const).filter(([, l]) => l.length);
  const off = facts.schedules.filter((s) => !s.enabled).length;
  return ["schedules", [...counts.map(([c, l]) => `${categoryName(c, t)}: ${l.length}`), ...(off ? [t("specifications.schedules.disabledCount", { count: off })] : [])].join(", ") || "0"];
}
