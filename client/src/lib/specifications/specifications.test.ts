import { test } from "node:test";
import assert from "node:assert/strict";
import i18next from "i18next";
import en from "../../i18n/locales/en.json";
import type { Connection, System } from "../types";
import { accessFromTenant, mergeAccess, providerName, signInSvg } from "./access";
import { appliancesFromText, applianceUpdates, groupFlows } from "./clusters";
import { brandingFromTenant, elementOf, hexOf, isHardToRead, logoProblem, logosSvg, mergeBranding, newBrand, pngSize, standardBranding } from "./branding";
import { contractsFromTenant, mergeContracts } from "./contracts";
import { describeStandard, emptyNotifications, mergeNotifications, messageWords, notificationsFromTenant, removeNotification } from "./notifications";
import { draftFromTenant, standardDraft } from "./draft";
import { buildDocument, openPoints, type SpecMatrix } from "./document";
import { addAfter, boxAt, BOX, flowDifferences, laneIndex, link, moveStep, newStep, patchStep, removeStep, route, setLane, shiftStep } from "./flow";
import { flowSvg, wrap } from "./flowSvg";
import { applyReading, lifecycleFindings, standardLifecycle, unmatchedTypes, whenText } from "./lifecycle";
import { conditionText, mergeProcesses, processesFromTenant, standardProcesses } from "./processes";
import { certificationsFromTenant, durationText, mergeCertifications, mergeReporting, reportingFromTenant, settingOf } from "./reviews";
import { mergeSchedules, schedulesFromTenant } from "./schedules";
import { EVENTS, LANES, point, type EventKey, type FlowStep, type Lifecycle, type SpecFlow, type Specification, type SpecificationDraft, type StateCondition, type TenantFacts } from "./types";

await i18next.init({ lng: "en", resources: { en: { translation: en } }, interpolation: { escapeValue: false } });
const t = i18next.t;

const NO_PROCESS: TenantFacts["processes"] = { workflows: [], request: { config: null, approvals: [], entitlements: null, requestable: 0, comments: 0, endDates: 0, forms: [], settings: null, workflows: [] } };
const NO_ACCESS: TenantFacts["access"] = { sso: null, session: null, lockout: null, network: null, profiles: null, roles: null };
const NO_REVIEWS: TenantFacts["reviews"] = { campaigns: null, searches: null, subscriptions: null, policies: null };
const EMPTY_ACCESS: Specification["content"]["access"] = { provider: "", signIns: [], exchange: [], rules: [], roles: [], unusedRoles: [] };
const emptyLifecycle = () => Object.fromEntries(EVENTS.map((e) => [e, { trigger: "", flow: { steps: [], links: [] }, typeFlows: {} }])) as unknown as Lifecycle;

/** Matrice telle que la base la rend : des identifiants à la place des noms. */
function saved(draft: SpecificationDraft): { spec: Specification; matrix: SpecMatrix } {
  const base = { matrixId: "m", createdAt: "", updatedAt: "" };
  const zones = draft.matrix.zones.map((z) => ({ ...base, id: z.name, name: z.name, color: z.color, parentId: z.parent }));
  const systems = draft.matrix.systems.map((s) => ({ ...base, ...s, id: s.name, zoneId: s.zone, zone: undefined })) as System[];
  const connections = draft.matrix.connections.map((c, i) => ({ ...base, id: `c${i}`, sourceId: c.source, destinationId: c.destination, protocol: c.protocol, port: c.port })) as Connection[];
  const flows = Object.fromEntries(draft.flowPoints.map((p, i) => [`c${i}`, p]));
  const spec = { id: "s", clientId: "c", client: { id: "c", name: "Acme", logo: null }, matrixId: "m", matrix: null, platform: "isc", language: "en", createdAt: "", updatedAt: "", content: { ...draft.content, architecture: { ...draft.content.architecture, flows } } } as Specification;
  return { spec, matrix: { zones, systems, connections } };
}

test("standard draft: every text exists and every item is left to confirm", () => {
  const draft = standardDraft(t);
  assert.ok(!JSON.stringify(draft).includes("specifications."), "missing translation");
  assert.equal(draft.content.identityModel.attributes.length, 11);
  const { spec, matrix } = saved(draft);
  // 1 cluster, 5 flux (ceux du cluster comptent une fois, pas une fois par appliance), 11 attributs, 5 états, 31 étapes, 3 planifications et leur fuseau, 2 contrats de 8 parties, 5 notifications et leur expéditeur, 6 processus et leurs 32 étapes, 20 lignes d'accès.
  assert.equal(openPoints(spec, matrix, t).length, 17 + 5 + 31 + 4 + 16 + 6 + 38 + 20 + 8 + (2 * 8 + 2) + (3 + 2 + 3));
  assert.ok(matrix.systems.every((s) => s.zoneId));
});

test("tenant draft: facts are marked as read, unknowns become questions", () => {
  const facts: TenantFacts = {
    platform: "isc" as const,
  rules: [],
  classification: "production",
    tenantName: "acme",
    host: "acme.identitynow.com",
    failed: [],
    clusters: [{ name: "acme-prod", appliances: [{ name: "VA-01", listedName: "VA-01", address: "10.0.0.1" }, { name: "VA-02", listedName: "VA-02", address: "" }] }],
    sources: [
      { name: "AD", type: "Active Directory - Direct", cluster: "acme-prod", file: false, endpoints: [{ host: "dc01.acme.com", port: "636", protocol: "LDAPS" }, { host: "10.0.1.2", port: "636", protocol: "LDAPS" }, { host: "iqs.acme.com", port: "5051", protocol: "TLS", iqService: true }], creates: true, sync: ["mail"] },
      { name: "Custom", type: "Web Services", cluster: null, file: false, endpoints: [], creates: true, sync: [] },
      { name: "Contractors", type: "DelimitedFile", cluster: null, file: true, endpoints: [], creates: true, sync: [] },
    ],
    contracts: [],
    notifications: { sender: "id@acme.com", emails: [], templates: [], standard: [] },
    profiles: [{ id: "p1", name: "Employees", source: "HR" }],
    attributes: [
      { key: "firstname", name: "First name", rules: { p1: { steps: [{ key: "visualizer.isc.explain.accountAttribute", params: { label: "HR.FIRST" } }], nested: false, inputs: ["HR: FIRST"] } } },
      { key: "state", name: "State", rules: { p1: { steps: [{ key: "visualizer.isc.explain.rule", params: { name: "LCS" } }], nested: false, rule: "LCS", inputs: [] } } },
    ],
    transforms: 0,
    customRules: ["LCS"],
    states: {},
    unknownStates: {},
    autoRoles: [],
    schedules: [],
    workflows: [],
    processes: NO_PROCESS,
    access: NO_ACCESS,
    branding: null,
    reviews: NO_REVIEWS,
  };
  const draft = draftFromTenant(facts, t, "en");
  assert.deepEqual(draft.matrix.connections.map((c) => `${c.source}>${c.destination}:${c.protocol} ${c.port}`), ["VA-01>SailPoint ISC:HTTPS 443", "VA-02>SailPoint ISC:HTTPS 443", "VA-01>AD:LDAPS 636", "VA-02>AD:LDAPS 636", "VA-01>IQService:TLS 5051", "VA-02>IQService:TLS 5051", "SailPoint ISC>Custom:? ?"]);
  assert.deepEqual(draft.flowPoints.map((p) => p.status), ["read", "read", "read", "read", "read", "read", "toConfirm"]);
  assert.deepEqual(draft.matrix.systems.map((s) => [s.name, s.domain, s.ip]), [["SailPoint ISC", "acme.identitynow.com", null], ["VA-01", null, "10.0.0.1"], ["VA-02", null, null], ["AD", "dc01.acme.com", "10.0.1.2"], ["IQService", "iqs.acme.com", null], ["Custom", null, null]]);
  assert.deepEqual(draft.matrix.systems.map((s) => s.zone), ["SailPoint cloud", "VA cluster acme-prod", "VA cluster acme-prod", "Company's IS", "Company's IS", "Cloud Applications"]);
  assert.equal(draft.matrix.zones.find((z) => z.name === "VA cluster acme-prod")!.parent, "Company's IS");
  assert.deepEqual(draft.content.identityModel.attributes.map((a) => [a.values.p1, a.status]), [["HR: FIRST", "read"], ["Computed by rule “LCS”.", "toConfirm"]]);
  assert.equal(draft.content.identityModel.attributes[0].sources.p1, "HR: FIRST");
  // Les notes techniques servent à la configuration, jamais au document ; une copie simple y dit sa source et son attribut.
  const { spec, matrix } = saved(draft);
  const text = JSON.stringify(buildDocument(spec, matrix, t, "today"));
  assert.ok(!text.includes("custom code") && text.includes("HR: FIRST"));
  // Une adresse manquante se demande ; les flux du cluster tiennent en une ligne, avec les adresses connues.
  assert.ok(text.includes("Which address does each appliance of acme-prod use?") && text.includes("VA-01: 10.0.0.1\\nVA-02: ?"));
  assert.ok(text.includes('["VA-01\\n10.0.0.1\\nVA-02","AD\\ndc01.acme.com\\n10.0.1.2","VA cluster acme-prod to Company\'s IS"'));
  const reading = { clusters: [{ name: "acme-prod", appliances: [{ name: "VA-01", listedName: "VA-01", address: "10.9.9.9" }, { name: "VA-02", listedName: "VA-02", address: "10.0.0.2" }] }] };
  const updates = (r: typeof reading) => applianceUpdates(matrix, spec.content.architecture.clusters, r).map((x) => [x.system.name, x.name, x.address]);
  assert.deepEqual(updates(reading), [["VA-02", "", "10.0.0.2"]]);
  // Le nom d'ISC est remplacé, sans créer d'homonyme.
  assert.deepEqual(updates({ clusters: [{ name: "acme-prod", appliances: ["VA-01", "VA-02"].map((listedName) => ({ name: "Paris", listedName, address: "" })) }] }), [["VA-01", "Paris", ""], ["VA-02", "Paris (2)", ""]]);
  assert.ok(text.includes("2 virtual appliances"));
  // « Custom » n'a pas de cluster : le document dit que le cloud s'y connecte directement.
  assert.ok(text.includes("connects directly to 1 system,"));
});

test("document: a flow with no saved status stays to confirm, and the table shows it", () => {
  const { spec, matrix } = saved(standardDraft(t));
  spec.content.architecture = { clusters: spec.content.architecture.clusters.map((c) => ({ ...c, ...point("confirmed") })), flows: { c0: point("confirmed") } };
  spec.content.identityModel.attributes = spec.content.identityModel.attributes.map((a) => ({ ...a, ...point("confirmed") }));
  spec.content.identityModel.states = [];
  spec.content.lifecycle = emptyLifecycle();
  spec.content.schedules = [];
  spec.content.contracts = [];
  spec.content.processes = [];
  spec.content.access = EMPTY_ACCESS;
  spec.content.branding = [];
  spec.content.certifications = { campaigns: [], removals: [] };
  spec.content.reporting = { sent: [], taken: [], history: [] };
  spec.content.notifications = emptyNotifications();
  assert.equal(openPoints(spec, matrix, t).length, 4 + 1);
  const doc = buildDocument(spec, matrix, t, "1 January 2027");
  assert.equal(doc.subtitle, "Acme. Draft of 1 January 2027, 5 points to confirm.");
  const flows = doc.blocks.find((b) => b.kind === "table" && b.rows.length === 5);
  assert.ok(flows?.kind === "table" && flows.rows[0][4] === "Agreed" && typeof flows.rows[1][4] === "object");
  assert.ok(doc.blocks.some((b) => b.kind === "text" && b.text.includes("no inbound port")));
});

/** Une grille saine : pas deux étapes par case, pas de rang vide, des flèches entre étapes existantes et hors des cases. */
function checkFlow(flow: SpecFlow, label: string) {
  assert.equal(new Set(flow.steps.map((s) => `${s.lane}:${s.row}`)).size, flow.steps.length, `${label}: shared cell`);
  const rows = new Set(flow.steps.map((s) => s.row));
  assert.ok([...Array(rows.size).keys()].every((r) => rows.has(r)), `${label}: empty row`);
  const step = new Map(flow.steps.map((s) => [s.id, s]));
  for (const l of flow.links) {
    const [a, b] = [step.get(l.from), step.get(l.to)];
    assert.ok(a && b && a !== b, `${label}: dangling arrow`);
    const points = route(flow, a, b);
    for (const s of flow.steps) {
      const { x, y } = boxAt(s.lane, s.row);
      points.slice(1).forEach((p, i) => {
        const q = points[i];
        const inside = Math.max(p.x, q.x) > x + 1 && Math.min(p.x, q.x) < x + BOX.w - 1 && Math.max(p.y, q.y) > y + 1 && Math.min(p.y, q.y) < y + BOX.h - 1;
        assert.ok(!inside, `${label}: ${l.from}>${l.to} crosses ${s.id}`);
      });
    }
  }
}

test("flow editing: any change to any step keeps the grid sound and arrows off the boxes", () => {
  const flows = standardLifecycle(t);
  for (const e of EVENTS) {
    const { flow } = flows[e];
    checkFlow(flow, e);
    for (const s of flow.steps) {
      checkFlow(removeStep(flow, s.id), `${e} remove ${s.id}`);
      for (const by of [1, -1] as const) checkFlow(shiftStep(flow, s.id, by), `${e} shift ${s.id}`);
      for (const lane of LANES) {
        const added = addAfter(flow, s.id, newStep("new", lane, 0));
        checkFlow(added, `${e} add ${lane} after ${s.id}`);
        assert.equal(added.steps.length, flow.steps.length + 1);
        checkFlow(setLane(flow, s.id, lane), `${e} ${s.id} to ${lane}`);
        for (let row = 0; row < 5; row++) for (const insert of [true, false]) checkFlow(moveStep(flow, s.id, lane, row, insert), `${e} move ${s.id} ${lane}:${row}`);
      }
      for (const o of flow.steps) if (o !== s) checkFlow(link(flow, s.id, o.id), `${e} link`);
    }
  }
  const { flow } = flows.joiner;
  // Retirer une étape relie ses voisines ; une case prise ne change rien.
  assert.ok(removeStep(flow, "accounts").links.some((l) => l.from === "create" && l.to === "active"));
  assert.equal(moveStep(flow, "hire", "platform", 0), flow);
  assert.equal(laneIndex(setLane(flow, "login", "application").steps.find((s) => s.id === "login")!.lane), 2);
});

test("document: a type's own flow is told by what differs, or drawn when too different", () => {
  const { spec, matrix } = saved(standardDraft(t));
  const { joiner } = spec.content.lifecycle;
  const own = addAfter(patchStep(joiner.flow, "login", { name: "Sponsor gets the login" }), "create", newStep("approve", "people", 0, { name: "Sponsor approves", when: "Within 5 days" }));
  assert.deepEqual(flowDifferences(joiner.flow, own)!.map((d) => [d.kind, d.step.id]), [["changed", "login"], ["added", "approve"]]);
  assert.equal(flowDifferences(joiner.flow, { steps: own.steps.slice(-1), links: [] }), null);
  assert.equal(flowDifferences(joiner.flow, { ...joiner.flow, links: [] }), null);
  joiner.typeFlows = { contractor: own };
  // Une question déjà posée pour le flux commun ne l'est pas deux fois.
  const asked = openPoints(spec, matrix, t).filter((p) => p.section === "lifecycle").map((p) => p.text);
  assert.deepEqual(asked.filter((x) => x.startsWith("Joiner, Contractor")), ["Joiner, Contractor: step “Sponsor approves”"]);
  const doc = buildDocument(spec, matrix, t, "today");
  assert.equal(doc.blocks.filter((b) => b.kind === "flow").length, 4 + 6);
  const text = JSON.stringify(doc);
  assert.ok(text.includes("Contractor: the same flow, except:") && text.includes("Within 5 days") && text.includes("2.1.8 Rules and other settings") && text.includes("6.1 Joiner") && text.includes("7.1 Name change") && text.includes("8.1 Welcome") && text.includes("12. Points to confirm"));
  assert.ok(!text.includes("specifications."), "missing translation");
  joiner.typeFlows = { employee: own, contractor: { ...own, links: [] } };
  assert.equal(buildDocument(spec, matrix, t, "today").blocks.filter((b) => b.kind === "flow").length, 5 + 6);
});

test("a flow drawing escapes what is typed and cuts long text", () => {
  const { svg } = flowSvg({ steps: [newStep("a", "people", 0, { name: 'A <script> & "b"' })], links: [] }, t);
  assert.ok(!svg.includes("<script>") && svg.includes("&lt;script&gt; &amp;"));
  assert.deepEqual(wrap("one two three four", 9, 2), ["one two", "three fo…"]);
  assert.deepEqual(wrap("", 9, 2), []);
});

type State = TenantFacts["states"][string][number];
const date = (op: "before" | "from", base: string, n = 0): StateCondition => ({ kind: "date", op, base, n, unit: "d" });
const value = (op: "is" | "isNot", base: string, value: string): StateCondition => ({ kind: "value", op, base, value });
const state = (technicalName: string, event: State["event"], when: State["when"], actions: [string, string[]][] = [], extra: Partial<State> = {}): State => ({ name: technicalName, technicalName, enabled: true, actions: actions.map(([action, sources]) => ({ action, sources, all: !sources.length })), accessProfiles: 0, removesAccess: false, when, event, sure: true, ...extra });
const workflow = (name: string, events: EventKey[], extra: Partial<TenantFacts["workflows"][number]> = {}) => ({ name, enabled: true, trigger: "idn:identity-created", events, sure: true, attributes: [], states: [], steps: [], ...extra });
const TENANT: TenantFacts = {
  platform: "isc" as const,
  rules: [],
  classification: "production", tenantName: "acme", host: "h", failed: [], clusters: [], transforms: 0, customRules: [],
  sources: [
    { name: "HR", type: "Workday", cluster: null, file: false, endpoints: [], creates: true, sync: [] },
    { name: "AD", type: "AD", cluster: null, file: false, endpoints: [], creates: true, sync: ["mail", "title"] },
    { name: "SNOW", type: "SNOW", cluster: null, file: false, endpoints: [], creates: false, sync: ["mail"] },
  ],
  contracts: [],
  notifications: { sender: "id@acme.com", emails: [], templates: [], standard: [] },
  profiles: [{ id: "p1", name: "Employees", source: "HR" }, { id: "p2", name: "Contractors", source: "HR" }, { id: "p3", name: "Interns", source: "HR" }],
  attributes: [{ key: "email", name: "Email", rules: { p1: { steps: [{ key: "visualizer.isc.explain.accountAttribute", params: { label: "HR.MAIL" } }], nested: false, inputs: ["HR: MAIL"] } } }],
  states: {
    p1: [
      state("prehire", "joiner", [[date("from", "HR: start", -14), date("before", "HR: start")]], [["DISABLE", ["AD"]]]),
      state("active", "joiner", [[date("from", "HR: start"), date("before", "HR: end")]], [["ENABLE", ["AD", "SNOW"]]]),
      state("leaveOfAbsence", null, [[value("is", "HR: STATUS", "L")]], [["DISABLE", ["AD"]]]),
      state("inactive", "leaver", [[date("from", "HR: end")]], [["DISABLE", ["AD"]], ["DELETE", ["SNOW"]]]),
      state("archived", "leaver", [], [["DELETE", []]], { removesAccess: true }),
      state("old", "leaver", null, [["DELETE", []]], { enabled: false }),
    ],
    p2: [state("active", "joiner", null, [["ENABLE", ["AD"]]]), state("inactive", "leaver", null, [["DISABLE", ["AD"]]], { sure: false })],
    p3: [],
  },
  unknownStates: { p1: [] },
  autoRoles: ["Everyone"],
  schedules: [],
  workflows: [
    workflow("Welcome", ["joiner"], { enabled: false, steps: [{ name: "Send Email", action: "sp:send-email" }] }),
    workflow("Cut badge", ["leaver"], { trigger: "idn:identity-attributes-changed", attributes: ["cloudLifecycleState"], states: ["inactive"] }),
    workflow("Tell manager", ["mover"], { trigger: "idn:identity-attributes-changed", attributes: ["manager"], sure: false }),
    workflow("Nightly", [], { trigger: "SCHEDULED", enabled: false }),
  ],
  processes: NO_PROCESS,
  access: NO_ACCESS,
    branding: null,
  reviews: NO_REVIEWS,
};

test("tenant lifecycle: only what was read, in order, a profile that differs keeps its own flow", () => {
  const { lifecycle, identityModel } = draftFromTenant(TENANT, t, "en").content;
  for (const e of EVENTS) for (const f of [lifecycle[e].flow, ...Object.values(lifecycle[e].typeFlows)]) checkFlow(f, `tenant ${e}`);
  const at = (f: SpecFlow, lane: FlowStep["lane"]) => f.steps.filter((s) => s.lane === lane);
  assert.deepEqual(at(lifecycle.joiner.flow, "platform").map((s) => [s.name, s.status, s.when]), [
    ["Set to prehire", "read", "From 14 days before HR: start, before HR: start"],
    ["Set to active", "read", "From HR: start, before HR: end"],
    ["Create profiles of the sources", "read", ""],
    ["Roles given by criteria", "read", ""],
    ["Welcome (disabled)", "read", "On the event idn:identity-created"],
  ]);
  assert.ok(at(lifecycle.joiner.flow, "platform").at(-1)!.platform.endsWith("1. Send Email (sp:send-email)"));
  // Une source faisant autorité ne reçoit pas de compte.
  assert.deepEqual(lifecycle.joiner.flow.steps.find((s) => s.id === "accounts")!.applications, ["AD"]);
  assert.deepEqual(at(lifecycle.leaver.flow, "platform").map((s) => [s.name, s.status]), [["Set to inactive", "read"], ["Set to archived", "toConfirm"], ["Cut badge", "read"]]);
  assert.ok(lifecycle.leaver.flow.links.some((l) => l.from === "state-inactive" && l.to === "workflow-1"));
  assert.equal(lifecycle.leaver.trigger, "From HR: end");
  assert.deepEqual(at(lifecycle.leaver.flow, "application").map((s) => [s.action, s.applications]), [["Disable the account", ["AD"]], ["Delete the account", ["SNOW"]], ["Delete the account", ["Every application"]], ["Remove all access", ["Every application"]]]);
  assert.deepEqual(at(lifecycle.mover.flow, "platform").map((s) => [s.name, s.status, s.when]), [["Roles given by criteria", "read", ""], ["Tell manager", "toConfirm", "When manager changes"]]);
  // Aucune tâche humaine, aucun départ urgent : le tenant n'en dit rien.
  for (const e of EVENTS) assert.deepEqual(at(lifecycle[e].flow, "people"), []);
  assert.deepEqual(Object.keys(lifecycle.joiner.typeFlows), ["p2"]);
  assert.deepEqual(at(lifecycle.sync.flow, "application").map((s) => s.action), ["Update: mail, title", "Update: mail"]);
  assert.deepEqual(lifecycleFindings(TENANT, t).at(-1), ["unplaced", "2: leaveOfAbsence, Nightly (disabled) [SCHEDULED]"]);
  assert.deepEqual(identityModel.states.map((s) => [s.name, s.status]), [["prehire", "read"], ["active", "toConfirm"], ["leaveOfAbsence", "read"], ["inactive", "toConfirm"], ["archived", "toConfirm"]]);
  assert.equal(identityModel.states[1].from, "Employees: From HR: start, before HR: end");
  assert.equal(identityModel.states[1].access, "Employees: Enable the account: AD, SNOW\nContractors: Enable the account: AD");
  assert.ok(!JSON.stringify([lifecycle, identityModel]).includes("specifications."), "missing translation");
});

test("a tenant with nothing configured gives empty events, never the standard ones", () => {
  const { lifecycle } = draftFromTenant({ ...TENANT, sources: [], states: {}, autoRoles: [], workflows: [] }, t, "en").content;
  for (const e of EVENTS) assert.deepEqual([lifecycle[e].trigger, lifecycle[e].flow.steps], ["", []]);
});

test("conditions read as sentences", () => {
  assert.equal(whenText([[value("isNot", "S", ""), value("isNot", "S", "T"), value("isNot", "S", "L"), date("from", "E", 30)], [value("is", "E", "")]], t), "From 30 days after E, S is not “T”, “L”\nor E is empty");
  assert.equal(whenText([[value("isNot", "E", ""), date("before", "E", -1)]], t), "Until 1 day before E");
  assert.equal(whenText([[date("from", "S"), date("from", "E", 30), date("before", "E", 90)]], t), "From 30 days after E, until 90 days after E, from S");
  assert.deepEqual([whenText([[]], t), whenText([], t), whenText(null, t)], ["In every case", "", ""]);
});

test("reading again only touches what was chosen, and matches types by name", () => {
  const mine = standardDraft(t).content;
  mine.identityModel.types = [{ id: "e", name: "employees" }];
  mine.identityModel.attributes = mine.identityModel.attributes.filter((a) => a.id === "email" || a.id === "login").map((a) => ({ ...a, sources: (a.id === "login" ? { e: "kept" } : {}) as Record<string, string> }));
  const read = draftFromTenant(TENANT, t, "en").content;
  const next = applyReading(mine, read, ["sources", "leaver"]);
  assert.equal(next.lifecycle.joiner, mine.lifecycle.joiner);
  assert.equal(next.identityModel.states, mine.identityModel.states);
  assert.equal(next.lifecycle.leaver.flow, read.lifecycle.leaver.flow);
  assert.deepEqual(next.lifecycle.leaver.typeFlows, {});
  assert.deepEqual(unmatchedTypes(mine, read), ["Contractors"]);
  assert.deepEqual(next.identityModel.attributes.map((a) => a.sources), [{ e: "kept" }, { e: "HR: MAIL" }]);
});

test("cluster flows: one line when every appliance has it, one per appliance otherwise", () => {
  const { spec, matrix } = saved(standardDraft(t));
  const { clusters } = spec.content.architecture;
  assert.deepEqual(groupFlows(matrix, clusters).map((g) => g.connections.length), [1, 2, 2, 2, 2]);
  const missing = { ...matrix, connections: matrix.connections.slice(0, -1) };
  const groups = groupFlows(missing, clusters);
  assert.deepEqual([groups.length, groups.at(-1)!.cluster], [5, undefined]);
  // Une appliance sans adresse reste une question, même quand le cluster est confirmé.
  const confirmed = { ...spec, content: { ...spec.content, architecture: { clusters: clusters.map((c) => ({ ...c, ...point("confirmed") })), flows: {} } } };
  assert.ok(openPoints(confirmed, matrix, t).some((p) => p.text.startsWith("Which address does each appliance of VA cluster")));
  // Une seule appliance encore ouverte suffit pour que la ligne le reste.
  spec.content.architecture.flows = Object.fromEntries(matrix.connections.map((c, i) => [c.id, point(i === 2 ? "toConfirm" : "confirmed")]));
  assert.equal(openPoints(spec, matrix, t).filter((p) => p.text.startsWith("Flow from VA cluster")).length, 1);
});

test("appliances written as text become one system each, up to the announced number", () => {
  const read = (count: number, addresses: string) => appliancesFromText({ count, addresses }, (n) => `VA ${n}`);
  assert.deepEqual(read(3, "VA-01: 10.0.0.1\n10.0.0.2"), [{ name: "VA-01", ip: "10.0.0.1" }, { name: "VA 2", ip: "10.0.0.2" }, { name: "VA 3", ip: "" }]);
  assert.deepEqual(read(0, ""), [{ name: "VA 1", ip: "" }]);
  assert.deepEqual(read(1, "sydney-va"), [{ name: "sydney-va", ip: "" }]);
});

test("schedules: read in words, unknown zone asked once, hand-made ones survive a new reading", () => {
  const daily = { days: { kind: "everyDay" as const }, months: null, time: { kind: "times" as const, times: ["01:00", "04:00", "07:00", "10:00", "13:00", "16:00", "19:00"] } };
  const row = (id: string, category: string, extra: Partial<TenantFacts["schedules"][number]> = {}) => ({ id, category, name: id, summary: daily, timeZone: "", enabled: true, ended: false, platform: "0 0 1 * * ?", ...extra });
  const facts = { ...TENANT, schedules: [row("isc:workflow:1", "workflow", { enabled: false }), row("isc:source:1", "accountAggregation"), row("isc:search:1", "scheduledSearch", { summary: null }), row("isc:campaign:1", "campaign", { ended: true })] };
  const read = schedulesFromTenant(facts, t, "en");
  assert.deepEqual(read.map((s) => [s.id, s.status]), [["isc:source:1", "read"], ["isc:workflow:1", "read"], ["isc:search:1", "toConfirm"], ["isc:campaign:1", "toConfirm"]]);
  assert.equal(read[0].when, "Every day · 01:00, 04:00, 07:00, 10:00, 13:00, 16:00, 19:00");

  const { spec, matrix } = saved(draftFromTenant(facts, t, "en"));
  assert.equal(openPoints(spec, matrix, t).filter((p) => p.section === "schedules").length, 3);
  const text = JSON.stringify(buildDocument(spec, matrix, t, "today"));
  assert.ok(text.includes("9. Background schedules") && text.includes("10. Points to confirm") && text.includes("isc:workflow:1\\nDisabled") && !text.includes("0 0 1 * *"));
  spec.content.schedules.forEach((s) => (s.timeZone = "Europe/Paris"));
  assert.ok(JSON.stringify(buildDocument(spec, matrix, t, "today")).includes("Times are in the Europe/Paris time zone."));

  const mine = { ...read[0], id: "abc", name: "Mine" };
  const gone = { ...read[0], id: "isc:source:9" };
  const current = [{ ...read[0], status: "confirmed" as const }, { ...read[1], enabled: true, status: "confirmed" as const }, mine, gone, { ...read[0], id: "standard-x" }];
  const next = (partial: boolean) => mergeSchedules(current, read.slice(0, 2), partial).map((s) => [s.id, s.status]);
  assert.deepEqual(next(false), [["isc:source:1", "confirmed"], ["isc:workflow:1", "read"], ["abc", "read"]]);
  assert.deepEqual(next(true).map(([id]) => id), ["isc:source:1", "isc:workflow:1", "abc", "isc:source:9"]);
});

const REQUEST: TenantFacts["contracts"][number]["requests"][number] = { name: "Create", operation: "Create Account", method: "POST", url: "/holders?key=@hidden", headers: [{ name: "Authorization", value: "@hidden" }], body: '{\n  "email": "$plan.email$"\n}', response: [{ attribute: "id", path: "holderId" }], root: "$", paging: null, success: [], before: "Zones", after: "", parent: "", curl: false, typed: true, unread: ["newField"] };
const CONTRACT: TenantFacts["contracts"][number] = {
  id: "b", name: "Badge", type: "Web Services", description: "Opens doors", owner: "Marc", cluster: "paris", file: false, writes: true, profiles: [], deleteThreshold: 10,
  settings: [{ key: "address", value: "https://badge" }], otherSettings: ["enableHasMore"], secrets: 2, requests: [REQUEST],
  schema: { attributes: [{ name: "id", type: "string", multi: false, entitlement: false, group: "" }, { name: "zones", type: "string", multi: true, entitlement: true, group: "zone" }], accountId: "id", accountName: "id" },
  correlation: [{ identity: "Email", account: "mail", operation: "EQ", ignoreCase: true, match: "", filter: "" }, { identity: "UID", account: "uid", operation: "EQ", ignoreCase: false, match: "START", filter: "" }],
  create: [
    { name: "mail", steps: [{ key: "visualizer.isc.explain.identityAttribute", params: { name: "email" } }], nested: false, required: true, pattern: "", hidden: false },
    { name: "password", steps: [], nested: false, required: true, pattern: "", hidden: true },
  ],
  creates: true, sync: [], syncOff: 4,
  access: [{ name: "Office", enabled: false, entitlements: ["HQ-A", "HQ-B"], apps: [] }],
  rules: [{ key: "beforeProvisioningRule", name: "Zones" }], manager: null, nativeChange: null,
};

test("contracts: read in plain words, what is hidden or unread becomes a question", () => {
  const facts = { ...TENANT, contracts: [CONTRACT, { ...CONTRACT, id: "x", name: "Empty", description: "", writes: null, file: true, settings: [], secrets: 0, otherSettings: [], requests: [], schema: null, correlation: [], create: [], creates: false, sync: null, syncOff: 0, access: null, rules: [], nativeChange: { enabled: false, operations: [] } }] };
  const [badge, empty] = contractsFromTenant(facts, t);
  assert.deepEqual(badge.parts.base.rows, [["Purpose", "Opens doors"], ["Owner", "Marc"], ["Connection", "Through the virtual appliances of paris"], ["Creates identities", "No"], ["Protection", "Missing accounts are not removed if they exceed 10%"]]);
  assert.deepEqual(badge.parts.schema.rows, [["id", "Text", "Account ID, Account name"], ["zones", "Text, several", "Access: zone"]]);
  assert.deepEqual(badge.parts.correlation.rows, [["mail", "Email", "Exact, ignores case"], ["uid", "UID", "Starts with"]]);
  assert.deepEqual(badge.parts.create.rows, [["mail", "Email of the identity", "Yes"], ["password", "Hidden", "Yes"]]);
  assert.equal(badge.parts.sync.note, "No attribute is synced. 4 other attributes can be synced but are not.");
  assert.deepEqual(badge.parts.access.rows, [["Office\nDisabled", "HQ-A, HQ-B", "Not in an application"]]);
  assert.deepEqual([badge.requests[0].url, badge.requests[0].headers, badge.requests[0].success, badge.requests[0].paging], ["/holders?key=[hidden]", "Authorization: [hidden]", "200 to 299", ""]);
  assert.ok(badge.parts.settings.question.includes("hidden in: Create") && badge.parts.settings.platform.includes("enableHasMore") && badge.parts.settings.platform.includes("Fields not read: newField"));
  // Une partie vide se dit ; une partie non lue se demande.
  assert.deepEqual(Object.values(empty.parts).map((p) => p.status), ["toConfirm", "read", "toConfirm", "read", "read", "toConfirm", "toConfirm", "read"]);
  assert.ok(empty.parts.base.question.includes("also write") && empty.parts.create.note === "No account is created.");
  assert.ok(contractsFromTenant({ ...facts, failed: ["isc.identityProfiles.list"] }, t)[0].parts.base.rows.every(([k]) => k !== "Creates identities"));

  const { spec, matrix } = saved(draftFromTenant(facts, t, "en"));
  const text = JSON.stringify(buildDocument(spec, matrix, t, "today"));
  assert.ok(!text.includes("specifications.") && !text.includes("@hidden"), "missing translation");
  assert.ok(text.includes("2. Interface contracts") && text.includes("2.1.2 Settings (to confirm)") && text.includes("POST /holders?key=[hidden]") && text.includes("5. Identity model"));
  // Les notes techniques restent hors du document.
  assert.ok(!text.includes("enableHasMore") && !text.includes("newField"));
  assert.equal(openPoints(spec, matrix, t).filter((p) => p.section === "contracts").length, 6);
});

test("contracts read again: an unchanged part stays confirmed, an unread one keeps what was known", () => {
  const of = (c: typeof CONTRACT) => contractsFromTenant({ ...TENANT, contracts: [c] }, t);
  const [before] = of(CONTRACT);
  const confirmed = { ...before, parts: { ...before.parts, schema: { ...before.parts.schema, ...point("confirmed") }, base: { ...before.parts.base, ...point("confirmed") }, settings: { ...before.parts.settings, ...point("confirmed") } } };
  const mine = { ...before, id: "mine" };
  const gone = { ...before, id: "isc:source:gone" };
  const next = mergeContracts([confirmed, mine, gone, { ...before, id: "standard-ad" }], of({ ...CONTRACT, owner: "Ana", access: null, requests: [{ ...REQUEST, url: "/new" }] }), false);
  assert.deepEqual(next.map((c) => c.id), ["isc:source:b", "mine"]);
  const { parts } = next[0];
  assert.deepEqual([parts.schema.status, parts.base.status, parts.settings.status, next[0].requests[0].url], ["confirmed", "read", "toConfirm", "/new"]);
  assert.deepEqual(parts.access, before.parts.access);
  assert.equal(mergeContracts([gone], [], true).length, 1);
});

test("message variables and conditions read as words", () => {
  assert.equal(messageWords("Hi ${requester.name}, $!{endDate} ({{$.getIdentity1.attributes.displayName}}) costs $5. $name.", t, { "$.getIdentity1.attributes.displayName": "$.trigger.identity.managerRef.displayName" }), "Hi [requester name], [end date] ([manager display name]) costs $5. [name].");
  assert.equal(messageWords("#if($count > (1))many#elseif(!$x)none#{else}one#end #foreach($i in $requestedItems)$i.name #end", t), "[if count > (1)]many[otherwise, if !x]none[otherwise]one[end] [for each of: requested items][i name] [end]");
  assert.equal(messageWords("On $date.format('d MMM', $startDate) and ${__global.productName}, @hidden", t), "On [start date] and [product name], [hidden]");
});

const MESSAGE = { medium: "EMAIL", locale: "", subject: "Welcome ${name}", body: "Hello", cards: false };
const EMAIL: TenantFacts["notifications"]["emails"][number] = { id: "isc:workflow:w:Mail", workflow: 0, step: "Mail", gated: false, to: [{ kind: "manager", value: "$.trigger.identity.managerRef" }], from: "", replyTo: "", message: MESSAGE, variables: [{ name: "name", path: "$.getIdentity.name", means: "$.trigger.identity.name" }], unread: [] };
const TEMPLATE: TenantFacts["notifications"]["templates"][number] = { key: "review", name: "Reviewer", description: "Sent to each reviewer when a request waits.", mediums: ["EMAIL", "TEAMS"], cc: [{ kind: "address", value: "audit@acme.com" }], bcc: [], from: "", messages: [{ ...MESSAGE, locale: "fr", subject: "Bonjour" }, { ...MESSAGE, locale: "en", subject: "To review" }] };
const workflowFact = (over: Partial<TenantFacts["workflows"][number]> = {}): TenantFacts["workflows"][number] => ({ name: "Joiner email", enabled: true, trigger: "idn:identity-created", events: ["joiner"], sure: true, attributes: [], states: [], steps: [], ...over });
const NOTIFIED: TenantFacts = { ...TENANT, workflows: [workflowFact(), workflowFact({ name: "Old", enabled: false, trigger: "SCHEDULED" })], notifications: { sender: "id@acme.com", emails: [EMAIL, { ...EMAIL, id: "isc:workflow:o:Mail", workflow: 1, gated: true, to: [{ kind: "path", value: "$.form.formData.to" }] }], templates: [TEMPLATE, { ...TEMPLATE, key: "digest", name: "Digest", description: "Daily digest", mediums: [], cc: [], messages: [] }], standard: [{ key: "pw", name: "Password changed" }] } };

test("notifications: what the tenant says is read, the rest is asked, the untouched ones are one sentence", () => {
  const n = notificationsFromTenant(NOTIFIED, t);
  assert.deepEqual(n.items.map((x) => [x.name, x.when, x.to, x.cc, x.channels, x.enabled, x.status]), [
    ["Joiner email", "When an identity is created", "Manager", "", "Email", true, "read"],
    ["Old", "On a schedule: see the background schedules", "to", "", "Email", false, "toConfirm"],
    ["Reviewer", "When a request waits.", "Reviewer", "audit@acme.com", "Email, Teams", true, "read"],
    ["Digest", "Daily digest", "", "", "Not sent", false, "toConfirm"],
  ]);
  assert.equal(n.items[1].question.split("\n").length, 3);
  assert.ok(n.items[0].messages[0].subject === "Welcome [name]" && n.items[0].messages[0].platform.includes("name = $.getIdentity.name"));

  const { spec, matrix } = saved(draftFromTenant(NOTIFIED, t, "en"));
  const text = JSON.stringify(buildDocument(spec, matrix, t, "today"));
  assert.ok(!text.includes("specifications."), "missing translation");
  assert.ok(text.includes(". Notifications") && text.includes(".3 Reviewer") && text.includes("To review") && !text.includes("Bonjour") && text.includes("1 notification not listed here"));
  // Le chemin exact d'une variable ne sert qu'à la configuration.
  assert.ok(!text.includes("$.getIdentity") && openPoints(spec, matrix, t).filter((p) => p.section === "notifications").length === 2);
});

test("notifications: describing a standard one and reading again lose nothing written by hand", () => {
  const read = notificationsFromTenant(NOTIFIED, t);
  const described = describeStandard(read, "pw", t);
  assert.deepEqual([described.standard.length, described.items.at(-1)!.name], [0, "Password changed"]);
  assert.deepEqual(removeNotification(described, "mine:pw"), read);
  const current = { ...described, items: described.items.map((x) => ({ ...x, ...point("confirmed") })) };
  const changed = { ...read, items: read.items.slice(0, 3).map((x, i) => (i === 1 ? { ...x, to: "HR" } : x)) };
  const next = mergeNotifications(current, changed, false);
  assert.deepEqual(next.items.map((x) => [x.name, x.status]), [["Joiner email", "confirmed"], ["Old", "toConfirm"], ["Reviewer", "confirmed"], ["Password changed", "confirmed"]]);
  assert.equal(next.standard.length, 0);
  // Une lecture incomplète ne retire rien.
  assert.equal(mergeNotifications(current, { ...emptyNotifications() }, true).items.length, 5);
});

type ProcessStep = TenantFacts["processes"]["workflows"][number]["steps"][number];
const processStep = (id: string, kind: ProcessStep["kind"], text: string, after: string[], extra: Partial<ProcessStep> = {}): ProcessStep => ({ id, kind, name: id, text, who: [], each: false, after: after.map((step) => ({ step, when: [] })), ...extra });
const starter = [{ kind: "starter" as const, value: "" }];
const PROCESSES: TenantFacts = {
  ...TENANT,
  workflows: [workflow("Name change", [], { trigger: "idn:interactive-process-launched" }), workflow("Extend", [], { trigger: "EXTERNAL", enabled: false }), workflow("Log request", [], { trigger: "idn:access-request-post-approval" })],
  processes: {
    workflows: [
      {
        id: "isc:process:w1", workflow: 0, description: "", start: "launcher", startForm: "", launchers: [{ name: "Change my name", enabled: true }],
        steps: [
          processStep("Form", "form", "New name", [""], { who: starter }),
          processStep("Write", "http", "hr.acme.com", ["HR", "Form"]),
          processStep("HR", "approval", "", [], { after: [{ step: "Form", when: [{ path: "$.f.reason", label: "Reason", op: "StringEquals", value: "correction", not: true }] }] }),
          processStep("Mail", "email", "Done", ["Write"], { who: starter }),
        ],
        forms: [{ id: "f1", name: "New name", conditions: false, fields: [{ label: "Reason", type: "SELECT", options: ["Marriage", "Correction"], required: true }] }],
      },
      { id: "isc:process:w2", workflow: 1, description: "", start: "external", startForm: "", launchers: [], steps: [processStep("Check", "form", "", [""], { who: [{ kind: "identity", value: "x" }] })], forms: [] },
    ],
    request: {
      config: { others: "manager", blocksConflicts: true },
      approvals: [{ approvers: [{ type: "MANAGER", name: "" }, { type: "GOVERNANCE_GROUP", name: "IT Security" }], access: ["VPN", "SAP"] }, { approvers: [], access: ["Printer"] }],
      entitlements: null, requestable: 3, comments: 1, endDates: 0, forms: [],
      settings: { reminder: { after: "3", max: "2" }, escalation: null, timeout: { after: "30", approves: false }, fallback: null },
      workflows: [{ workflow: 2, after: true }],
    },
  },
};

test("standard processes: sound flows, from top to bottom", () => {
  for (const p of standardProcesses(t)) {
    checkFlow(p.flow, p.name);
    assert.ok(p.flow.steps.every((s) => p.flow.links.some((l) => l.from === s.id || l.to === s.id)), p.name);
  }
});

test("tenant processes: what the tenant says is read, the rest is asked, the usual ones it lacks stay empty", () => {
  const read = processesFromTenant(PROCESSES, t);
  assert.ok(!JSON.stringify(read).includes("specifications."), "missing translation");
  for (const p of read) checkFlow(p.flow, p.name);
  assert.deepEqual(read.map((p) => [p.name, p.enabled, p.missing]), [["Name change", true, false], ["Extend", false, false], ["Access request", true, false], ["Email change", true, true], ["Contractor becomes employee", true, true], ["Employee becomes contractor", true, true], ["Contract extension", true, true]]);
  const [name, extend, request, email] = read;
  assert.equal(name.startsFrom, "The Launchpad of SailPoint ISC: Change my name");
  assert.deepEqual([name.startedBy, name.approvedBy, name.lifecycle, name.status], ["", "", "", "toConfirm"]);
  // « Write » est atteinte sans condition par une branche : elle a toujours lieu.
  assert.deepEqual(name.flow.steps.map((s) => [s.name, s.lane, s.condition, s.status]), [["Fills in “New name”", "people", "", "read"], ["HR", "people", "Reason is not correction", "toConfirm"], ["Write", "platform", "", "read"], ["Told: The person who started it", "people", "", "read"]]);
  assert.deepEqual(name.forms[0].rows, [["Reason", "List: Marriage, Correction", "Yes"]]);
  assert.ok(extend.question.startsWith("This process is disabled on the tenant."));
  assert.deepEqual(extend.flow.steps.map((s) => s.status), ["toConfirm", "toConfirm"]);
  assert.deepEqual(request.flow.steps.map((s) => [s.name || s.action, s.status]), [["Asks for an access", "read"], ["Checks for conflicts", "read"], ["Approval by manager, then IT Security", "read"], ["No approver", "toConfirm"], ["Reminds and escalates", "toConfirm"], ["Gives the access", "read"], ["Log request", "read"]]);
  assert.equal(request.approvedBy, "Manager, then IT Security (2 access items)\nNo approver (1 access)");
  assert.deepEqual(request.forms[0].rows.map((r) => r[2]), ["Yes", "For 1 of 3", "No"]);
  assert.deepEqual([email.flow.steps, email.forms, email.startedBy], [[], [], ""]);
  // Un workflow devenu processus n'est plus « sans événement ».
  assert.ok(!lifecycleFindings(PROCESSES, t).flat().join().includes("Name change"));
  // Workflows non lus : rien ne prouve qu'un processus manque.
  assert.ok(processesFromTenant({ ...TENANT, workflows: [], failed: ["isc.workflows.list"] }, t).every((p) => !p.missing && p.status === "toConfirm"));
});

test("processes read again: answers and hand-made ones stay, an unread one is only dropped when the reading is whole", () => {
  const read = processesFromTenant(PROCESSES, t);
  const mine = read.map((p) => (p.id === "isc:process:w1" ? { ...p, startedBy: "HR", ...point("confirmed") } : p));
  const hand = { ...standardProcesses(t)[1], id: "mine" };
  const again = mergeProcesses([...mine, hand], read, false);
  assert.deepEqual([again[0].startedBy, again[0].status], ["HR", "confirmed"]);
  assert.ok(again.some((p) => p.id === "mine"));
  assert.equal(again.length, read.length + 1);
  // Une étape changée sur le tenant : la confirmation tombe, la réponse reste.
  const changed = read.map((p, i) => (i ? p : { ...p, flow: { ...p.flow, steps: p.flow.steps.slice(0, 2), links: [] } }));
  assert.deepEqual([mergeProcesses(mine, changed, false)[0].startedBy, mergeProcesses(mine, changed, false)[0].status], ["HR", "toConfirm"]);
  const without = read.filter((p) => p.id !== "isc:process:w2");
  assert.deepEqual([true, false].map((partial) => mergeProcesses(mine, without, partial).some((p) => p.id === "isc:process:w2")), [true, false]);
  // Le modèle de demande d'accès laisse la place à celle du tenant ; les autres modèles restent.
  assert.deepEqual(mergeProcesses(standardProcesses(t), read, false).map((p) => p.name).sort(), ["Access request", "Contract extension", "Contractor becomes employee", "Email change", "Employee becomes contractor", "Extend", "Name change", "Name change"]);
});

test("document: one sub-section per process, its open points under its name", () => {
  const draft = standardDraft(t);
  draft.content.processes = processesFromTenant(PROCESSES, t);
  const { spec, matrix } = saved(draft);
  const { blocks } = buildDocument(spec, matrix, t, "today");
  const headings = blocks.flatMap((b) => (b.kind === "heading" ? [b.text] : []));
  assert.ok(headings.includes("7. Business processes") && headings.includes("7.1 Name change") && headings.includes("8. Notifications"));
  assert.ok(!JSON.stringify(blocks).includes("specifications."), "missing translation");
  assert.ok(openPoints(spec, matrix, t).some((p) => p.section === "processes" && p.text === "Name change: Who approves?"));
});

test("workflow conditions read as words, and the other branch as their contrary", () => {
  const c = (op: string, not = false, label = "Days", value = "5") => conditionText([{ path: "$.trigger.x", label, op, value, not }], t);
  assert.deepEqual([c("TimestampGreaterThan", false, "End", "2027-01-01T00:00:00Z"), c("TimestampGreaterThan", true, "End", "2027-01-01T00:00:00Z")], ["End is after 2027-01-01", "End is 2027-01-01 or before"]);
  assert.deepEqual([c("NumericGreaterThan"), c("NumericGreaterThan", true), c("NumericGreaterThanEquals"), c("IsPresent"), c("IsPresent", true), c("StringMatches"), c("StringMatches", true)], ["Days is above 5", "Days is 5 or less", "Days is 5 or more", "Days is filled in", "Days is empty", "Days matches 5", "not: Days matches 5"]);
});

const ACCESS: TenantFacts["access"] = {
  sso: { enabled: true, valid: true, bypass: false, platform: { entityId: "https://acme/sp", replyUrl: "https://acme/saml" }, provider: { entityId: "https://sts.windows.net/x/", loginUrl: "https://login.microsoftonline.com/x/saml2", expires: "2099-03-14", attribute: "email", nameId: "", createsUnknown: false } },
  session: { idle: 30, max: 720 },
  lockout: { attempts: 5, duration: 15, window: 5 },
  network: { ranges: [], countries: ["FR"], allowed: true },
  profiles: [{ id: "a1", name: "Contractors", type: "PTA", application: "AD", strong: true, blocksOutside: true, blocksCountries: false }],
  roles: [
    { key: "ORG_ADMIN", name: "Admin", description: "", rights: [], custom: false, draft: false, people: 7 },
    { key: "HELPDESK", name: "Helpdesk", description: "", rights: [], custom: false, draft: false, people: 0 },
    { key: "c1", name: "Auditor", description: "", rights: ["Identities"], custom: true, draft: false, people: null },
  ],
};

test("access: what the tenant says is read, who and why are asked", () => {
  const a = accessFromTenant({ ...TENANT, host: "acme.identitynow.com", access: ACCESS }, t, "en");
  assert.equal(a.provider, "Microsoft Entra ID");
  assert.deepEqual(a.signIns.map((r) => [r.name, r.cells[0], r.cells[1], r.status]), [
    ["People with a Microsoft Entra ID account", "Single sign-on", "", "read"],
    ["Administrators, without Microsoft Entra ID", "Password of SailPoint ISC, second factor", "", "toConfirm"],
    ["Contractors", "Password of AD, second factor", "Blocked", "toConfirm"],
  ]);
  assert.deepEqual(a.exchange.filter((r) => r.status === "toConfirm").map((r) => r.cells), [["Valid until March 14, 2099", "Microsoft Entra ID"]]);
  assert.deepEqual(a.rules.map((r) => [r.cells[0], r.status]), [["Closed after 30 minutes", "read"], ["12 hours", "read"], ["Locked for 15 minutes after 5 attempts in 5 minutes", "read"], ["No range defined", "toConfirm"], ["Only France", "read"]]);
  assert.deepEqual(a.roles.map((r) => [r.name, ...r.cells, r.status]), [["Administrator", "Everything, settings included", "7", "", "toConfirm"], ["Auditor", "Identities", "", "", "toConfirm"]]);
  assert.deepEqual(a.unusedRoles, ["Helpdesk"]);
  const off = accessFromTenant({ ...TENANT, access: { ...ACCESS, sso: { ...ACCESS.sso!, enabled: false } } }, t, "en");
  assert.deepEqual([off.provider, off.signIns.map((r) => r.status), off.exchange.length], ["", ["read"], 2]);
  assert.equal(providerName("https://idp.acme.com/x"), "idp.acme.com");
  assert.ok(signInSvg("<b>", t).svg.includes("&lt;b&gt;"));
});

test("access read again: answers stay, an unread part changes nothing", () => {
  const read = (access: TenantFacts["access"]) => accessFromTenant({ ...TENANT, access }, t, "en");
  const answered = read(ACCESS);
  answered.roles[0] = { ...answered.roles[0], ...point("confirmed"), cells: [answered.roles[0].cells[0], "7", "IAM team"] };
  answered.roles.push({ id: "mine", name: "Ours", cells: ["", "", ""], custom: false, platform: "", ...point("confirmed") });
  const next = mergeAccess(answered, read({ ...ACCESS, roles: [{ ...ACCESS.roles![0], people: 5 }] }));
  assert.deepEqual(next.roles.map((r) => [r.name, r.cells[1], r.cells[2], r.status]), [["Administrator", "5", "IAM team", "confirmed"], ["Ours", "", "", "confirmed"]]);
  const unread = mergeAccess(answered, read({ ...NO_ACCESS, session: ACCESS.session }));
  assert.deepEqual({ ...unread, exchange: [] }, { ...answered, exchange: [] });
  assert.deepEqual(unread.exchange.map((r) => r.id).sort(), answered.exchange.map((r) => r.id).sort());
});

test("document: the access section shows its tables and questions, and disappears when empty", () => {
  const draft = standardDraft(t);
  draft.content.access = accessFromTenant({ ...TENANT, access: ACCESS }, t, "en");
  const headings = () => {
    const { spec, matrix } = saved(draft);
    const { blocks } = buildDocument(spec, matrix, t, "today");
    assert.ok(!JSON.stringify(blocks).includes("specifications."), "missing translation");
    return blocks.flatMap((b) => (b.kind === "heading" ? [b.text] : b.kind === "image" ? ["drawing"] : []));
  };
  const all = headings();
  assert.deepEqual(all.slice(all.indexOf("3. Accessing the IGA"), all.indexOf("4. Branding")), ["3. Accessing the IGA", "3.1 How people sign in", "drawing", "3.2 What the two teams exchange", "3.3 Sign-in rules", "3.4 Platform roles"]);
  draft.content.access = EMPTY_ACCESS;
  assert.ok(headings().includes("3. Branding"));
});

/** En-tête PNG de la taille voulue : seul lui est lu. */
const png = (width: number, height: number) => {
  const size = (n: number) => String.fromCharCode((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  return `data:image/png;base64,${btoa(`\x89PNG\r\n\x1a\n\0\0\0\rIHDR${size(width)}${size(height)}\x08\x02\0\0\0`)}`;
};
const NO_COLOURS = { navigation: "", button: "", link: "" };
const BRANDS: NonNullable<TenantFacts["branding"]> = [
  { name: "default", productName: "Acme Access", message: "", sender: "a@acme.com", light: { navigation: "#0B3B47", button: "#E07B1A", link: "#0B6E7F" }, dark: { navigation: "#06242C", button: "", link: "#7CC7D4" }, logo: { file: "acme.png", image: png(300, 60) }, darkLogo: null },
  { name: "renewables", productName: "Renewables", message: "Hi", sender: "b@acme.com", light: { navigation: "#1F5B3A", button: "#2E7D4F", link: "" }, dark: NO_COLOURS, logo: { file: "r.png", image: "" }, darkLogo: null },
];
const branded = (branding: TenantFacts["branding"]) => brandingFromTenant({ ...TENANT, branding }, t);

test("branding: colours that hide white text and logos SailPoint refuses", () => {
  assert.deepEqual([hexOf("0074d9"), hexOf("#0074D9"), hexOf("blue"), hexOf("#fff")], ["#0074D9", "#0074D9", "", ""]);
  assert.deepEqual([isHardToRead("button", "#E07B1A"), isHardToRead("button", "#0B3B47"), isHardToRead("link", "#E07B1A"), isHardToRead("navigation", "")], [true, false, false, false]);
  assert.deepEqual(pngSize(png(300, 60)), { width: 300, height: 60 });
  assert.equal(pngSize("data:image/png;base64,PGh0bWw+"), null);
  assert.deepEqual([logoProblem(png(300, 60), 1000), logoProblem(png(900, 100), 1000), logoProblem(png(800, 100), 150 * 1024), logoProblem("data:image/png;base64,PGh0bWw+", 10)], [null, "tooWide", "tooBig", "notPng"]);
});

test("branding: what is set is read, what is missing or unknown is asked", () => {
  const [first, second] = branded(BRANDS);
  const asked = (b: typeof first) => b.elements.filter((e) => e.status === "toConfirm").map((e) => e.key);
  assert.deepEqual([first.name, first.address, first.status], ["Default", `https://${TENANT.host}`, "read"]);
  assert.deepEqual(asked(first), ["logo", "button", "message", "badge"]);
  // Aucun mode sombre : une seule question, pas une par couleur ; le badge n'existe que sur la marque par défaut.
  assert.deepEqual(asked(second), ["logo", "link"]);
  assert.ok(second.status === "toConfirm" && second.question.includes("No identity profile") && second.who.includes("renewables"));
  assert.deepEqual([null, []].map((none) => branded(none)[0].id), ["standard-default", "standard-default"]);
});

test("branding read again: answers, a logo added by hand and hand-made brands stay", () => {
  const answer = (b: ReturnType<typeof branded>[number], key: "badge" | "button" | "logo", patch: object) => ({ ...b, elements: b.elements.map((e) => (e.key === key ? { ...e, ...point("confirmed"), ...patch } : e)) });
  const [first, second] = branded(BRANDS);
  const mine = newBrand("uuid", "Ours", t);
  const current = [answer(answer(first, "badge", { light: "Production" }), "button", {}), { ...answer(second, "logo", { light: "sent.png" }), address: "https://r.acme.com", ...point("confirmed"), logos: { light: png(10, 10), dark: "" } }, mine];
  assert.deepEqual(mergeBranding(current, branded(BRANDS)), current);
  assert.equal(mergeBranding(current, branded(null)), current);
  const changed = mergeBranding(current, branded([{ ...BRANDS[0], light: { ...BRANDS[0].light, button: "#A85B10" } }]));
  assert.deepEqual(changed.map((b) => b.name), ["Default", "Ours"]);
  assert.deepEqual([elementOf(changed[0], "button")!.light, elementOf(changed[0], "button")!.status, elementOf(changed[0], "badge")!.light], ["#A85B10", "toConfirm", "Production"]);
  // Le modèle rempli à la main puis lu : la réponse sur le badge, que l'API ne donne pas, reste.
  const template = standardBranding(t).map((b) => answer(b, "badge", { light: "Test" }));
  assert.equal(elementOf(mergeBranding(template, branded(BRANDS))[0], "badge")!.light, "Test");
});

test("document: one part per brand, with colours, logos and questions", () => {
  const draft = standardDraft(t);
  const build = () => {
    const { spec, matrix } = saved(draft);
    const { blocks } = buildDocument(spec, matrix, t, "today");
    assert.ok(!JSON.stringify(blocks).includes("specifications."), "missing translation");
    return { blocks, headings: blocks.flatMap((b) => (b.kind === "heading" ? [b.text] : [])), points: openPoints(spec, matrix, t).filter((p) => p.section === "branding") };
  };
  draft.content.branding = branded(BRANDS);
  const two = build();
  assert.deepEqual(two.headings.filter((h) => h.startsWith("4.")), ["4. Branding", "4.1 Default", "4.2 renewables"]);
  assert.ok(two.blocks.some((b) => b.kind === "table" && b.rows.flat().some((c) => typeof c === "object" && c.color === "#0B3B47")));
  assert.ok(two.blocks.some((b) => b.kind === "image" && b.label === "Logo"));
  assert.equal(two.points.length, 4 + 1 + 2);
  draft.content.branding = branded([BRANDS[0]]);
  const one = build();
  assert.deepEqual([one.headings.filter((h) => h.startsWith("4.")), one.points.length], [["4. Branding"], 4]);
  assert.equal(logosSvg(branded(BRANDS)[1]), null);
  draft.content.branding = [];
  assert.ok(build().headings.includes("4. Identity model"));
});

const CAMPAIGN: NonNullable<TenantFacts["reviews"]["campaigns"]>[number] = { id: "1", name: "Managers", type: "MANAGER", description: "", owner: "Claire", scheduled: true, deadline: "P2W", filter: "", sources: [], orphans: false, search: null, roles: [], roleQuery: "", reviewer: null, remediator: "", emails: true, autoRevoke: false, comments: "NO_DECISIONS", endDateComments: false };
const SEARCH: NonNullable<TenantFacts["reviews"]["searches"]>[number] = { id: "a", name: "Leavers", description: "Who left?", query: "x", indices: ["identities"], columns: ["Name", "Manager"] };
const SUBSCRIPTION: NonNullable<TenantFacts["reviews"]["subscriptions"]>[number] = { id: "b", name: "", description: "", search: "a", recipients: ["Sam"], unnamed: 0, enabled: true, sendsEmpty: false, showsResults: false };
const POLICY: NonNullable<TenantFacts["reviews"]["policies"]>[number] = { id: "p", name: "Pay", description: "", enforced: true, scheduled: true, summary: { days: { kind: "weekdays", values: [5] }, months: null, time: { kind: "times", times: ["18:00"] } }, timeZone: "Europe/Paris", recipients: [], unnamed: 2, sendsEmpty: false };
const plan = (id: string, name: string): TenantFacts["schedules"][number] => ({ id, category: "campaign", name, summary: { days: { kind: "weekdays", values: [1] }, months: null, time: { kind: "times", times: ["07:00"] } }, timeZone: "", enabled: true, ended: false, platform: "WEEKLY" });
const REVIEWED: TenantFacts = {
  ...TENANT,
  schedules: [plan("isc:campaign:1", "Managers"), plan("isc:campaign:2", "Orphans"), plan("isc:search:b", "Leavers")],
  contracts: [{ ...CONTRACT, id: "w", name: "AD", writes: true, schema: null }, { ...CONTRACT, id: "r", name: "Badges", writes: false, schema: null }, { ...CONTRACT, id: "h", name: "HR", writes: false, access: [], schema: { attributes: [], accountId: "id", accountName: "id" } }],
  reviews: { campaigns: [CAMPAIGN, { ...CAMPAIGN, id: "2", name: "Orphans", type: "SOURCE_OWNER", orphans: true, sources: ["AD"] }, { ...CAMPAIGN, id: "3", name: "Admins", type: "SEARCH", scheduled: false, autoRevoke: true, emails: false, search: { people: false, query: "privileged:true", selected: 0, limited: false } }], searches: [SEARCH, { ...SEARCH, id: "c", name: "Departments" }], subscriptions: [SUBSCRIPTION], policies: [POLICY, { ...POLICY, id: "q", name: "Buy", scheduled: false }] },
};

test("certifications: settings are read, what the tenant cannot say is asked once", () => {
  assert.deepEqual(["P2W", "P30D", "P1M", "P1M1W", "PT4H"].map((x) => durationText(x, t)), ["14 days", "30 days", "1 month", "1 month, 7 days", "PT4H"]);
  const { campaigns, removals } = certificationsFromTenant(REVIEWED, t, "en");
  assert.ok(!JSON.stringify(campaigns).includes("specifications."), "missing translation");
  const [managers, orphans, admins] = campaigns;
  assert.deepEqual(managers.rows.filter((r) => r.status === "toConfirm").map((r) => r.id), ["isc:start", "isc:left"]);
  assert.deepEqual(orphans.rows.filter((r) => r.status === "toConfirm"), []);
  assert.deepEqual([settingOf(managers, "when")!.cells[0], settingOf(managers, "none")!.cells[0], settingOf(orphans, "what")!.cells[0]], ["Mon · 07:00", "The campaign’s owner", "Accounts linked to nobody: AD"]);
  // Une recherche sans description et sans personne désignée : on le demande, on ne l'invente pas.
  assert.deepEqual(admins.rows.filter((r) => r.status === "toConfirm").map((r) => r.id), ["isc:what", "isc:who", "isc:when", "isc:left", "isc:mail"]);
  assert.deepEqual([settingOf(admins, "who")!.cells[0], settingOf(admins, "what")!.platform], ["", "type: SEARCH\nquery: privileged:true"]);
  // HR ne donne aucun droit : rien à y refuser.
  assert.deepEqual(removals.map((r) => [r.name, r.status]), [["AD", "read"], ["Badges", "toConfirm"]]);
  const none = (value: [] | null) => certificationsFromTenant({ ...REVIEWED, reviews: { ...NO_REVIEWS, campaigns: value } }, t, "en").campaigns;
  assert.deepEqual([none([]), none(null)].map((c) => [c[0].id, c[0].rows[0].status]), [["isc:none", "toConfirm"], ["standard-unread", "toConfirm"]]);
});

test("reporting: what is sent, what is turned off, and what nobody receives", () => {
  const read = reportingFromTenant(REVIEWED, t, "en");
  assert.ok(!JSON.stringify(read).includes("specifications."), "missing translation");
  assert.deepEqual(read.sent.map((r) => [r.name, r.cells[1], r.cells[2], r.status]), [["Leavers", "Mon · 07:00", "Sam", "read"], ["Pay", "Fri · 18:00 (Europe/Paris)", "2 people SailPoint does not name", "toConfirm"]]);
  assert.equal(read.sent[0].cells[3], "Name\nManager");
  assert.deepEqual(read.taken.map((r) => r.id), ["isc:search:c", "isc:policies", "isc:audit", "isc:campaigns"]);
  assert.deepEqual(read.history.map((r) => r.status), ["read", "read", "toConfirm"]);
  const off = reportingFromTenant({ ...REVIEWED, reviews: { ...REVIEWED.reviews, subscriptions: [{ ...SUBSCRIPTION, enabled: false, search: "gone", name: "Old" }] } }, t, "en").sent[0];
  assert.deepEqual([off.name, off.cells[1], off.status], ["Old", "Turned off.\nIts schedule: Mon · 07:00", "toConfirm"]);
  assert.deepEqual(reportingFromTenant({ ...REVIEWED, reviews: { campaigns: [], searches: [], subscriptions: [], policies: [] } }, t, "en").sent.map((r) => r.id), ["isc:none"]);
});

test("reviews read again: answers and hand-made lines stay, an unread part changes nothing", () => {
  const read = certificationsFromTenant(REVIEWED, t, "en");
  const agreed = { ...read, campaigns: [...read.campaigns.map((c) => ({ ...c, rows: c.rows.map((r) => ({ ...r, ...point("confirmed") })) })), { id: "mine", name: "Mine", rows: [] }] };
  const changed = certificationsFromTenant({ ...REVIEWED, reviews: { ...REVIEWED.reviews, campaigns: [{ ...CAMPAIGN, deadline: "P30D" }] } }, t, "en");
  const again = mergeCertifications(agreed, changed);
  assert.deepEqual(again.campaigns.map((c) => c.id), ["isc:1", "mine"]);
  assert.deepEqual(again.campaigns[0].rows.filter((r) => r.status !== "confirmed").map((r) => r.id), ["isc:time"]);
  // Une réponse que le tenant ne peut pas donner reste, tant que son réglage est le même.
  const answered = { ...read, campaigns: read.campaigns.map((c) => ({ ...c, rows: c.rows.map((r) => (r.id === "isc:what" ? { ...r, cells: ["Administrators"], ...point("confirmed") } : r)) })) };
  const query = (q: string) => mergeCertifications(answered, certificationsFromTenant({ ...REVIEWED, reviews: { ...REVIEWED.reviews, campaigns: [{ ...CAMPAIGN, id: "3", type: "SEARCH", search: { people: false, query: q, selected: 0, limited: false } }] } }, t, "en")).campaigns[0].rows[0].cells[0];
  assert.deepEqual([query("privileged:true"), query("*")], ["Administrators", "Access found by a search"]);
  const unread = { ...REVIEWED, reviews: NO_REVIEWS };
  assert.deepEqual(mergeCertifications(agreed, certificationsFromTenant(unread, t, "en")).campaigns, agreed.campaigns);

  const reports = reportingFromTenant(REVIEWED, t, "en");
  const mine = { ...reports, sent: reports.sent.map((r) => (r.name === "Pay" ? { ...r, cells: ["Who can buy and pay?", ...r.cells.slice(1)], ...point("confirmed") } : r)), history: reports.history.map((r) => (r.id === "standard-copy" ? { ...r, cells: ["10 years"], ...point("confirmed") } : r)) };
  assert.deepEqual(mergeReporting(mine, reports), mine);
  assert.deepEqual(mergeReporting(mine, reportingFromTenant(unread, t, "en")).sent, mine.sent);
});

test("document: certifications and reporting, with their questions, then nothing when empty", () => {
  const { spec, matrix } = saved(draftFromTenant(REVIEWED, t, "en"));
  const headings = () => buildDocument(spec, matrix, t, "today").blocks.flatMap((b) => (b.kind === "heading" ? [b.text.replace(/^\d+/, "n")] : []));
  const found = headings();
  assert.deepEqual(found.slice(found.indexOf("n. Certifications"), found.indexOf("n. Background schedules")), ["n. Certifications", "n.1 Managers", "n.2 Orphans", "n.3 Admins", "n.4 When access is refused", "n. Reporting", "n.1 Sent by email", "n.2 Taken when needed", "n.3 How long events are kept"]);
  assert.ok(!JSON.stringify(buildDocument(spec, matrix, t, "today")).includes("privileged:true"));
  assert.equal(openPoints(spec, matrix, t).filter((p) => p.section === "certifications").length, 2 + 5 + 1);
  spec.content.certifications = { campaigns: [], removals: [] };
  spec.content.reporting = { sent: [], taken: [], history: [] };
  assert.ok(!headings().some((h) => /Certifications|Reporting/.test(h)));
});
