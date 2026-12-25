import type { TFunction } from "i18next";
import { newStep } from "./flow";
import { EVENTS, point, type EventKey, type FlowStep, type Lane, type Lifecycle, type LifecycleEvent, type SpecFlow, type SpecificationContent, type SpecState, type TenantFacts } from "./types";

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
/**
 * Étapes de la vie d'une identité, dans l'ordre. ISC ne dit pas cet ordre (il rend ses états dans le
 * sien) : on le déduit du nom, en anglais ou en français. Testées de haut en bas : « inactivePrehire »
 * est une préarrivée, et « inactive » n'est pas « active ».
 */
const STAGES: [stage: number, name: RegExp][] = [
  [7, /anonym|delet|purg|erase|supprim|efface/],
  [6, /archiv/],
  [1, /pre.?(hire|start|board|embauche|arriv)|onboard/],
  [0, /anticip|future?\b|upcoming|planned|expected|prevu/],
  [5, /revok|revoq/],
  [3, /\bloa\b|leave.?of|on.?leave|absen|suspend|sabbat|conge/],
  [4, /inacti[vf]|terminat|leaver|depart|disabled|deactivat|desactiv|sorti|offboard/],
  [2, /acti[vf]/],
];
/** Étape d'un état ; un nom inconnu se place d'après ce qu'il fait des comptes, ou entre « absent » et « parti ». */
export function stageOf(s: State): number {
  // « LicenseRevoked » et « license_revoked » se lisent comme des mots séparés, sans accents.
  const label = `${s.technicalName} ${s.name}`.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const named = STAGES.find(([, name]) => name.test(label));
  if (named) return named[0];
  const does = (action: string) => s.actions.some((a) => a.action === action);
  return s.removesAccess || does("DELETE") ? 6 : does("DISABLE") ? 4 : does("ENABLE") ? 2 : 3.5;
}
const byStage = (a: State, b: State) => stageOf(a) - stageOf(b);
/** Événement qui mène à cet état ; une absence n'est ni une arrivée ni un départ. */
export function eventOfState(s: State): "joiner" | "leaver" | null {
  const stage = stageOf(s);
  return stage <= 2 ? "joiner" : stage >= 4 ? "leaver" : null;
}
/** Un changement d'attribut peut servir plusieurs événements : le workflow est rangé, et reste une question. */
const eventOfWorkflow = (trigger: string): EventKey | null =>
  trigger === "idn:identity-created" ? "joiner" : trigger === "idn:identity-deleted" || /lifecycle/.test(trigger) ? "leaver" : trigger === "idn:identity-attributes-changed" ? "mover" : null;

const placedWorkflows = (facts: TenantFacts) => facts.workflows.filter((w) => eventOfWorkflow(w.trigger));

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

export function lifecycleFromTenant(facts: TenantFacts, t: TFunction): Lifecycle {
  const w = (key: string, params?: Record<string, string | number>) => t(`specifications.draft.lifecycle.${key}`, params);
  const everywhere = t("specifications.lifecycle.everyApplication");
  const read = point("read");
  const authoritative = new Set(facts.profiles.map((p) => p.source));
  const targets = facts.sources.filter((s) => !s.file && !authoritative.has(s.name));
  const created = targets.filter((s) => s.creates).map((s) => s.name);
  const step = (event: EventKey, id: string, lane: Lane, extra: Partial<FlowStep> = {}) => standardStep(event, [id, lane, 0], t, extra);

  const addWorkflows = (b: Builder, event: EventKey, from: string) =>
    facts.workflows.forEach((f, i) => {
      if (eventOfWorkflow(f.trigger) === event) b.next(newStep(`workflow-${i}`, "platform", 0, { name: f.name, when: w("workflowWhen"), platform: w("workflowNote", { name: f.name, trigger: f.trigger }), question: w("workflowQuestion", { name: f.name }) }), from);
    });
  /** L'état et ce qu'il fait sur les applications ; rend l'étape de l'état et la première cible. */
  const addState = (b: Builder, s: State, from: string | undefined) => {
    const id = `state-${s.technicalName}`;
    const platform = [w("stateNote", { name: s.technicalName }), s.accessProfiles && w("accessProfiles", { count: s.accessProfiles })].filter(Boolean).join("\n");
    b.next(newStep(id, "platform", 0, { ...read, name: w("setState", { state: s.name }), when: w("whenState", { state: s.name }), platform }), from);
    const row = b.row;
    const cells = s.actions.map((a) => ({ id: `${id}-${a.action.toLowerCase()}`, action: w(`actions.${a.action}`), applications: a.all ? [everywhere] : a.sources }));
    if (s.removesAccess) cells.push({ id: `${id}-access`, action: w("removeAccess"), applications: [everywhere] });
    for (const c of cells) b.add(newStep(c.id, "application", 0, { ...read, action: c.action, applications: c.applications, when: w("whenState", { state: s.name }) }), id, row);
    return { id, target: cells[0]?.id, row };
  };

  const joiner = (states: State[]) => {
    const b = new Builder();
    const hire = b.add(step("joiner", "hire", "source", { ...read, when: w("nextRead") }));
    const create = b.add(step("joiner", "create", "platform", { ...read, when: w("afterRead") }), hire);
    let last = create;
    if (created.length) {
      last = b.next(step("joiner", "accounts", "platform", { ...read, when: w("accountsWhen"), question: "" }), last);
      b.add(step("joiner", "accountsTarget", "application", { ...read, applications: created, action: w("actions.CREATE"), when: w("accountsWhen"), question: "" }), last);
      b.add(step("joiner", "login", "people"), "accountsTarget");
    }
    let failure = false;
    for (const s of states.filter((x) => eventOfState(x) === "joiner")) {
      const placed = addState(b, s, last);
      if (placed.target && !failure) failure = Boolean(b.add(step("joiner", "failure", "people"), placed.target, placed.row));
      last = placed.id;
    }
    if (facts.autoRoles.length) b.next(step("joiner", "basic", "platform", { platform: w("autoRoles", { count: facts.autoRoles.length, names: `${facts.autoRoles.slice(0, 10).join(", ")}${facts.autoRoles.length > 10 ? "…" : ""}` }) }), last);
    addWorkflows(b, "joiner", create);
    return b.flow();
  };

  const leaver = (states: State[]) => {
    const b = new Builder();
    const end = b.add(step("leaver", "end", "source", { ...read, when: w("nextRead") }));
    let last: string | undefined;
    for (const s of states.filter((x) => eventOfState(x) === "leaver")) {
      if (last) last = addState(b, s, last).id;
      else {
        // Le premier état se lit en face de la date de fin.
        const before = new Builder();
        const placed = addState(before, s, undefined);
        b.steps.push(...before.steps);
        b.links.push({ from: end, to: placed.id }, ...before.links);
        b.row = before.row;
        last = placed.id;
        if (placed.target) b.add(step("leaver", "files", "people"), placed.target, 0);
        b.links.push({ from: b.add(step("leaver", "urgent", "source"), undefined, 1), to: placed.id });
      }
    }
    if (last) addWorkflows(b, "leaver", last);
    return b.flow();
  };

  // Le flux commun est celui du profil le plus renseigné ; un profil qui s'en écarte garde le sien.
  const statesOf = (id: string) => (facts.states[id] ?? []).filter((s) => s.enabled).sort(byStage);
  const profiles = facts.profiles.filter((p) => statesOf(p.id).length).sort((a, b) => statesOf(b.id).length - statesOf(a.id).length);
  const perProfile = (event: "joiner" | "leaver", build: (states: State[]) => SpecFlow): LifecycleEvent => {
    const withEvent = profiles.filter((p) => statesOf(p.id).some((s) => eventOfState(s) === event));
    const trigger = w(`trigger.${event}`, { sources: [...authoritative].filter(Boolean).join(", ") });
    if (!withEvent.length) return { ...standardEvent(event, t), trigger };
    const flow = build(statesOf(withEvent[0].id));
    const own = withEvent.slice(1).map((p) => [p.id, build(statesOf(p.id))] as const).filter(([, f]) => JSON.stringify(f) !== JSON.stringify(flow));
    return { trigger, flow, typeFlows: Object.fromEntries(own) };
  };

  const mover = standardEvent("mover", t);
  const m = new Builder();
  m.steps = mover.flow.steps.map((s) => {
    if (s.id === "change") return { ...s, ...read, when: w("nextRead") };
    if (s.id === "recalculate") return { ...s, ...read, when: w("afterRead") };
    if (s.id === "adjustTarget" && created.length) return { ...s, applications: created };
    if (s.id === "adjust" && facts.autoRoles.length) return { ...s, ...read, when: w("afterRead"), platform: w("autoRoles", { count: facts.autoRoles.length, names: facts.autoRoles.slice(0, 10).join(", ") }) };
    return s;
  });
  m.links = mover.flow.links;
  m.row = 2;
  addWorkflows(m, "mover", "recalculate");

  const synced = targets.filter((s) => s.sync.length);
  const sync = standardEvent("sync", t);
  if (synced.length) {
    const b = new Builder();
    const edit = b.add(step("sync", "edit", "source", { ...read, when: w("nextRead") }));
    const recalculate = b.add(step("sync", "recalculate", "platform", { ...read, when: w("afterRead") }), edit);
    const push = b.next(step("sync", "push", "platform", { ...read, question: "" }), recalculate);
    const row = b.row;
    synced.forEach((s, i) => b.add(newStep(`sync-${i}`, "application", 0, { ...read, applications: [s.name], action: w("syncAction", { names: s.sync.join(", ") }), when: w("afterRead") }), push, row));
    b.add(step("sync", "refused", "people"), "sync-0", row);
    sync.flow = b.flow();
  } else if (!facts.failed.includes("isc.attributeSync.get")) {
    sync.flow.steps = sync.flow.steps.map((s) => (s.id === "push" ? { ...s, question: w("noSync") } : s));
  }
  const sources = [...authoritative].filter(Boolean).join(", ");
  return { joiner: perProfile("joiner", joiner), mover: { ...mover, trigger: w("trigger.mover", { sources }), flow: m.flow() }, sync: { ...sync, trigger: w("trigger.sync", { sources }) }, leaver: perProfile("leaver", leaver) };
}

/** Un état par nom technique ; ce qu'il fait est lu, la date qui y mène reste une question. */
export function statesFromTenant(facts: TenantFacts, t: TFunction): SpecState[] {
  const w = (key: string, params?: Record<string, string | number>) => t(`specifications.draft.lifecycle.${key}`, params);
  const access = (s: State) =>
    [...s.actions.map((a) => `${w(`actions.${a.action}`)}: ${a.all ? t("specifications.lifecycle.everyApplication") : a.sources.join(", ")}`), s.accessProfiles ? w("accessProfiles", { count: s.accessProfiles }) : "", s.removesAccess ? w("removeAccess") : ""].filter(Boolean).join("\n") || w("noAction");
  const found = new Map<string, { state: State; access: Map<string, string[]> }>();
  for (const p of facts.profiles) {
    for (const s of (facts.states[p.id] ?? []).filter((x) => x.enabled)) {
      const row = found.get(s.technicalName) ?? { state: s, access: new Map() };
      row.access.set(access(s), [...(row.access.get(access(s)) ?? []), p.name]);
      found.set(s.technicalName, row);
    }
  }
  return [...found].sort(([, a], [, b]) => byStage(a.state, b.state)).map(([id, { state, access: by }]) => ({
    id,
    name: state.name,
    from: "",
    access: by.size === 1 ? [...by.keys()][0] : [...by].map(([text, names]) => `${names.join(", ")}: ${text}`).join("\n"),
    platform: state.technicalName,
    ...point("toConfirm", w("stateFrom", { state: state.name })),
  }));
}

/* ─── Relecture d'un tenant dans une spécification existante ─── */

export type Reading = Pick<SpecificationContent, "identityModel" | "lifecycle">;
export type ReadingPart = "states" | "sources" | EventKey;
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
/** Remplace les parties choisies, et rien d'autre. Les attributs de source ne remplissent que les vides. */
export function applyReading<C extends Reading>(content: C, read: Reading, parts: ReadingPart[]): C {
  const map = typeMap(content, read);
  const lifecycle = { ...content.lifecycle };
  for (const e of EVENTS) {
    if (parts.includes(e)) lifecycle[e] = { ...read.lifecycle[e], typeFlows: Object.fromEntries(Object.entries(read.lifecycle[e].typeFlows).flatMap(([id, f]) => (map.has(id) ? [[map.get(id)!, f]] : []))) };
  }
  const attributes = !parts.includes("sources")
    ? content.identityModel.attributes
    : content.identityModel.attributes.map((a) => {
        const found = read.identityModel.attributes.find((x) => x.id === a.id) ?? read.identityModel.attributes.find((x) => same(x.name, a.name));
        const filled = Object.entries(found?.sources ?? {}).flatMap(([id, v]) => (map.has(id) && v && !a.sources[map.get(id)!] ? [[map.get(id)!, v]] : []));
        return filled.length ? { ...a, sources: { ...a.sources, ...Object.fromEntries(filled) } } : a;
      });
  return { ...content, lifecycle, identityModel: { ...content.identityModel, attributes, states: parts.includes("states") ? read.identityModel.states : content.identityModel.states } };
}

/** Un nombre et ses premiers noms, pour la revue d'une lecture. */
export const names = (list: string[]) => (list.length ? `${list.length}: ${list.slice(0, 6).join(", ")}${list.length > 6 ? "…" : ""}` : "0");

/** Ce qui a été trouvé pour les événements de cycle de vie, commun à la création et à la relecture. */
export function lifecycleFindings(facts: TenantFacts): [string, string][] {
  const states = new Set(Object.values(facts.states).flatMap((list) => list.filter((s) => s.enabled).map((s) => s.name)));
  return [
    ["states", names([...states])],
    ["policies", names(facts.sources.filter((s) => s.creates).map((s) => s.name))],
    ["sync", names(facts.sources.filter((s) => s.sync.length).map((s) => s.name))],
    ["roles", names(facts.autoRoles)],
    ["workflows", names(placedWorkflows(facts).map((w) => w.name))],
  ];
}
