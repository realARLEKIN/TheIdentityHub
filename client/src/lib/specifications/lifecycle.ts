import { mergeAccess } from "./access";
import { mergeBranding } from "./branding";
import type { TFunction } from "i18next";
import { newStep } from "./flow";
import { EVENTS, point, type EventKey, type FlowStep, type Lane, type Lifecycle, type LifecycleEvent, type SpecFlow, type SpecificationContent, type SpecState, type StateCondition, type TenantFacts } from "./types";
import { mergeContracts } from "./contracts";
import { names } from "./names";
import { mergeNotifications } from "./notifications";
import { mergeProcesses } from "./processes";
import { mergeCertifications, mergeReporting } from "./reviews";
import { mergeRules, moveRule } from "./rules";
import { mergeSchedules } from "./schedules";

/** Événements de cycle de vie proposés, dans la langue du document : modèle standard ou lecture d'un tenant. */

type Row = [id: string, lane: Lane, row: number];
const STANDARD: Record<EventKey, { steps: Row[]; links: string }> = {
  joiner: {
    steps: [["hire", "source", 0], ["create", "platform", 0], ["accounts", "platform", 1], ["accountsTarget", "application", 1], ["login", "people", 1], ["active", "platform", 2], ["activeTarget", "application", 2], ["failure", "people", 2], ["basic", "platform", 3], ["basicTarget", "application", 3]],
    links: "hire>create create>accounts accounts>accountsTarget accountsTarget>login accounts>active active>activeTarget activeTarget>failure active>basic basic>basicTarget",
  },
  mover: {
    steps: [["change", "source", 0], ["recalculate", "platform", 0], ["adjust", "platform", 1], ["adjustTarget", "application", 1], ["review", "people", 1], ["remove", "application", 2]],
    links: "change>recalculate recalculate>adjust adjust>adjustTarget adjustTarget>review review>remove",
  },
  sync: {
    steps: [["edit", "source", 0], ["recalculate", "platform", 0], ["push", "platform", 1], ["pushTarget", "application", 1], ["refused", "people", 1]],
    links: "edit>recalculate recalculate>push push>pushTarget pushTarget>refused",
  },
  leaver: {
    steps: [["end", "source", 0], ["inactive", "platform", 0], ["urgent", "source", 1], ["disable", "platform", 1], ["disableTarget", "application", 1], ["files", "people", 1], ["access", "platform", 2], ["accessTarget", "application", 2], ["delete", "platform", 3], ["deleteTarget", "application", 3]],
    links: "end>inactive inactive>disable urgent>disable disable>disableTarget disableTarget>files disable>access access>accessTarget access>delete delete>deleteTarget",
  },
};
/** Étapes standard qui touchent tout le parc, pas seulement l'annuaire. */
const EVERYWHERE = new Set(["remove", "accessTarget"]);
const linksOf = (list: string) => list.split(" ").map((l) => ({ from: l.split(">")[0], to: l.split(">")[1] }));

const std = (event: EventKey, id: string, t: TFunction) => (field: string) => t(`specifications.standard.lifecycle.${event}.${id}.${field}`, { defaultValue: "" });
function standardStep(event: EventKey, [id, lane, row]: Row, t: TFunction, extra: Partial<FlowStep> = {}): FlowStep {
  const s = std(event, id, t);
  const applications = lane === "application" ? [EVERYWHERE.has(id) ? t("specifications.lifecycle.everyApplication") : "Active Directory"] : [];
  return newStep(id, lane, row, { name: s("name"), action: s("action"), when: s("when"), condition: s("condition"), message: s("message"), platform: s("platform"), question: s("question"), applications, ...extra });
}

export function standardEvent(event: EventKey, t: TFunction): LifecycleEvent {
  const { steps, links } = STANDARD[event];
  return { trigger: t(`specifications.standard.lifecycle.${event}.trigger`), flow: { steps: steps.map((s) => standardStep(event, s, t)), links: linksOf(links) }, typeFlows: {} };
}
const each = (make: (event: EventKey) => LifecycleEvent) => Object.fromEntries(EVENTS.map((e) => [e, make(e)])) as Lifecycle;
export const standardLifecycle = (t: TFunction): Lifecycle => each((e) => standardEvent(e, t));

export const standardStates = (t: TFunction): SpecState[] =>
  ["prehire", "active", "onLeave", "inactive", "archived"].map((id) => {
    const s = (field: string) => t(`specifications.standard.states.${id}.${field}`, { defaultValue: "" });
    return { id, name: s("name"), from: s("from"), access: s("access"), platform: id, ...point("toConfirm", s("question")) };
  });

/* ─── Lecture d'un tenant ISC ─── */

type State = TenantFacts["states"][string][number];

/** Les conditions qui mènent à un état, en une phrase par façon d'y arriver ; vide si le tenant ne le dit pas. */
export function whenText(when: State["when"], t: TFunction): string {
  const c = (key: string, params?: Record<string, string | number>) => t(`specifications.draft.lifecycle.when.${key}`, params);
  const path = (list: StateCondition[]) => {
    // La dernière date atteinte situe l'état : elle et sa fin se lisent d'abord.
    const latest = list.filter((x) => x.kind === "date" && x.op === "from").at(-1)?.base;
    const dates = [true, false].flatMap((first) => ["from", "before"].flatMap((op) =>
      list.flatMap((x) => {
        if (x.kind !== "date" || x.op !== op || (x.base === latest) !== first) return [];
        const date = x.n ? c(x.n < 0 ? "earlier" : "later", { delay: c(`units.${x.unit}`, { count: Math.abs(x.n) }), base: x.base }) : x.base;
        return c(op === "before" && x.n ? "until" : op, { date });
      })
    ));
    const values = [...new Set(list.map((x) => x.base))].flatMap((base) => {
      const mine = list.filter((x) => x.base === base);
      return mine.flatMap((x, i) => {
        if (x.kind !== "value") return [];
        if (x.op === "is") return x.value ? c("is", { base, value: x.value }) : c("empty", { base });
        // « renseigné » va de soi quand une autre condition s'appuie déjà sur l'attribut.
        if (!x.value) return mine.length > 1 ? [] : c("filled", { base });
        const others = mine.flatMap((y) => (y.kind === "value" && y.value ? [y.value] : []));
        return mine.findIndex((y) => y.kind === "value" && y.value) === i ? c("isNot", { base, value: others.map((value) => c("quote", { value })).join(", ") }) : [];
      });
    });
    return [...dates, ...values].join(", ") || c("always");
  };
  const all = (when ?? []).map(path).join(`\n${c("or")} `);
  return all && all[0].toUpperCase() + all.slice(1);
}
const enabled = (facts: TenantFacts, profile: string) => (facts.states[profile] ?? []).filter((s) => s.enabled);
/** Un workflow inactif se voit partout où il est cité. */
const workflowName = (w: TenantFacts["workflows"][number], t: TFunction) => (w.enabled ? w.name : t("specifications.draft.lifecycle.disabled", { name: w.name }));

/** Pose les étapes l'une après l'autre : une case déjà prise ouvre le rang suivant. */
class Builder {
  steps: FlowStep[] = [];
  links: SpecFlow["links"] = [];
  row = 0;
  add(step: FlowStep, from?: string, row = this.row) {
    let at = row;
    while (this.steps.some((s) => s.lane === step.lane && s.row === at)) at++;
    this.steps.push({ ...step, row: at });
    if (from) this.links.push({ from, to: step.id });
    this.row = Math.max(this.row, at);
    return step.id;
  }
  /** Étape de la plateforme : toujours sur un nouveau rang. */
  next(step: FlowStep, from?: string) {
    return this.add(step, from, this.steps.length ? this.row + 1 : 0);
  }
  flow = (): SpecFlow => ({ steps: this.steps, links: this.links });
}

/**
 * Rien que ce que le tenant contient : pas d'étape type, pas de tâche supposée. Un événement dont il
 * ne dit rien reste vide ; ce qu'il contient sans dire à quel événement le rattacher est une question.
 */
export function lifecycleFromTenant(facts: TenantFacts, t: TFunction): Lifecycle {
  const w = (key: string, params?: Record<string, string | number>) => t(`specifications.draft.lifecycle.${key}`, params);
  const everywhere = t("specifications.lifecycle.everyApplication");
  const read = point("read");
  const authoritative = [...new Set(facts.profiles.map((p) => p.source))].filter(Boolean);
  const sources = authoritative.join(", ");
  const targets = facts.sources.filter((s) => !s.file && !authoritative.includes(s.name));
  const created = targets.filter((s) => s.creates).map((s) => s.name);
  const stateNames = new Map(Object.values(facts.states).flat().map((s) => [s.technicalName, s.name]));
  const start = (b: Builder, event: "joiner" | "mover" | "sync") => b.add(newStep("source", "source", 0, { ...read, name: w(`start.${event}`, { sources }) }));

  const addRoles = (b: Builder, from: string) =>
    facts.autoRoles.length && b.next(newStep("roles", "platform", 0, { ...read, name: w("rolesStep"), platform: w("autoRoles", { count: facts.autoRoles.length, names: facts.autoRoles.join(", ") }) }), from);
  const addWorkflows = (b: Builder, event: EventKey, from: string | undefined) =>
    facts.workflows.forEach((f, i) => {
      if (!f.events.includes(event)) return;
      // Lancé par un état : il suit cet état, et ne concerne pas un flux qui ne le contient pas.
      const states = f.states.filter((s) => b.steps.some((x) => x.id === `state-${s}`));
      if (f.states.length && !states.length) return;
      const when = states.length ? w("whenState", { state: states.map((s) => stateNames.get(s) ?? s).join(", ") }) : f.attributes.length ? w("whenAttribute", { names: f.attributes.join(", ") }) : w("workflowWhen", { trigger: f.trigger });
      const platform = [w("workflowNote", { name: f.name, trigger: f.trigger }), ...f.steps.map((s, n) => `${n + 1}. ${s.name}${s.action ? ` (${s.action})` : ""}`)].join("\n");
      b.next(newStep(`workflow-${i}`, "platform", 0, { ...(f.sure ? read : point("toConfirm", w("belongs", { name: f.name }))), name: workflowName(f, t), when, platform }), states.length ? `state-${states[0]}` : from);
    });
  /** L'état, ce qui y mène et ce qu'il fait sur les applications. */
  const addState = (b: Builder, s: State, from: string | undefined) => {
    const id = `state-${s.technicalName}`;
    const platform = [w("stateNote", { name: s.technicalName }), s.accessProfiles && w("accessProfiles", { count: s.accessProfiles })].filter(Boolean).join("\n");
    const status = !s.sure ? point("toConfirm", w("belongs", { name: s.name })) : s.when?.length ? read : point("toConfirm", w(s.when ? "neverSet" : "stateFrom", { state: s.name }));
    b.next(newStep(id, "platform", 0, { ...status, name: w("setState", { state: s.name }), when: whenText(s.when, t), platform }), from);
    const row = b.row;
    const cells = s.actions.map((a) => ({ id: `${id}-${a.action.toLowerCase()}`, action: w(`actions.${a.action}`), applications: a.all ? [everywhere] : a.sources }));
    if (s.removesAccess) cells.push({ id: `${id}-access`, action: w("removeAccess"), applications: [everywhere] });
    for (const c of cells) b.add(newStep(c.id, "application", 0, { ...read, action: c.action, applications: c.applications, when: w("whenState", { state: s.name }) }), id, row);
    return id;
  };

  const joiner = (states: State[]) => {
    const b = new Builder();
    const from = start(b, "joiner");
    states.filter((s) => s.event === "joiner").reduce((last, s) => addState(b, s, last), from);
    if (created.length) b.add(newStep("accounts", "application", 0, { ...point("toConfirm", w("accountsQuestion")), applications: created, action: w("actions.CREATE"), when: w("accountsWhen") }), b.next(newStep("policies", "platform", 0, { ...read, name: w("policiesStep") }), from), b.row);
    addRoles(b, from);
    addWorkflows(b, "joiner", from);
    return b.flow();
  };
  const leaver = (states: State[]) => {
    const b = new Builder();
    const last = states.filter((s) => s.event === "leaver").reduce<string | undefined>((from, s) => addState(b, s, from), undefined);
    addWorkflows(b, "leaver", last);
    return b.flow();
  };
  const mover = () => {
    const b = new Builder();
    const from = start(b, "mover");
    addRoles(b, from);
    addWorkflows(b, "mover", from);
    return b.flow();
  };
  const sync = () => {
    const b = new Builder();
    const push = b.add(newStep("push", "platform", 0, { ...read, name: w("syncStep") }), start(b, "sync"));
    targets.filter((s) => s.sync.length).forEach((s, i) => b.add(newStep(`sync-${i}`, "application", 0, { ...read, applications: [s.name], action: w("syncAction", { names: s.sync.join(", ") }), when: "" }), push, 0));
    return targets.some((s) => s.sync.length) ? b.flow() : { steps: [], links: [] };
  };

  /** Un point de départ seul ne décrit rien. */
  const event = (key: EventKey, flow: SpecFlow, typeFlows: LifecycleEvent["typeFlows"] = {}, trigger = w(`trigger.${key}`, { sources })): LifecycleEvent =>
    flow.steps.some((s) => s.lane !== "source") ? { trigger, flow, typeFlows } : { trigger: "", flow: { steps: [], links: [] }, typeFlows };
  // Le flux commun est celui du profil le plus renseigné ; un profil qui s'en écarte garde le sien.
  const perProfile = (key: "joiner" | "leaver", build: (states: State[]) => SpecFlow): LifecycleEvent => {
    const count = (id: string) => enabled(facts, id).filter((s) => s.event === key).length;
    const [first, ...others] = facts.profiles.filter((p) => count(p.id)).sort((a, b) => count(b.id) - count(a.id));
    const states = first ? enabled(facts, first.id) : [];
    const flow = build(states);
    const own = others.map((p) => [p.id, build(enabled(facts, p.id))] as const).filter(([, f]) => JSON.stringify(f) !== JSON.stringify(flow));
    return event(key, flow, Object.fromEntries(own), key === "leaver" ? whenText(states.find((s) => s.event === "leaver")?.when ?? null, t) : undefined);
  };
  return { joiner: perProfile("joiner", joiner), mover: event("mover", mover()), sync: event("sync", sync()), leaver: perProfile("leaver", leaver) };
}

/** Un état par nom technique : ce qui y mène et ce qu'il fait, par profil quand ils diffèrent. */
export function statesFromTenant(facts: TenantFacts, t: TFunction): SpecState[] {
  const w = (key: string, params?: Record<string, string | number>) => t(`specifications.draft.lifecycle.${key}`, params);
  const access = (s: State) =>
    [...s.actions.map((a) => `${w(`actions.${a.action}`)}: ${a.all ? t("specifications.lifecycle.everyApplication") : a.sources.join(", ")}`), s.accessProfiles ? w("accessProfiles", { count: s.accessProfiles }) : "", s.removesAccess ? w("removeAccess") : ""].filter(Boolean).join("\n") || w("noAction");
  const found = new Map<string, { profile: string; state: State }[]>();
  const order: string[] = [];
  for (const p of facts.profiles) {
    enabled(facts, p.id).forEach((state, i, list) => {
      const id = state.technicalName;
      // Un état propre à un profil se range après celui qui le précède chez lui.
      if (!found.has(id)) order.splice(i ? order.indexOf(list[i - 1].technicalName) + 1 : 0, 0, id);
      found.set(id, [...(found.get(id) ?? []), { profile: p.name, state }]);
    });
  }
  return order.map((id) => {
    const rows = found.get(id)!;
    const perProfile = (text: (s: State) => string) => {
      const by = new Map<string, string[]>();
      for (const { profile, state } of rows) by.set(text(state), [...(by.get(text(state)) ?? []), profile]);
      return by.size === 1 ? [...by.keys()][0] : [...by].flatMap(([value, names]) => (value ? [`${names.join(", ")}: ${value}`] : [])).join("\n");
    };
    const { name } = rows[0].state;
    const unread = rows.some((r) => !r.state.when);
    return {
      id,
      name,
      from: perProfile((s) => whenText(s.when, t)),
      access: perProfile(access),
      platform: id,
      ...(unread ? point("toConfirm", w("stateFrom", { state: name })) : rows.some((r) => !r.state.when!.length) ? point("toConfirm", w("neverSet", { state: name })) : point("read")),
    };
  });
}

/* ─── Relecture d'un tenant dans une spécification existante ─── */

export type Reading = Pick<SpecificationContent, "identityModel" | "lifecycle" | "rules" | "schedules" | "contracts" | "notifications" | "processes" | "access" | "branding" | "certifications" | "reporting">;
export type ReadingPart = "states" | "sources" | "contracts" | "access" | "branding" | "certifications" | "reporting" | "schedules" | "notifications" | "processes" | EventKey;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Types d'identité de la spécification qui correspondent à ceux lus, par identifiant ou par nom. */
function typeMap(content: Reading, read: Reading): Map<string, string> {
  return new Map(read.identityModel.types.flatMap((x) => {
    const mine = content.identityModel.types.find((y) => y.id === x.id) ?? content.identityModel.types.find((y) => same(y.name, x.name));
    return mine ? [[x.id, mine.id] as const] : [];
  }));
}
/** Profils lus avec un flux propre, sans type d'identité à qui le donner. */
export const unmatchedTypes = (content: Reading, read: Reading): string[] => {
  const map = typeMap(content, read);
  return read.identityModel.types.filter((x) => !map.has(x.id) && EVENTS.some((e) => read.lifecycle[e].typeFlows[x.id])).map((x) => x.name);
};
/** Remplace les parties choisies, et rien d'autre. Les attributs de source ne remplissent que les vides. `partial` : des planifications n'ont pas pu être lues ; `partialNotifications` et `partialProcesses` : de même pour les notifications et les processus. */
export function applyReading<C extends Reading>(content: C, read: Reading, parts: ReadingPart[], partial = false, partialNotifications = false, partialProcesses = false, t?: TFunction): C {
  const map = typeMap(content, read);
  let lifecycle = { ...content.lifecycle };
  for (const e of EVENTS) {
    if (parts.includes(e)) lifecycle[e] = { ...read.lifecycle[e], typeFlows: Object.fromEntries(Object.entries(read.lifecycle[e].typeFlows).flatMap(([id, f]) => (map.has(id) ? [[map.get(id)!, f]] : []))) };
  }
  // Les règles suivent les événements relus ; celle qu'on a déplacée à la main reste où on l'a mise.
  const rules = read.rules.length && EVENTS.some((e) => parts.includes(e)) ? mergeRules(content.rules, read.rules, partial) : content.rules;
  if (t && rules !== content.rules) for (const r of rules) if (r.event !== (read.rules.find((x) => x.id === r.id)?.event ?? r.event)) lifecycle = moveRule(lifecycle, r, t);
  const attributes = !parts.includes("sources")
    ? content.identityModel.attributes
    : content.identityModel.attributes.map((a) => {
        const found = read.identityModel.attributes.find((x) => x.id === a.id) ?? read.identityModel.attributes.find((x) => same(x.name, a.name));
        const filled = Object.entries(found?.sources ?? {}).flatMap(([id, v]) => (map.has(id) && v && !a.sources[map.get(id)!] ? [[map.get(id)!, v]] : []));
        return filled.length ? { ...a, sources: { ...a.sources, ...Object.fromEntries(filled) } } : a;
      });
  const schedules = parts.includes("schedules") ? mergeSchedules(content.schedules, read.schedules, partial) : content.schedules;
  const contracts = parts.includes("contracts") ? mergeContracts(content.contracts, read.contracts, partial) : content.contracts;
  const notifications = parts.includes("notifications") ? mergeNotifications(content.notifications, read.notifications, partialNotifications) : content.notifications;
  const access = parts.includes("access") ? mergeAccess(content.access, read.access) : content.access;
  const branding = parts.includes("branding") ? mergeBranding(content.branding, read.branding) : content.branding;
  const certifications = parts.includes("certifications") ? mergeCertifications(content.certifications, read.certifications) : content.certifications;
  const reporting = parts.includes("reporting") ? mergeReporting(content.reporting, read.reporting) : content.reporting;
  const processes = parts.includes("processes") ? mergeProcesses(content.processes, read.processes, partialProcesses) : content.processes;
  return { ...content, lifecycle, rules, contracts, access, branding, certifications, reporting, notifications, processes, schedules, identityModel: { ...content.identityModel, attributes, states: parts.includes("states") ? read.identityModel.states : content.identityModel.states } };
}

/** Ce qui a été trouvé pour les événements de cycle de vie, commun à la création et à la relecture. */
export function lifecycleFindings(facts: TenantFacts, t: TFunction): [string, string][] {
  if (facts.platform === "saviynt") {
    const list = (placed: boolean) => facts.rules.filter((r) => Boolean(r.event) === placed).map((r) => (r.enabled ? r.name : t("specifications.draft.lifecycle.disabled", { name: r.name })));
    return [["policies", names(facts.sources.filter((s) => s.creates).map((s) => s.name))], ["sync", names(facts.sources.filter((s) => s.sync.length).map((s) => s.name))], ["workflows", names(list(true))], ...(list(false).length ? [["unplaced", `${list(false).length}: ${list(false).join(", ")}`] as [string, string]] : [])];
  }
  const states = facts.profiles.flatMap((p) => enabled(facts, p.id));
  const processes = new Set([...facts.processes.workflows, ...facts.processes.request.workflows].map((p) => facts.workflows[p.workflow]));
  // Ce qui n'entre dans aucun événement ni processus est nommé en entier : rien ne disparaît sans être dit.
  const left = [...new Set([...states.filter((s) => !s.event).map((s) => s.name), ...facts.workflows.filter((w) => !w.events.length && !processes.has(w)).map((w) => `${workflowName(w, t)} [${w.trigger}]`)])];
  return [
    ["states", names([...new Set(states.map((s) => s.name))])],
    ["policies", names(facts.sources.filter((s) => s.creates).map((s) => s.name))],
    ["sync", names(facts.sources.filter((s) => s.sync.length).map((s) => s.name))],
    ["roles", names(facts.autoRoles)],
    ["workflows", names(facts.workflows.filter((w) => w.events.length).map((w) => workflowName(w, t)))],
    ...(left.length ? [["unplaced", `${left.length}: ${left.join(", ")}`] as [string, string]] : []),
  ];
}

export const contractsFinding = (facts: TenantFacts, t: TFunction): [string, string] => {
  const requests = facts.contracts.reduce((n, c) => n + c.requests.length, 0);
  return ["contracts", names(facts.contracts.map((c) => c.name)) + (requests ? ` (${t("specifications.contracts.requestCount", { count: requests })})` : "")];
};
