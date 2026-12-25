import { test } from "node:test";
import assert from "node:assert/strict";
import i18next from "i18next";
import en from "../../i18n/locales/en.json";
import type { Connection, System } from "../types";
import { draftFromTenant, standardDraft } from "./draft";
import { buildDocument, openPoints, type SpecMatrix } from "./document";
import { point, type Specification, type SpecificationDraft, type TenantFacts } from "./types";

await i18next.init({ lng: "en", resources: { en: { translation: en } }, interpolation: { escapeValue: false } });
const t = i18next.t;

/** Matrice telle que la base la rend : des identifiants à la place des noms. */
function saved(draft: SpecificationDraft): { spec: Specification; matrix: SpecMatrix } {
  const base = { matrixId: "m", createdAt: "", updatedAt: "" };
  const zones = draft.matrix.zones.map((z) => ({ ...base, id: z.name, name: z.name, color: z.color, parentId: null }));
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
  // 1 cluster, 5 flux, 2 systèmes sans zone (une ligne), 11 attributs.
  assert.equal(openPoints(spec, matrix, t).length, 18);
});

test("tenant draft: facts are marked as read, unknowns become questions", () => {
  const facts: TenantFacts = {
    classification: "production",
    tenantName: "acme",
    host: "acme.identitynow.com",
    failed: [],
    clusters: [{ name: "acme-prod", appliances: [{ name: "VA-01", address: "10.0.0.1" }] }],
    sources: [
      { name: "AD", type: "Active Directory - Direct", cluster: "acme-prod", file: false, endpoints: [{ host: "dc01.acme.com", port: "636", protocol: "LDAPS" }, { host: "10.0.1.2", port: "636", protocol: "LDAPS" }, { host: "iqs.acme.com", port: "5051", protocol: "TLS", iqService: true }] },
      { name: "Custom", type: "Web Services", cluster: null, file: false, endpoints: [] },
      { name: "Contractors", type: "DelimitedFile", cluster: null, file: true, endpoints: [] },
    ],
    profiles: [{ id: "p1", name: "Employees", source: "HR" }],
    attributes: [
      { key: "firstname", name: "First name", rules: { p1: { steps: [{ key: "visualizer.isc.explain.accountAttribute", params: { label: "HR.FIRST" } }], nested: false } } },
      { key: "state", name: "State", rules: { p1: { steps: [{ key: "visualizer.isc.explain.rule", params: { name: "LCS" } }], nested: false, rule: "LCS" } } },
    ],
    transforms: 0,
    customRules: ["LCS"],
  };
  const draft = draftFromTenant(facts, t);
  assert.deepEqual(draft.matrix.connections.map((c) => `${c.source}>${c.destination}:${c.protocol} ${c.port}`), ["VA cluster acme-prod>SailPoint ISC:HTTPS 443", "VA cluster acme-prod>AD:LDAPS 636", "VA cluster acme-prod>IQService:TLS 5051", "SailPoint ISC>Custom:? ?"]);
  assert.deepEqual(draft.flowPoints.map((p) => p.status), ["read", "read", "read", "toConfirm"]);
  assert.deepEqual(draft.matrix.systems.map((s) => [s.name, s.domain, s.ip]), [["SailPoint ISC", "acme.identitynow.com", null], ["VA cluster acme-prod", null, "10.0.0.1"], ["AD", "dc01.acme.com", "10.0.1.2"], ["IQService", "iqs.acme.com", null], ["Custom", null, null]]);
  assert.deepEqual(draft.content.identityModel.attributes.map((a) => [a.values.p1, a.status]), [["HR: FIRST", "read"], ["Computed by rule “LCS”.", "toConfirm"]]);
  // Les notes techniques servent à la configuration, jamais au document.
  const { spec, matrix } = saved(draft);
  const text = JSON.stringify(buildDocument(spec, matrix, t, "today"));
  assert.ok(!text.includes("custom code"));
  // « Custom » n'a pas de cluster : le document dit que le cloud s'y connecte directement.
  assert.ok(text.includes("connects directly to 1 system,"));
});

test("document: a flow with no saved status stays to confirm, and the table shows it", () => {
  const { spec, matrix } = saved(standardDraft(t));
  spec.content.architecture = { clusters: spec.content.architecture.clusters.map((c) => ({ ...c, ...point("confirmed") })), flows: { c0: point("confirmed") } };
  spec.content.identityModel.attributes = spec.content.identityModel.attributes.map((a) => ({ ...a, ...point("confirmed") }));
  assert.equal(openPoints(spec, matrix, t).length, 4 + 1);
  const doc = buildDocument(spec, matrix, t, "1 January 2027");
  assert.equal(doc.subtitle, "Acme. Draft of 1 January 2027, 5 points to confirm.");
  const flows = doc.blocks.find((b) => b.kind === "table" && b.rows.length === 5);
  assert.ok(flows?.kind === "table" && flows.rows[0][4] === "Agreed" && typeof flows.rows[1][4] === "object");
  assert.ok(doc.blocks.some((b) => b.kind === "text" && b.text.includes("no inbound port")));
});
