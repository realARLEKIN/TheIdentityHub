import { test } from "node:test";
import assert from "node:assert/strict";
import i18next from "i18next";
import en from "../../i18n/locales/en.json";
import fr from "../../i18n/locales/fr.json";
import type { Connection, System } from "../types";
import { copied, mergeContracts, newContract, partsOf } from "./contracts";
import { buildDocument, openPoints, type SpecMatrix } from "./document";
import { draftFromTenant, standardDraft } from "./draft";
import { applyReading } from "./lifecycle";
import { platformT } from "./platform";
import { moveRule } from "./rules";
import type { Specification, SpecificationDraft, SpecRule, TenantFacts } from "./types";

await i18next.init({ lng: "en", resources: { en: { translation: en }, fr: { translation: fr } }, interpolation: { escapeValue: false } });
const t = i18next.getFixedT("en");

type Contract = TenantFacts["contracts"][number];
const contract = (id: string, name: string, extra: Partial<Contract>): Contract => ({ id, name, type: "", description: "", owner: "", cluster: null, file: false, writes: null, profiles: [], deleteThreshold: null, settings: [], otherSettings: [], secrets: 0, requests: [], schema: null, correlation: null, create: null, creates: false, sync: null, syncOff: 0, manager: null, access: null, rules: [], nativeChange: null, ...extra });
const rule = (id: string, name: string, extra: Partial<TenantFacts["rules"][number]>): TenantFacts["rules"][number] => ({ id: `sav:rule:technical:${id}`, name, kind: "technical", description: "", enabled: true, trigger: "", conditions: [], actions: [], birthright: false, removesAccess: false, event: null, sure: false, ...extra });
const FACTS: TenantFacts = {
  platform: "saviynt", classification: "dev", tenantName: "orion-dev", host: "orion-dev.saviyntcloud.com", failed: [], clusters: [], transforms: 0, customRules: [],
  sources: [
    { name: "Workday", type: "Workday", cluster: null, file: false, endpoints: [{ host: "wd3.workday.com", port: "443", protocol: "HTTPS" }], creates: false, sync: [] },
    { name: "Active Directory", type: "AD", cluster: null, file: false, endpoints: [{ host: "dc1.orion.local", port: "636", protocol: "LDAPS" }], creates: true, sync: ["department"] },
    { name: "Legacy", type: "DB", cluster: null, file: false, endpoints: [], creates: false, sync: [] },
  ],
  profiles: [{ id: "connection:Workday", name: "Workday", source: "Workday" }],
  attributes: [
    { key: "username", name: "username", rules: { "connection:Workday": { steps: [{ key: "saviynt.accountAttribute", params: {} }], nested: false, inputs: ["Workday: User_ID"] } } },
    { key: "customproperty7", name: "customproperty7", rules: { "connection:Workday": { steps: [{ key: "saviynt.accountAttribute", params: {} }], nested: false, inputs: ["Workday: Worker_ID"] } } },
  ],
  rules: [
    rule("1", "Birthright", { birthright: true, event: "joiner", sure: true, conditions: [{ open: false, attribute: "employeeType", op: "EQUAL", value: "Employee", close: false, next: "" }], actions: [{ text: "Assign: Staff", application: "Active Directory" }] }),
    rule("2", "SAP finance", { enabled: false, conditions: [{ open: false, attribute: "customproperty7", op: "ISNOTNULL", value: "", close: false, next: "" }] }),
  ],
  schedules: [{ id: "sav:job:1", category: "UTILITY", name: "WSRetryJob", summary: { days: { kind: "weekdays", values: [5] }, months: null, time: { kind: "times", times: ["18:00"] } }, timeZone: "", enabled: true, ended: false, platform: "", provisioning: true }],
  contracts: [
    contract("connection:Active Directory", "Active Directory", {
      type: "AD", systems: ["AD"], endpoints: ["AD"], automated: true, writes: true,
      creates: true,
      create: [{ name: "mail", steps: [], nested: false, required: null, pattern: "", hidden: false, value: "${user.email}" }],
      sync: [{ identity: "${user.departmentname}", account: "department" }],
      thresholds: [{ name: "activeStatus", value: "512" }, { name: "deleteLinks", value: "false" }, { name: "entThresholdValue.entType.Team.ent", value: "100" }],
      operations: [{ key: "disable", value: "userAccountControl: 546\npassword: @hidden" }, { key: "removeAccount", value: "" }, { key: "CREATETICKETJSON", value: "x" }],
      request: [{ endpoint: "AD", requestable: true, query: "where users.x=1", accountName: null }],
      form: [{ endpoint: "AD", name: "Office", type: "SQL ENUM", requestType: "ACCOUNT", required: true, readOnly: true, hidden: ["update"], values: "select 1", preset: "", format: "", column: "customproperty3", parent: "" }],
      asks: [{ part: "settings", key: "unreadable", names: ["ODDJSON"] }, { part: "operations", key: "missingOperations", names: ["enable"] }, { part: "request", key: "notGiven", names: ["accountName"] }],
    }),
    contract("system:Badges", "Badges", { systems: ["Badges"], asks: [{ part: "base", key: "noConnection", names: [] }] }),
    contract("connection:Legacy", "Legacy", {}),
  ],
  states: {}, unknownStates: {}, autoRoles: [], workflows: [],
  notifications: {} as never, processes: {} as never, access: {} as never, branding: {} as never, reviews: {} as never,
};

function saved(draft: SpecificationDraft): { spec: Specification; matrix: SpecMatrix } {
  const base = { matrixId: "m", createdAt: "", updatedAt: "" };
  const zones = draft.matrix.zones.map((z) => ({ ...base, id: z.name, name: z.name, color: z.color, parentId: z.parent }));
  const systems = draft.matrix.systems.map((s) => ({ ...base, ...s, id: s.name, zoneId: s.zone, zone: undefined })) as System[];
  const connections = draft.matrix.connections.map((c, i) => ({ ...base, id: `c${i}`, sourceId: c.source, destinationId: c.destination, protocol: c.protocol, port: c.port })) as Connection[];
  const flows = Object.fromEntries(draft.flowPoints.map((p, i) => [`c${i}`, p]));
  const spec = { id: "s", clientId: "c", client: { id: "c", name: "Acme", logo: null }, matrixId: "m", matrix: null, platform: "saviynt", language: "en", createdAt: "", updatedAt: "", content: { ...draft.content, architecture: { ...draft.content.architecture, flows } } } as Specification;
  return { spec, matrix: { zones, systems, connections } };
}
const draft = draftFromTenant(FACTS, t, "en");

test("Saviynt: no SailPoint wording and no missing text, in the model, the draft and the document", () => {
  for (const lang of ["en", "fr"] as const) {
    const tr = i18next.getFixedT(lang);
    for (const d of [standardDraft(tr, "saviynt"), draftFromTenant(FACTS, tr, lang)]) {
      const { spec, matrix } = saved(d);
      const out = JSON.stringify([d, buildDocument(spec, matrix, tr, "today"), openPoints(spec, matrix, tr)]);
      assert.equal(out.match(/.{40}(SailPoint|\bISC\b|IQService|sp:|idn:|specifications\.[a-z]+).{20}/)?.[0], undefined, lang);
    }
  }
});

test("Saviynt: how an internal system is reached is asked, a public one is read", () => {
  const flow = (to: string) => draft.flowPoints[draft.matrix.connections.findIndex((c) => c.destination === to)];
  const zone = (name: string) => draft.matrix.systems.find((s) => s.name === name)!.zone;
  assert.equal(flow("Workday").status, "read");
  assert.match(flow("Active Directory").question, /VPN/);
  assert.match(flow("Legacy").question, /address and port/);
  assert.notEqual(zone("Workday"), zone("Active Directory"));
  assert.ok(draft.matrix.systems.every((s) => s.zone));
});

test("Saviynt: a rule is a step of its event, or a question outside the flows", () => {
  const { lifecycle, rules } = draft.content;
  const [birthright, finance] = rules;
  assert.deepEqual([birthright.event, birthright.status, finance.event, finance.status, finance.enabled], ["joiner", "read", "", "toConfirm", false]);
  assert.deepEqual(lifecycle.joiner.flow.steps.map((s) => s.id).sort(), ["provisioning", "source", birthright.id, `${birthright.id}-app`].sort());
  assert.equal(lifecycle.leaver.flow.steps.length, 0);
  assert.deepEqual([birthright.when, finance.when], ["employeeType is “Employee”", "customproperty7 is filled in"]);
  // Placer, déplacer puis retirer : le schéma suit, sans doublon ni lien perdu.
  const place = (l: typeof lifecycle, r: SpecRule, event: SpecRule["event"]) => moveRule(l, { ...r, event }, platformT(t, "saviynt"));
  const both = place(lifecycle, finance, "joiner");
  assert.ok(both.joiner.flow.links.some((l) => l.from === finance.id && l.to === "provisioning"));
  assert.deepEqual(place(both, finance, "joiner"), both);
  const back = place(both, finance, "");
  assert.deepEqual(back.joiner.flow.steps.map((s) => s.id).sort(), lifecycle.joiner.flow.steps.map((s) => s.id).sort());
  const ids = new Set(back.joiner.flow.steps.map((s) => s.id));
  assert.ok(back.joiner.flow.links.every((l) => ids.has(l.from) && ids.has(l.to)));
  assert.deepEqual(new Set(back.joiner.flow.links.map((l) => `${l.from}>${l.to}`)), new Set(lifecycle.joiner.flow.links.map((l) => `${l.from}>${l.to}`)));
});

test("Saviynt: the event given to a rule survives another reading", () => {
  const [birthright, finance] = draft.content.rules;
  const placed = { ...finance, event: "leaver" as const, status: "confirmed" as const };
  const content = { ...draft.content, rules: [birthright, placed], lifecycle: moveRule(draft.content.lifecycle, placed, t) };
  const again = applyReading(content, draft.content, ["joiner", "leaver"], false, false, false, t);
  assert.deepEqual(again.rules.map((r) => [r.event, r.status]), [["joiner", "read"], ["leaver", "confirmed"]]);
  assert.ok(again.lifecycle.leaver.flow.steps.some((s) => s.id === finance.id));
  // Changée sur le tenant : l'événement reste, l'état est à revoir.
  const changed = applyReading(content, { ...draft.content, rules: [birthright, { ...finance, enabled: true }] }, ["leaver"], false, false, false, t);
  assert.deepEqual([changed.rules[1].event, changed.rules[1].status], ["leaver", "toConfirm"]);
});

test("Saviynt: contracts say what was read, and ask the rest", () => {
  const [ad, badges, legacy] = draft.content.contracts;
  assert.equal(ad.id, "sav:connection:Active Directory");
  assert.match(JSON.stringify(ad.parts.create.rows), /email/);
  assert.match(ad.parts.settings.question, /ODDJSON/);
  assert.match(badges.parts.base.question, /No connection/);
  assert.deepEqual(ad.parts.settings.rows, [["Status threshold · Active values", "512"], ["Status threshold · Delete links", "No"], ["Status threshold · entThresholdValue.entType.Team.ent", "100"]]);
  // Une copie protégée contre l'absence de valeur est une copie ; le reste garde son expression.
  for (const e of ["${user.lastname}", "${null!=user.lastname?user.lastname:''}", "${if(null!=user?.lastname){user?.lastname}else {''}}", "${(null != user?.lastname ? user.lastname : '')}", "${user.lastname != null ? user.lastname : ''}"]) assert.equal(copied(e), "lastname", e);
  for (const e of ["${null!=user.lastname?user.firstname:''}", "${null!=user.lastname?user.lastname:'X'}", "${user.lastname.toLowerCase()}", "${if(null!=user.a){user.a}else{''}} ${user.b}"]) assert.equal(copied(e), undefined, e);
  assert.deepEqual(ad.parts.operations!.rows, [["Disable account", "userAccountControl: 546\npassword: [hidden]"], ["Remove account", "Not configured"], ["CREATETICKETJSON", "x"]]);
  assert.match(ad.parts.operations!.question, /Enable account/);
  assert.deepEqual(ad.parts.request!.rows, [["AD", "Yes", "where users.x=1", "–"]]);
  assert.match(ad.parts.request!.question, /Account name rule/);
  assert.deepEqual(ad.parts.form!.rows, [["Office", "One value from a query", "Yes", "Values: select 1\nSaved in: customproperty3\nRead only\nHidden when the account is changed"]]);
  // Une spécification faite avant ces parties les reçoit à la relecture ; un contrat ISC ne les a jamais.
  const { operations: _o, request: _r, form: _f, ...eight } = ad.parts;
  assert.deepEqual(mergeContracts([{ ...ad, parts: eight }], [ad], false)[0].parts, ad.parts);
  assert.deepEqual([newContract("x", "X", t, "isc"), newContract("x", "X", t, "saviynt")].map((c) => partsOf(c).length), [8, 11]);
  // Rien lu n'est jamais écrit comme « aucun ».
  for (const part of ["schema", "correlation", "create", "access", "operations", "request", "form"] as const) assert.equal(badges.parts[part]!.status, "toConfirm", part);
  assert.deepEqual([badges.parts.rules.status, legacy.parts.rules.status, legacy.parts.rules.note], ["read", "toConfirm", ""]);
  assert.equal(draft.content.identityModel.attributes[1].status, "toConfirm");
  assert.deepEqual(draft.content.identityModel.states.map((s) => s.platform), ["statuskey = 1", "statuskey = 0"]);
});
