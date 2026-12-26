import type { TFunction } from "i18next";
import { addAfter, link, newStep, removeStep, unlink } from "./flow";
import { isReadId, isReplaceableId } from "./platform";
import { EVENTS, point, type EventKey, type FlowStep, type Lifecycle, type LifecycleEvent, type SpecFlow, type SpecRule, type TenantFacts } from "./types";

/**
 * Règles d'un tenant Saviynt : elles font les événements de cycle de vie. Une règle qui ne dit pas à
 * quel événement elle appartient reste hors des schémas, avec sa question.
 */
type Fact = TenantFacts["rules"][number];

function whenOf(r: Fact, t: TFunction): string {
  const w = (key: string, params?: Record<string, string>) => t(`specifications.draft.lifecycle.when.${key}`, params);
  const conditions = r.conditions.map((c, i) => {
    const value = c.value && w("quote", { value: c.value });
    const op = c.op.replace(/[\s_]/g, "");
    const text = /^isnotnull$/i.test(op) ? w("filled", { base: c.attribute }) : /^isnull$/i.test(op) ? w("empty", { base: c.attribute }) : /^equals?$/i.test(c.op) && c.value ? w("is", { base: c.attribute, value: c.value }) : /^not_?equals?$/i.test(c.op) && c.value ? w("isNot", { base: c.attribute, value }) : [c.attribute, c.op.toLowerCase(), value].filter(Boolean).join(" ");
    return `${c.open ? "(" : ""}${text}${c.close ? ")" : ""}${i === r.conditions.length - 1 ? "" : c.next === "OR" ? ` ${w("or")} ` : ", "}`;
  });
  return [r.trigger, conditions.join("")].filter(Boolean).join("\n");
}

export function rulesFromTenant(facts: TenantFacts, t: TFunction): SpecRule[] {
  const d = (key: string, params?: Record<string, string>) => t(`specifications.draft.rules.${key}`, params);
  return facts.rules.map((r) => ({
    id: r.id.slice(0, 90),
    name: r.name.slice(0, 300) || r.id,
    kind: r.kind,
    event: r.event ?? "",
    when: whenOf(r, t).slice(0, 4_000),
    action: [...r.actions.map((a) => a.text), r.removesAccess && d("removes")].filter(Boolean).join("\n").slice(0, 4_000),
    applications: [...new Set(r.actions.map((a) => a.application).filter(Boolean))],
    enabled: r.enabled,
    platform: [d(r.kind), r.birthright && "birthright: true", r.description].filter(Boolean).join("\n"),
    ...(r.event && r.sure ? point("read") : point("toConfirm", r.event ? t("specifications.draft.lifecycle.belongs", { name: r.name }) : d(r.enabled ? "ask" : "askOff", { name: r.name }))),
  }));
}

export const ruleName = (r: Pick<SpecRule, "name" | "enabled">, t: TFunction) => (r.enabled ? r.name : t("specifications.draft.lifecycle.disabled", { name: r.name }));

const JOB = "provisioning";
const cellId = (id: string) => `${id}-app`;
/** Pose la règle après les autres et avant le travail d'envoi, s'il y en a un. */
function addRule(flow: SpecFlow, r: SpecRule, t: TFunction): SpecFlow {
  if (flow.steps.some((s) => s.id === r.id)) return flow;
  const read = point("read");
  const start = flow.steps.find((s) => s.lane === "source");
  const job = flow.steps.find((s) => s.id === JOB);
  const last = [...flow.steps].filter((s) => s.id !== JOB).sort((a, b) => b.row - a.row)[0];
  // `addAfter` relie à la dernière étape ; une règle part du départ, pas de la règle d'avant.
  const step = newStep(r.id, "platform", 0, { ...read, name: ruleName(r, t), when: r.when, platform: r.platform });
  let next = addAfter(flow, last?.id, step);
  if (last && last.id !== start?.id) next = unlink(next, last.id, r.id);
  if (start) next = link(next, start.id, r.id);
  if (r.applications.length) next = addAfter(next, r.id, newStep(cellId(r.id), "application", 0, { ...read, applications: r.applications, action: r.action }));
  if (job) {
    next = link(next, r.id, JOB);
    if (start) next = unlink(next, start.id, JOB);
  }
  return next;
}
function dropRule(flow: SpecFlow, id: string): SpecFlow {
  if (!flow.steps.some((s) => s.id === id)) return flow;
  const start = flow.steps.find((s) => s.lane === "source");
  const next = removeStep(removeStep(flow, cellId(id)), id);
  return start ? unlink(next, start.id, JOB) : next;
}

/** La règle change d'événement : son étape quitte les autres schémas et entre dans le sien. */
export function moveRule(lifecycle: Lifecycle, r: SpecRule, t: TFunction): Lifecycle {
  return Object.fromEntries(
    EVENTS.map((e) => {
      const event = lifecycle[e];
      if (e === r.event) return [e, { ...event, flow: addRule(event.flow, r, t) }];
      return [e, { ...event, flow: dropRule(event.flow, r.id), typeFlows: Object.fromEntries(Object.entries(event.typeFlows).map(([id, f]) => [id, dropRule(f, r.id)])) }];
    })
  ) as Lifecycle;
}

const EMPTY = (): LifecycleEvent => ({ trigger: "", flow: { steps: [], links: [] }, typeFlows: {} });
/** Rien que les règles, l'import et le travail qui envoie les changements : pas d'étape supposée. */
export function lifecycleFromRules(facts: TenantFacts, rules: SpecRule[], jobWhen: (id: string) => string, t: TFunction): Lifecycle {
  const w = (key: string, params?: Record<string, string>) => t(`specifications.draft.lifecycle.${key}`, params);
  const sources = facts.profiles.map((p) => p.source).join(", ");
  const start = (event: "joiner" | "mover") => (sources ? [newStep("source", "source", 0, { ...point("read"), name: w(`start.${event}`, { sources }) })] : []);
  const job = facts.schedules.find((s) => s.provisioning && s.enabled);
  const of = (event: EventKey, opens: FlowStep[]): LifecycleEvent => {
    const mine = rules.filter((r) => r.event === event);
    if (!mine.length) return EMPTY();
    let flow = mine.reduce<SpecFlow>((f, r) => addRule(f, r, t), { steps: opens, links: [] });
    if (job) {
      flow = addAfter(flow, mine.at(-1)!.id, newStep(JOB, "platform", 0, { ...point("read"), name: t("specifications.draft.rules.job", { name: job.name }), when: jobWhen(job.id) }));
      for (const r of mine) flow = link(flow, r.id, JOB);
    }
    return { trigger: event !== "leaver" && sources ? w(`trigger.${event}`, { sources }) : "", flow, typeFlows: {} };
  };
  const synced = facts.sources.filter((s) => s.sync.length);
  const push = newStep("push", "platform", 0, { ...point("toConfirm", t("specifications.draft.rules.askSync")), name: w("syncStep") });
  const sync = synced.reduce<SpecFlow>((f, s, i) => {
    const step = newStep(`sync-${i}`, "application", i, { ...point("read"), applications: [s.name], action: w("syncAction", { names: s.sync.join(", ") }) });
    return link({ ...f, steps: [...f.steps, step] }, "push", step.id);
  }, { steps: [push], links: [] });
  return { joiner: of("joiner", start("joiner")), mover: of("mover", start("mover")), leaver: of("leaver", start("mover")), sync: synced.length ? { ...EMPTY(), flow: sync } : EMPTY() };
}

/** Une règle inchangée garde l'événement et l'état qu'on lui a donnés. `partial` : voir mergeSchedules. */
export function mergeRules(current: SpecRule[], read: SpecRule[], partial: boolean): SpecRule[] {
  const text = (r: SpecRule) => JSON.stringify([r.name, r.when, r.action, r.applications, r.enabled]);
  const fresh = read.map((r) => {
    const mine = current.find((c) => c.id === r.id);
    if (!mine) return r;
    return text(mine) === text(r) ? { ...mine, platform: r.platform } : { ...r, event: mine.event || r.event };
  });
  return [...fresh, ...current.filter((c) => !read.some((r) => r.id === c.id) && (!isReplaceableId(c.id) || (partial && isReadId(c.id))))];
}
