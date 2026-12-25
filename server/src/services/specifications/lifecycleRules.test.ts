import { test } from "node:test";
import assert from "node:assert/strict";
import { placeStates, readLifecycleTransform, type Condition } from "./lifecycleRules";
import { workflowFact } from "./workflowFacts";

const hr = (attributeName: string) => ({ type: "accountAttribute", attributes: { sourceName: "HR", attributeName } });
const compare = (firstDate: unknown, operator: string, secondDate: unknown, positiveCondition: unknown, negativeCondition: unknown) => ({ type: "dateCompare", attributes: { firstDate, operator, secondDate, positiveCondition, negativeCondition } });
const math = (expression: string, input?: unknown) => ({ type: "dateMath", attributes: { expression, ...(input ? { input } : {}) } });
const orNever = (value: unknown) => ({ type: "firstValid", attributes: { values: [value, "2999-12-31T00:00:00.000Z"] } });
const velocity = (value: string, vars: Record<string, unknown>) => ({ type: "static", attributes: { ...vars, value } });
const refs = (transforms: Record<string, unknown> = {}) => ({ transforms: new Map(Object.entries(transforms)) as never, sourceNames: new Map(), labels: new Map() });
const say = (c: Condition) => (c.kind === "date" ? `${c.op} ${c.base}${c.n ? ` ${c.n}${c.unit}` : ""}` : `${c.base} ${c.op} "${c.value}"`);
const read = (def: unknown, states: string[], transforms = {}) => {
  const r = readLifecycleTransform(def, states, refs(transforms));
  return r && { when: Object.fromEntries([...r.when].map(([s, list]) => [s, list.map((p) => p.map(say).sort().join(" & "))])), unknown: r.unknown };
};
const place = (def: unknown, states: { name: string; actions?: string[]; priority?: number; identityState?: string }[]) => {
  const r = readLifecycleTransform(def, states.map((s) => s.name), refs());
  return placeStates(states.map((s) => ({ technicalName: s.name, when: r && (r.when.get(s.name) ?? []), identityState: s.identityState ?? "", priority: s.priority ?? null, actions: (s.actions ?? []).map((action) => ({ action })) }))).map((s) => `${s.technicalName} ${s.event ?? "-"}${s.sure ? "" : "?"}`);
};

const SEVEN = ["Pre Hire", "Anticipated", "Archived", "License Revoked", "Terminated", "Active", "Anonymized"];
/** Le transform type d'un client : des drapeaux calculés, puis un script qui les départage. */
const SCRIPT = velocity(
  `## order matters
#if($early == "true")Anticipated#elseif($started == "false")Pre Hire
#elseif($status == 'T' || $ended == "true")
  #if($d30 == "false")Terminated#elseif($d90 == "false")License Revoked#{elseif}($y1 == "false")Archived#{else}Anonymized#end
#{else}Active#end`,
  {
    status: hr("STATUS"),
    early: compare("now", "LT", math("-14d", hr("start")), "true", "false"),
    started: compare("now", "GTE", hr("start"), "true", "false"),
    ended: compare(orNever(hr("end")), "LT", "now", "true", "false"),
    d30: compare(math("now-30d"), "GTE", orNever(hr("end")), "true", "false"),
    d90: compare("now", "GTE", math("+90d", orNever(hr("end"))), "true", "false"),
    y1: compare("now", "GTE", math("+365d", orNever(hr("end"))), "true", "false"),
  }
);

test("a script on dates gives what leads to each state, and their order", () => {
  const { when, unknown } = read(SCRIPT, SEVEN)!;
  assert.deepEqual(unknown, []);
  assert.deepEqual(when.Anticipated, ["before HR: start -14d"]);
  assert.deepEqual(when["Pre Hire"], ["before HR: start & from HR: start -14d"]);
  assert.ok(when.Active.every((p) => p.includes('HR: STATUS isNot "T"') && p.includes("from HR: start")), when.Active.join("\n"));
  assert.ok(when["License Revoked"].some((p) => p.includes("from HR: end 30d") && p.includes("before HR: end 90d")));
  const states = SEVEN.map((name) => ({ name, actions: name === "Active" ? ["ENABLE"] : ["DISABLE"] }));
  const expected = ["Anticipated joiner", "Pre Hire joiner", "Active joiner", "Terminated leaver", "License Revoked leaver", "Archived leaver", "Anonymized leaver"];
  assert.deepEqual(place(SCRIPT, states), expected);
  assert.deepEqual(place(SCRIPT, [...states].reverse()), expected);
});

test("nested comparisons, lookups, references and copies are read", () => {
  assert.deepEqual(read({ type: "reference", attributes: { id: "LCS" } }, ["active", "inactive"], { LCS: compare(hr("end"), "gt", "now", "active", "inactive") })!.when, { active: ["before HR: end"], inactive: ["from HR: end"] });
  const lookup = { type: "lookup", attributes: { input: hr("STATUS"), table: { A: "active", L: "leave", X: "gone", default: "inactive" } } };
  assert.deepEqual(read(lookup, ["active", "leave", "inactive"]), { when: { active: ['HR: STATUS is "A"'], leave: ['HR: STATUS is "L"'], inactive: ['HR: STATUS isNot "A" & HR: STATUS isNot "L" & HR: STATUS isNot "X"'] }, unknown: ["gone"] });
  // Une correspondance de profil porte son entrée à côté de la référence.
  assert.deepEqual(read({ type: "reference", attributes: { id: "LCS", sourceName: "HR", attributeName: "STATUS" } }, ["active"], { LCS: { type: "lookup", attributes: { table: { A: "active" } } } })!.when, { active: ['HR: STATUS is "A"'] });
  assert.deepEqual(read(hr("LCS"), ["active", "inactive"])!.when, { active: ['HR: LCS is "active"'], inactive: ['HR: LCS is "inactive"'] });
  assert.deepEqual(read({ type: "conditional", attributes: { s: hr("STATUS"), expression: "$s eq T", positiveCondition: "inactive", negativeCondition: "active" } }, ["active", "inactive"])!.when, { inactive: ['HR: STATUS is "T"'], active: ['HR: STATUS isNot "T"'] });
  assert.deepEqual(read(velocity("#set($r = 'active')#if($s == '' || !($s != 'T'))#set($r = \"inactive\")#end$r", { s: hr("STATUS") }), ["active", "inactive"])!.when, { inactive: ['HR: STATUS is ""', 'HR: STATUS is "T"'], active: ['HR: STATUS isNot "" & HR: STATUS isNot "T"'] });
});

test("what is not read with certainty is not read at all", () => {
  const states = ["active", "inactive"];
  for (const def of [
    { type: "rule", attributes: { name: "LCS" } },
    compare("now", "lt", { type: "rule", attributes: { name: "End" } }, "active", "inactive"),
    compare(hr("start"), "lt", hr("end"), "active", "inactive"),
    velocity("#if($flag)active#{else}inactive#end", { flag: "true" }),
    velocity("#if($s.contains('T'))inactive#{else}active#end", { s: hr("STATUS") }),
    velocity("#foreach($x in $s)active#end", { s: hr("STATUS") }),
    velocity("#if($s == 'T')inactive", { s: hr("STATUS") }),
    velocity("$missing", {}),
    { type: "replace", attributes: { input: hr("STATUS"), regex: "x", replacement: "y" } },
    { type: "reference", attributes: { id: "gone" } },
  ]) assert.equal(read(def, states), null, JSON.stringify(def));
  const loop = { type: "reference", attributes: { id: "loop" } };
  assert.equal(read(loop, states, { loop }), null);
});

test("without dates, the tenant's own order is used and stays a question; names never count", () => {
  const list = [{ name: "gone", priority: 30, actions: ["DISABLE"] }, { name: "on", priority: 20, actions: ["ENABLE"] }, { name: "soon", priority: 10 }];
  assert.deepEqual(place({ type: "rule" }, list), ["soon joiner?", "on joiner", "gone leaver?"]);
  assert.deepEqual(place({ type: "rule" }, [{ name: "Terminated", actions: ["DISABLE"] }, { name: "Working", identityState: "ACTIVE" }]), ["Terminated -?", "Working joiner"]);
  assert.deepEqual(place({ type: "rule" }, [{ name: "Terminated" }, { name: "Pre Hire" }]), ["Terminated -?", "Pre Hire -?"]);
});

test("workflows: disabled ones too, placed by their trigger, steps without their settings", () => {
  const eventOf = (s: string) => ({ inactive: { technicalName: "inactive", events: ["leaver" as const] }, active: { technicalName: "active", events: ["joiner" as const] } })[s];
  const make = (attributes: object, extra = {}) => workflowFact({ name: "W", enabled: false, trigger: { type: "EVENT", attributes }, ...extra }, eventOf);
  const placed = (attributes: object) => { const w = make(attributes); return [w.events, w.sure, w.states, w.attributes]; };
  const changed = "idn:identity-attributes-changed";
  assert.deepEqual(placed({ id: "idn:identity-created" }), [["joiner"], true, [], []]);
  assert.deepEqual(placed({ id: changed, "filter.$": "$.changes[?(@.attribute == \"cloudLifecycleState\" && @.oldValue == 'active' && @.newValue == 'inactive')]" }), [["leaver"], true, ["inactive"], ["cloudLifecycleState"]]);
  assert.deepEqual(placed({ id: changed, "filter.$": '$.changes[?(@.attribute == "cloudLifecycleState")]' }), [[], true, [], ["cloudLifecycleState"]]);
  assert.deepEqual(placed({ id: changed, "filter.$": '$.changes[?(@.attribute == "manager")]' }), [["mover"], false, [], ["manager"]]);
  assert.deepEqual(placed({ id: "idn:access-request-post-approval" }), [[], false, [], []]);
  const definition = {
    start: "Check",
    steps: {
      End: { type: "success" },
      Mail: { actionId: "sp:send-email", nextStep: "Each", attributes: { recipientEmailList: ["boss@acme.com"] } },
      Check: { type: "choice", actionId: "sp:compare-strings", choiceList: [{ nextStep: "Mail" }], defaultStep: "End" },
      Each: { actionId: "sp:loop:iterator", displayName: "For each account", nextStep: "End", attributes: { start: "Call", steps: { Call: { actionId: "sp:http", attributes: { token: "S3cret" }, nextStep: "Check" } } } },
    },
  };
  const w = make({ id: "idn:identity-created" }, { definition });
  assert.equal(w.enabled, false);
  assert.deepEqual(w.steps, [{ name: "Check", action: "sp:compare-strings" }, { name: "Mail", action: "sp:send-email" }, { name: "For each account", action: "sp:loop:iterator" }, { name: "Call", action: "sp:http" }]);
  assert.ok(!/S3cret|acme/.test(JSON.stringify(w)));
  assert.equal(workflowFact({ name: "N", trigger: { type: "SCHEDULED", attributes: null } }, eventOf).trigger, "SCHEDULED");
});
