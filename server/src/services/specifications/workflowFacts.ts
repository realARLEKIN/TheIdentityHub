type Row = Record<string, unknown>;
export type WorkflowEvent = "joiner" | "mover" | "leaver";
export type WorkflowFact = {
  name: string;
  enabled: boolean;
  /** Identifiant de l'événement ISC, ou type de lancement (SCHEDULED, EXTERNAL). */
  trigger: string;
  /** Événements où le montrer ; vide : le tenant ne le rattache à aucun. */
  events: WorkflowEvent[];
  sure: boolean;
  /** Attributs surveillés, et états (noms techniques) qui le lancent. */
  attributes: string[];
  states: string[];
  steps: { name: string; action: string }[];
};

const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const LIFECYCLE = /lifecycle/i;

/** Parcourt les étapes dans l'ordre où elles s'enchaînent, boucles comprises. `gated` : une condition, une attente ou une boucle les précède. */
export function walkSteps(definition: Row, on: (key: string, step: Row, gated: boolean) => void, inside = false) {
  const steps = obj(definition.steps);
  const seen = new Set<string>();
  const visit = (key: string, gated: boolean) => {
    if (!key || seen.has(key) || !(key in steps)) return;
    seen.add(key);
    const s = obj(steps[key]);
    const attributes = obj(s.attributes);
    on(key, s, gated);
    if (attributes.steps) walkSteps(attributes, on, true);
    const after = gated || Array.isArray(s.choiceList) || /sleep|wait/i.test(str(s.actionId));
    for (const c of Array.isArray(s.choiceList) ? s.choiceList : []) visit(str(obj(c).nextStep), true);
    visit(str(s.nextStep), after);
    visit(str(s.defaultStep), after);
  };
  visit(str(definition.start), inside);
  // Une étape que rien n'atteint : on ne sait pas quand elle s'exécute.
  Object.keys(steps).forEach((key) => visit(key, true));
}

/** On ne sort que le nom et l'action d'une étape : ses attributs peuvent porter des jetons et des adresses. */
export function stepsOf(definition: Row): WorkflowFact["steps"] {
  const out: WorkflowFact["steps"] = [];
  walkSteps(definition, (key, s) => {
    if (!/^(success|failure)$/i.test(str(s.type))) out.push({ name: str(s.displayName) || key, action: str(s.actionId) || str(s.type) });
  });
  return out;
}

/** `eventOf` : où se place un état, par nom technique ; `undefined` si le nom n'est pas celui d'un état. */
export function workflowFact(w: Row, eventOf: (state: string) => { technicalName: string; events: ("joiner" | "leaver")[] } | undefined): WorkflowFact {
  const trigger = obj(w.trigger);
  const attributes = obj(trigger.attributes);
  const id = str(attributes.id) || str(trigger.type);
  const filter = str(attributes["filter.$"]);
  const tests = [...filter.matchAll(/([\w.]+)\s*(?:==|=~)\s*\\?["'/]([^"'/\\]*)/g)].map((m) => ({ field: m[1].split(".").pop()!, value: m[2] }));
  const watched = [...new Set([str(attributes.attributeToFilter), ...tests.filter((x) => x.field === "attribute").map((x) => x.value)].filter(Boolean))];
  const fact = { name: str(w.name), enabled: w.enabled === true, trigger: id, attributes: watched, states: [] as string[], steps: stepsOf(obj(w.definition)) };
  const on = (events: WorkflowEvent[], sure: boolean): WorkflowFact => ({ ...fact, events, sure });

  if (id === "idn:identity-created") return on(["joiner"], true);
  if (id === "idn:identity-deleted") return on(["leaver"], true);
  if (!LIFECYCLE.test(id) && id !== "idn:identity-attributes-changed") return on([], false);
  // Un attribut quelconque peut relever de la mobilité ou de la synchronisation : le tenant ne tranche pas.
  if (!LIFECYCLE.test(`${id} ${watched.join(" ")}`)) return on(["mover"], false);
  const states = tests.filter((x) => x.field !== "attribute" && !/old|previous/i.test(x.field)).flatMap((x) => eventOf(x.value) ?? []);
  fact.states = [...new Set(states.map((s) => s.technicalName))];
  return on([...new Set(states.flatMap((s) => s.events))], true);
}
