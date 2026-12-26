import type { TFunction } from "i18next";
import type { Connection, System, Zone } from "@/lib/types";
import { signInSvg } from "./access";
import { elementOf, hexOf, logosSvg, LOOKS, WORDS } from "./branding";
import { appliancesOf, clusterZone, groupFlows, type FlowGroup } from "./clusters";
import { openParts, PART_COLUMNS, partRows, REQUEST_FIELDS } from "./contracts";
import { flowDifferences, stepDetail, stepTitle } from "./flow";
import { isCut } from "./flowSvg";
import { localeName, messageName, messagesIn } from "./notifications";
import { certificationsAreEmpty, openInCampaign, reportColumns, reportingIsEmpty, settingOf } from "./reviews";
import { openInProcess } from "./processes";
import { platformT } from "./platform";
import { ruleName } from "./rules";
import { categoryName, commonZone, sortSchedules } from "./schedules";
import { ACCESS_COLUMNS, ACCESS_LISTS, CONTRACT_PARTS, EVENTS, REPORT_LISTS, point, type FlowStep, type Point, type SpecFlow, type Specification } from "./types";

/**
 * Le document, en blocs neutres : l'aperçu à l'écran et le fichier Word lisent la même liste,
 * ils ne peuvent donc pas diverger. `t` est fixé sur la langue du document.
 */
/** `color` : une pastille devant le texte. */
export type Cell = string | { text: string; warning?: true; color?: string };
export type Block =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "text"; text: string }
  | { kind: "diagram" }
  | { kind: "flow"; flow: SpecFlow; label: string }
  | { kind: "image"; svg: string; width: number; height: number; label: string }
  | { kind: "table"; columns: { label: string; width: number }[]; rows: Cell[][] };
export type SpecDocument = { title: string; subtitle: string; footer: string; blocks: Block[] };

export type SpecMatrix = { zones: Zone[]; systems: System[]; connections: Connection[] };
export type OpenPoint = { section: "architecture" | "contracts" | "access" | "branding" | "identityModel" | "lifecycle" | "processes" | "notifications" | "certifications" | "reporting" | "schedules"; text: string; owner: string };

/** Un flux sans état enregistré (ajouté depuis la matrice, réimporté) reste à confirmer. */
export const flowPoint = (spec: Specification, connectionId: string): Point => spec.content.architecture.flows[connectionId] ?? point("toConfirm");

/** État d'un flux affiché : ce qui reste ouvert pour une appliance l'est pour le cluster. */
export const groupPoint = (spec: Specification, g: FlowGroup): Point => {
  const points = g.connections.map((c) => flowPoint(spec, c.id));
  return points.find((p) => p.status === "toConfirm") ?? points[0];
};

export const addressOf = (s: System | undefined) => [s?.domain, s?.ip].filter(Boolean).join("\n");
const nameAndAddress = (s: System | undefined) => [s?.name ?? "?", addressOf(s)].filter(Boolean).join("\n");
export const portOf = (c: Connection) => (c.port === "?" ? "?" : `${c.protocol} ${c.port}`);

export function openPoints(spec: Specification, matrix: SpecMatrix, base: TFunction): OpenPoint[] {
  const t = platformT(base, spec.platform);
  const out: OpenPoint[] = [];
  const add = (section: OpenPoint["section"], p: Point, fallback: string) => p.status === "toConfirm" && out.push({ section, text: p.question || fallback, owner: p.owner });
  const system = new Map(matrix.systems.map((s) => [s.id, s]));
  for (const c of spec.content.architecture.clusters) {
    add("architecture", c, t("specifications.points.cluster", { name: c.name }));
    if (c.status !== "toConfirm" && appliancesOf(matrix, c).some((s) => !addressOf(s))) out.push({ section: "architecture", text: t("specifications.draft.unknownAddresses", { cluster: c.name }), owner: c.owner });
  }
  for (const g of groupFlows(matrix, spec.content.architecture.clusters)) {
    const c = g.connections[0];
    add("architecture", groupPoint(spec, g), t("specifications.points.flow", { source: g.cluster?.zone.name ?? system.get(c.sourceId)?.name, destination: system.get(c.destinationId)?.name, port: portOf(c) }));
  }
  // La zone d'un cluster regroupe ses appliances ; sa zone réseau est celle qui la contient.
  const floating = spec.content.architecture.clusters.flatMap((c) => clusterZone(matrix, c) ?? []).filter((z) => !z.parentId);
  const unzoned = [...matrix.systems.filter((s) => !s.zoneId), ...floating];
  if (unzoned.length) out.push({ section: "architecture", text: t("specifications.points.zones", { systems: unzoned.map((s) => s.name).join(", ") }), owner: "" });
  for (const c of spec.content.contracts) {
    for (const k of openParts(c)) {
      const name = `${c.name}, ${t(`specifications.contracts.parts.${k}`)}`;
      add("contracts", { ...c.parts[k], question: `${name}: ${c.parts[k].question || t("specifications.points.contract")}` }, "");
    }
  }
  for (const l of ACCESS_LISTS) for (const r of spec.content.access[l]) add("access", { ...r, question: `${r.name}: ${r.question || t("specifications.points.access")}` }, "");
  const { branding } = spec.content;
  for (const b of branding) {
    const several = branding.length > 1;
    // Une seule marque : tout le monde la voit, il n'y a rien à demander sur elle.
    if (several) add("branding", { ...b, question: `${b.name}: ${b.question || t("specifications.points.branding")}` }, "");
    for (const e of b.elements) add("branding", { ...e, question: `${several ? `${b.name}, ` : ""}${t(`specifications.branding.elements.${e.key}`)}: ${e.question || t("specifications.points.branding")}` }, "");
  }
  for (const a of spec.content.identityModel.attributes) add("identityModel", a, t("specifications.points.attribute", { name: a.name }));
  for (const s of spec.content.identityModel.states) add("identityModel", s, t("specifications.points.state", { name: s.name }));
  for (const e of EVENTS) {
    const event = spec.content.lifecycle[e];
    const name = t(`specifications.events.${e}`);
    const ask = (steps: FlowStep[], prefix: string) => steps.forEach((s) => s.status === "toConfirm" && add("lifecycle", { ...s, question: `${prefix}: ${s.question || t("specifications.points.step", { step: stepTitle(s, t) })}` }, ""));
    ask(event.flow.steps, name);
    for (const type of spec.content.identityModel.types) {
      // Une étape copiée du flux commun avec la même question n'est posée qu'une fois.
      const own = event.typeFlows[type.id]?.steps ?? [];
      ask(own.filter((s) => !event.flow.steps.some((x) => x.id === s.id && x.status === "toConfirm" && x.question === s.question)), `${name}, ${type.name}`);
    }
  }
  for (const r of spec.content.rules) add("lifecycle", { ...r, question: r.question || t("specifications.points.rule", { name: r.name }) }, "");
  for (const p of spec.content.processes) {
    add("processes", { ...p, question: `${p.name}: ${p.question || t("specifications.points.process")}` }, "");
    for (const s of p.flow.steps) add("processes", { ...s, question: `${p.name}: ${s.question || t("specifications.points.step", { step: stepTitle(s, t) })}` }, "");
  }
  const { sender, items } = spec.content.notifications;
  if (sender) add("notifications", sender, t("specifications.standard.notifications.sender"));
  for (const n of items) add("notifications", { ...n, question: `${n.name}: ${n.question || t("specifications.points.notification")}` }, "");
  const { certifications, reporting } = spec.content;
  for (const c of certifications.campaigns) for (const r of c.rows) add("certifications", { ...r, question: `${c.name}, ${r.name}: ${r.question || t("specifications.points.access")}` }, "");
  for (const r of certifications.removals) add("certifications", { ...r, question: `${r.name}: ${r.question || t("specifications.points.access")}` }, "");
  for (const l of REPORT_LISTS) for (const r of reporting[l]) add("reporting", { ...r, question: `${r.name}: ${r.question || t("specifications.points.access")}` }, "");
  const schedules = sortSchedules(spec.content.schedules);
  for (const s of schedules) add("schedules", s, t("specifications.points.schedule", { type: categoryName(s.category, t), name: s.name }));
  // Un fuseau inconnu l'est pour toutes : une seule question, pas une par ligne.
  if (schedules.some((s) => !s.timeZone)) out.push({ section: "schedules", text: t("specifications.points.scheduleZone"), owner: "" });
  return out;
}

export function buildDocument(spec: Specification, matrix: SpecMatrix, base: TFunction, date: string): SpecDocument {
  const t = platformT(base, spec.platform);
  const isPlatform = (s: System | undefined) => Boolean(s?.name.startsWith(spec.platform === "isc" ? "SailPoint" : "Saviynt"));
  const d = (key: string, params?: Record<string, string | number>) => t(`specifications.document.${key}`, params);
  const { clusters } = spec.content.architecture;
  const { types, attributes, states } = spec.content.identityModel;
  const { access, branding, certifications, contracts, notifications, processes, reporting, schedules } = spec.content;
  const points = openPoints(spec, matrix, t);
  const system = new Map(matrix.systems.map((s) => [s.id, s]));
  const zoneName = (s: System | undefined) => matrix.zones.find((z) => z.id === s?.zoneId)?.name ?? "?";
  const state = (p: Point): Cell => (p.status === "toConfirm" ? { text: d("status.toConfirm"), warning: true } : d(`status.${p.status}`));

  const blocks: Block[] = [];
  let section = 0;
  const title1 = (text: string) => blocks.push({ kind: "heading", level: 1, text: `${++section}. ${text}` });
  /** Les questions d'un tableau, dessous. Un paragraphe vide sépare deux tableaux, que Word collerait sinon l'un à l'autre. */
  const asked = (rows: (Point & { name: string })[]) => {
    const open = rows.filter((r) => r.status === "toConfirm" && r.question);
    if (open.length) blocks.push({ kind: "text", text: "" }, { kind: "table", columns: [{ label: d("status.toConfirm"), width: 24 }, { label: d("question"), width: 52 }, { label: d("owner"), width: 24 }], rows: open.map((r) => [r.name, { text: r.question, warning: true }, r.owner]) });
  };
  title1(t("specifications.sections.architecture"));
  const countOf = (c: (typeof clusters)[number]) => (clusterZone(matrix, c) ? appliancesOf(matrix, c).length : c.count);
  const appliances = clusters.reduce((n, c) => n + countOf(c), 0);
  const clusterSystems = new Set([...matrix.systems.filter((s) => clusters.some((c) => c.name === s.name)), ...clusters.flatMap((c) => appliancesOf(matrix, c))].map((s) => s.id));
  const targets = new Set(matrix.connections.filter((c) => clusterSystems.has(c.sourceId) && !isPlatform(system.get(c.destinationId))).map((c) => c.destinationId)).size;
  const direct = new Set(matrix.connections.filter((c) => isPlatform(system.get(c.sourceId)) && !clusterSystems.has(c.destinationId)).map((c) => c.destinationId)).size;
  // « Aucun port entrant » n'est écrit que si la matrice le montre.
  const outboundOnly = clusterSystems.size > 0 && !matrix.connections.some((c) => clusterSystems.has(c.destinationId));
  blocks.push({
    kind: "text",
    text: [d("cloud"), appliances > 0 && d("appliances", { count: appliances }), targets > 0 && d("targets", { count: targets }), outboundOnly && d("outbound"), direct > 0 && d("direct", { count: direct })].filter(Boolean).join(" "),
  });
  if (matrix.systems.length) blocks.push({ kind: "diagram" });

  let n = 0;
  if (clusters.length) {
    blocks.push({ kind: "heading", level: 2, text: `${section}.${++n} ${t("specifications.architecture.clusters")}` });
    blocks.push({
      kind: "table",
      columns: [{ label: d("cluster"), width: 30 }, { label: d("count"), width: 15 }, { label: d("addresses"), width: 35 }, { label: d("statusColumn"), width: 20 }],
      rows: clusters.map((c) => [c.name, String(countOf(c)), clusterZone(matrix, c) ? appliancesOf(matrix, c).map((s) => `${s.name}: ${addressOf(s).replace("\n", ", ") || "?"}`).join("\n") : c.addresses, state(c)]),
    });
  }
  if (matrix.connections.length) {
    blocks.push({ kind: "heading", level: 2, text: `${section}.${++n} ${t("specifications.architecture.flows")}` });
    blocks.push({
      kind: "table",
      columns: [{ label: d("source"), width: 26 }, { label: d("destination"), width: 28 }, { label: d("zones"), width: 20 }, { label: d("port"), width: 12 }, { label: d("statusColumn"), width: 14 }],
      rows: groupFlows(matrix, clusters).map((g) => {
        const c = g.connections[0];
        const [from, to] = [system.get(c.sourceId), system.get(c.destinationId)];
        const source = g.cluster ? g.cluster.appliances.map(nameAndAddress).join("\n") : nameAndAddress(from);
        return [source, nameAndAddress(to), d("fromTo", { from: g.cluster?.zone.name ?? zoneName(from), to: zoneName(to) }), portOf(c), state(groupPoint(spec, g))];
      }),
    });
  }

  if (contracts.length) {
    const w = (key: string) => t(`specifications.contracts.${key}`);
    title1(t("specifications.sections.contracts"));
    blocks.push({ kind: "text", text: d("contractsIntro") });
    blocks.push({
      kind: "table",
      columns: [{ label: d("system"), width: 34 }, { label: w("items.type"), width: 28 }, { label: w("items.direction"), width: 20 }, { label: d("statusColumn"), width: 18 }],
      rows: contracts.map((c) => {
        const open = openParts(c).length;
        return [c.name, c.type || "?", c.direction ? w(`directions.${c.direction}`) : "?", open ? { text: t("specifications.openPoints", { count: open }), warning: true } : d(CONTRACT_PARTS.some((k) => c.parts[k].status === "read") ? "status.read" : "status.confirmed")];
      }),
    });
    contracts.forEach((c, i) => {
      blocks.push({ kind: "heading", level: 2, text: `${section}.${i + 1} ${c.name}` });
      CONTRACT_PARTS.forEach((k, j) => {
        const part = c.parts[k];
        const rows = partRows(c, k, t);
        const requests = k === "settings" ? c.requests : [];
        blocks.push({ kind: "heading", level: 3, text: `${section}.${i + 1}.${j + 1} ${w(`parts.${k}`)}${part.status === "toConfirm" ? ` (${d("status.toConfirm").toLowerCase()})` : ""}` });
        if (rows.length) blocks.push({ kind: "table", columns: PART_COLUMNS[k].map((x) => ({ label: w(`columns.${x.key}`), width: x.width })), rows });
        if (requests.length) {
          blocks.push({ kind: "text", text: w("requests") });
          blocks.push({
            kind: "table",
            columns: [{ label: w("columns.order"), width: 10 }, { label: w("columns.operation"), width: 28 }, { label: w("columns.request"), width: 46 }, { label: w("fields.success"), width: 16 }],
            rows: requests.map((r, n) => [String(n + 1), r.name, `${r.method} ${r.url}`.trim(), r.success]),
          });
          for (const r of requests) {
            const fields = REQUEST_FIELDS.filter((x) => x !== "success" && r[x]);
            if (!fields.length) continue;
            // Un paragraphe vide sépare deux tableaux, que Word collerait sinon l'un à l'autre.
            blocks.push({ kind: "text", text: "" });
            blocks.push({ kind: "table", columns: [{ label: r.name, width: 28 }, { label: `${r.method} ${r.url}`.trim(), width: 72 }], rows: fields.map((x) => [w(`fields.${x}`), r[x]]) });
          }
        }
        if (part.note) blocks.push({ kind: "text", text: part.note });
        else if (!rows.length && !requests.length) blocks.push({ kind: "text", text: d("undefined") });
      });
    });
  }

  const accessLists = ACCESS_LISTS.filter((l) => access[l].length || (l === "roles" && access.unusedRoles.length));
  if (accessLists.length) {
    const w = (key: string) => t(`specifications.access.${key}`);
    const WIDTHS = { signIns: [26, 36, 19, 19], exchange: [24, 42, 17, 17], rules: [26, 55, 19], roles: [23, 31, 12, 15, 19] };
    title1(t("specifications.sections.access"));
    const address = access.exchange.find((r) => /^(isc:|standard-)address$/.test(r.id))?.cells[0];
    const intro = [address && d("accessAddress", { address }), access.provider && d("accessProvider", { provider: access.provider })].filter(Boolean).join(" ");
    if (intro) blocks.push({ kind: "text", text: intro });
    accessLists.forEach((l, i) => {
      blocks.push({ kind: "heading", level: 2, text: `${section}.${i + 1} ${w(`lists.${l}.title`)}` });
      if (l === "signIns" && access.provider) blocks.push({ kind: "image", ...signInSvg(access.provider, t), label: w("drawing.title") });
      if (l === "exchange" && access.provider) blocks.push({ kind: "text", text: d("accessExchange", { provider: access.provider }) });
      if (l === "roles") blocks.push({ kind: "text", text: [d("accessRoles"), access.unusedRoles.length > 0 && d("accessUnused", { count: access.unusedRoles.length, names: access.unusedRoles.join(", ") })].filter(Boolean).join(" ") });
      if (!access[l].length) return;
      const columns = [w(`lists.${l}.name`), ...ACCESS_COLUMNS[l].map((c) => w(`columns.${c}`)), d("statusColumn")];
      blocks.push({ kind: "table", columns: columns.map((label, j) => ({ label, width: WIDTHS[l][j] })), rows: access[l].map((r) => [r.name, ...ACCESS_COLUMNS[l].map((_, j) => r.cells[j] || "–"), state(r)]) });
      asked(access[l]);
    });
  }

  if (branding.length) {
    const w = (key: string) => t(`specifications.branding.${key}`);
    const several = branding.length > 1;
    title1(t("specifications.sections.branding"));
    blocks.push({ kind: "text", text: [d("brandingIntro"), several && w("brands.hint")].filter(Boolean).join(" ") });
    if (several) {
      blocks.push({ kind: "table", columns: [{ label: w("brand"), width: 21 }, { label: w("who"), width: 27 }, { label: w("address"), width: 35 }, { label: d("statusColumn"), width: 17 }], rows: branding.map((b) => [b.name, b.who || "–", b.address || "–", state(b)]) });
      asked(branding);
    }
    branding.forEach((b, i) => {
      if (several) blocks.push({ kind: "heading", level: 2, text: `${section}.${i + 1} ${b.name}` });
      const logos = logosSvg(b);
      if (logos) blocks.push({ kind: "image", ...logos, label: w("elements.logo") });
      const value = (text: string): Cell => (hexOf(text) ? { text, color: hexOf(text) } : text || w("notSet"));
      const rows = (keys: typeof LOOKS) => keys.flatMap((k) => elementOf(b, k) ?? []);
      blocks.push({ kind: "table", columns: [{ label: w("element"), width: 19 }, { label: w("modes.light"), width: 19 }, { label: w("modes.dark"), width: 19 }, { label: w("whereColumn"), width: 26 }, { label: d("statusColumn"), width: 17 }], rows: rows(LOOKS).map((e) => [w(`elements.${e.key}`), value(e.light), value(e.dark), w(`where.${e.key}`), state(e)]) });
      blocks.push({ kind: "text", text: "" }, { kind: "table", columns: [{ label: w("element"), width: 21 }, { label: w("value"), width: 36 }, { label: w("whereColumn"), width: 26 }, { label: d("statusColumn"), width: 17 }], rows: rows(WORDS).map((e) => [w(`elements.${e.key}`), e.light || "–", w(`where.${e.key}`), state(e)]) });
      asked(rows([...LOOKS, ...WORDS]).map((e) => ({ ...e, name: w(`elements.${e.key}`) })));
    });
    // Ce que doit respecter un fichier ne sert que si l'un d'eux est encore attendu.
    if (branding.some((b) => elementOf(b, "logo")?.status === "toConfirm")) blocks.push({ kind: "text", text: w("logoRules") });
  }

  title1(t("specifications.sections.identityModel"));
  if (types.length) blocks.push({ kind: "text", text: d("types", { count: types.length, names: types.map((x) => x.name).join(", ") }) });
  if (attributes.length) {
    blocks.push({ kind: "heading", level: 2, text: `${section}.1 ${d("attributes")}` });
    blocks.push({
      kind: "table",
      columns: [{ label: d("attribute"), width: 20 }, ...types.map((x) => ({ label: x.name, width: 64 / types.length })), { label: d("statusColumn"), width: 16 }],
      rows: attributes.map((a) => [a.name, ...types.map((x) => a.values[x.id] || "–"), state(a)]),
    });
  }
  let m = attributes.length ? 1 : 0;
  const calculated = attributes.filter((a) => a.rule);
  if (calculated.length) {
    blocks.push({ kind: "heading", level: 2, text: `${section}.${++m} ${d("calculations")}` });
    blocks.push({ kind: "table", columns: [{ label: d("attribute"), width: 20 }, { label: d("rule"), width: 48 }, { label: d("example"), width: 32 }], rows: calculated.map((a) => [a.name, a.rule, a.example]) });
  }

  if (states.length) {
    blocks.push({ kind: "heading", level: 2, text: `${section}.${++m} ${d("states")}` });
    blocks.push({ kind: "text", text: d("statesIntro", { count: states.length }) });
    blocks.push({
      kind: "table",
      columns: [{ label: d("state"), width: 18 }, { label: d("from"), width: 32 }, { label: d("access"), width: 34 }, { label: d("statusColumn"), width: 16 }],
      rows: states.map((s) => [s.name, s.from || "–", s.access || "–", state(s)]),
    });
  }

  const { rules } = spec.content;
  const ruleTable = (list: typeof rules) => {
    if (!list.length) return;
    blocks.push({ kind: "text", text: "" });
    blocks.push({ kind: "table", columns: [{ label: d("rule"), width: 26 }, { label: t("specifications.rules.when"), width: 30 }, { label: t("specifications.rules.action"), width: 28 }, { label: d("statusColumn"), width: 16 }], rows: list.map((r) => [ruleName(r, t), r.when || "–", [r.action, r.applications.join(", ")].filter(Boolean).join("\n") || "–", state(r)]) });
    asked(list);
  };
  const events = EVENTS.filter((e) => spec.content.lifecycle[e].flow.steps.length || Object.keys(spec.content.lifecycle[e].typeFlows).length);
  if (events.length || rules.length) {
    title1(t("specifications.sections.lifecycle"));
    blocks.push({ kind: "text", text: d("eventsIntro") });
  }
  events.forEach((e, i) => {
    const event = spec.content.lifecycle[e];
    const name = t(`specifications.events.${e}`);
    const own = types.filter((x) => event.typeFlows[x.id]);
    const shared = types.filter((x) => !event.typeFlows[x.id]);
    const drawn = (flow: SpecFlow, label: string) => {
      if (!flow.steps.length) return;
      blocks.push({ kind: "flow", flow, label });
      const rows = [...flow.steps].sort((a, b) => a.row - b.row).flatMap((s) => (s.lane === "application" ? (s.applications.length ? s.applications : [stepTitle(s, t)]).map((app): Cell[] => [app, [s.action, s.condition && t("specifications.lifecycle.onlyIf", { condition: s.condition })].filter(Boolean).join("\n"), s.when, state(s)]) : []));
      if (rows.length) blocks.push({ kind: "table", columns: [{ label: d("application"), width: 26 }, { label: d("action"), width: 36 }, { label: d("when"), width: 22 }, { label: d("statusColumn"), width: 16 }], rows });
    };
    blocks.push({ kind: "heading", level: 2, text: `${section}.${i + 1} ${name}` });
    if (event.trigger) blocks.push({ kind: "text", text: event.trigger });
    const common = !types.length || shared.length > 0;
    if (common) {
      if (own.length) blocks.push({ kind: "text", text: d("sharedFlow", { names: shared.map((x) => x.name).join(", ") }) });
      drawn(event.flow, name);
    }
    for (const type of own) {
      const flow = event.typeFlows[type.id];
      const differences = common ? flowDifferences(event.flow, flow) : null;
      if (differences && !differences.length) blocks.push({ kind: "text", text: d("sameFlow", { name: type.name }) });
      else if (differences) {
        blocks.push({ kind: "text", text: d("exceptFlow", { name: type.name }) });
        blocks.push({
          kind: "table",
          columns: [{ label: d("step"), width: 34 }, { label: d("differs"), width: 50 }, { label: d("statusColumn"), width: 16 }],
          rows: differences.map(({ kind, step: s }) => [kind === "removed" && s.lane === "application" ? `${stepTitle(s, t)}\n${s.action}` : stepTitle(s, t), kind === "removed" ? d("removedStep") : [d(`${kind}Step`), ...new Set([stepDetail(s, t), s.when].filter(Boolean))].join("\n"), kind === "removed" ? "" : state(s)]),
        });
      } else {
        blocks.push({ kind: "text", text: d("ownFlow", { name: type.name }) });
        drawn(flow, `${name}, ${type.name}`);
      }
    }
    ruleTable(rules.filter((r) => r.event === e));
  });

  // Une règle placée dans un événement sans schéma est imprimée avec celles qui ne sont pas placées.
  const unplaced = rules.filter((r) => !events.some((e) => e === r.event));
  if (unplaced.length) {
    blocks.push({ kind: "heading", level: 2, text: `${section}.${events.length + 1} ${t("specifications.rules.unplaced")}` });
    ruleTable(unplaced);
  }

  if (processes.length) {
    const w = (key: string) => t(`specifications.processes.${key}`);
    const c = (key: string) => t(`specifications.contracts.columns.${key}`);
    title1(t("specifications.sections.processes"));
    blocks.push({ kind: "text", text: d("processesIntro") });
    blocks.push({
      kind: "table",
      columns: [{ label: d("process"), width: 28 }, { label: w("startsFrom"), width: 30 }, { label: w("approvedBy"), width: 24 }, { label: d("statusColumn"), width: 18 }],
      rows: processes.map((p) => {
        const open = openInProcess(p);
        return [p.name, p.startsFrom || "–", p.approvedBy || "–", open ? { text: t("specifications.openPoints", { count: open }), warning: true } : d([p, ...p.flow.steps].some((s) => s.status === "read") ? "status.read" : "status.confirmed")];
      }),
    });
    processes.forEach((p, i) => {
      blocks.push({ kind: "heading", level: 2, text: `${section}.${i + 1} ${p.name}` });
      if (p.description) blocks.push({ kind: "text", text: p.description });
      const facts: [string, string][] = [
        [w("startsFrom"), [p.startsFrom, !p.enabled && w("offToday"), p.missing && w("missing")].filter(Boolean).join("\n")],
        ...(["startedBy", "approvedBy", "concerns", "lifecycle"] as const).map((k): [string, string] => [w(k), p[k]]),
      ];
      const rows = facts.filter(([, v]) => v);
      if (rows.length) blocks.push({ kind: "table", columns: [{ label: c("item"), width: 28 }, { label: c("value"), width: 72 }], rows });
      if (p.flow.steps.length) blocks.push({ kind: "text", text: "" }, { kind: "flow", flow: p.flow, label: p.name });
      else blocks.push({ kind: "text", text: d("undefined") });
      // Un paragraphe vide sépare deux tableaux, que Word collerait sinon l'un à l'autre.
      const table = (columns: { label: string; width: number }[], cells: Cell[][]) => cells.length && blocks.push({ kind: "text", text: "" }, { kind: "table", columns, rows: cells });
      const steps = [...p.flow.steps].sort((a, b) => a.row - b.row);
      table([{ label: d("step"), width: 40 }, { label: d("detail"), width: 60 }], steps.filter((s) => isCut(s, t)).map((s) => [stepTitle(s, t), [...new Set([stepDetail(s, t), s.when])].filter(Boolean).join("\n")]));
      for (const f of p.forms) table([{ label: f.name || w("form"), width: 40 }, { label: c("type"), width: 40 }, { label: c("required"), width: 20 }], f.rows.map((r) => [r[0] ?? "", r[1] ?? "", r[2] ?? ""]));
      table(
        [{ label: d("status.toConfirm"), width: 26 }, { label: d("question"), width: 50 }, { label: d("owner"), width: 24 }],
        [{ ...p, title: d("process") }, ...steps.map((s) => ({ ...s, title: stepTitle(s, t) }))].filter((x) => x.status === "toConfirm" && x.question).map((x) => [x.title, { text: x.question, warning: true }, x.owner])
      );
    });
  }

  if (notifications.items.length || notifications.standard.length) {
    const w = (key: string, params?: Record<string, string>) => t(`specifications.notifications.${key}`, params);
    title1(t("specifications.sections.notifications"));
    const words = notifications.items.some((x) => messagesIn(x, spec.language).some((m) => /\[[^\]]+\]/.test(m.subject + m.body)));
    blocks.push({ kind: "text", text: [notifications.sender?.address && d("notificationsSender", { address: notifications.sender.address }), words && d("notificationsWords"), notifications.standard.length > 0 && d("notificationsStandard", { count: notifications.standard.length })].filter(Boolean).join(" ") });
    notifications.items.forEach((x, i) => {
      const locales = [...new Set(x.messages.map((m) => m.locale).filter(Boolean))];
      const rows: [string, Cell][] = [
        [w("when"), [x.when || "?", !x.enabled && w("offToday")].filter(Boolean).join("\n")],
        ...(x.to || x.status === "toConfirm" ? [[w("to"), x.to || "?"] as [string, Cell]] : []),
        [w("cc"), x.cc],
        [w("channels"), x.channels || "?"],
        [w("from"), x.from],
        [w("sentBy"), x.sentBy],
        [w("languages"), locales.length > 1 ? locales.map((l) => localeName(l, spec.language)).join(", ") : ""],
        [d("status.toConfirm"), { text: x.status === "toConfirm" ? [x.question || t("specifications.points.notification"), x.owner].filter(Boolean).join("\n") : "", warning: true }],
      ];
      blocks.push({ kind: "heading", level: 2, text: `${section}.${i + 1} ${x.name}` });
      blocks.push({ kind: "table", columns: [{ label: t("specifications.contracts.columns.item"), width: 24 }, { label: t("specifications.contracts.columns.value"), width: 76 }], rows: rows.filter(([, v]) => (typeof v === "string" ? v : v.text)) });
      const messages = messagesIn(x, spec.language);
      for (const m of messages) {
        // Le canal, et une langue qui n'est pas celle du document, se disent.
        const other = m.locale && m.locale.split(/[-_]/)[0] !== spec.language;
        const label = messages.length > 1 || other ? `${messageName(m, t, spec.language)}: ` : "";
        blocks.push({ kind: "text", text: "" });
        blocks.push({ kind: "table", columns: [{ label: `${label}${m.subject}` || w("message"), width: 100 }], rows: [[m.body]] });
      }
    });
  }

  if (!certificationsAreEmpty(certifications)) {
    const w = (key: string) => t(`specifications.certifications.${key}`);
    const { campaigns, removals } = certifications;
    const settings = (label: string, value: string) => [{ label, width: 27 }, { label: value, width: 53 }, { label: d("statusColumn"), width: 20 }];
    title1(t("specifications.sections.certifications"));
    if (campaigns.length) {
      blocks.push({ kind: "text", text: d("certificationsIntro") });
      blocks.push({
        kind: "table",
        columns: [{ label: w("campaign"), width: 20 }, { label: w("what"), width: 28 }, { label: w("who"), width: 19 }, { label: d("when"), width: 18 }, { label: d("statusColumn"), width: 15 }],
        rows: campaigns.map((c) => {
          const open = openInCampaign(c);
          return [c.name, ...(["what", "who", "when"] as const).map((k) => settingOf(c, k)?.cells[0] || "–"), open ? { text: t("specifications.openPoints", { count: open }), warning: true } : d(c.rows.some((r) => r.status === "read") ? "status.read" : "status.confirmed")];
        }),
      });
    }
    campaigns.forEach((c, i) => {
      blocks.push({ kind: "heading", level: 2, text: `${section}.${i + 1} ${c.name}` });
      if (c.rows.length) blocks.push({ kind: "table", columns: settings(w("setting"), w("value")), rows: c.rows.map((r) => [r.name, r.cells[0] || "–", state(r)]) });
      asked(c.rows);
    });
    if (removals.length) {
      blocks.push({ kind: "heading", level: 2, text: `${section}.${campaigns.length + 1} ${w("removals.title")}` }, { kind: "text", text: w("removals.hint") });
      blocks.push({ kind: "table", columns: settings(w("removals.name"), w("removals.value")), rows: removals.map((r) => [r.name, r.cells[0] || "–", state(r)]) });
      asked(removals);
    }
  }

  if (!reportingIsEmpty(reporting)) {
    const w = (key: string) => t(`specifications.reporting.${key}`);
    title1(t("specifications.sections.reporting"));
    REPORT_LISTS.filter((l) => reporting[l].length).forEach((l, i) => {
      const rows = reporting[l];
      blocks.push({ kind: "heading", level: 2, text: `${section}.${i + 1} ${w(`lists.${l}.title`)}` });
      const name = { label: w(`lists.${l}.name`), width: l === "history" ? 27 : 36 };
      const status = { label: d("statusColumn"), width: l === "history" ? 20 : 19 };
      if (l === "history") blocks.push({ kind: "table", columns: [name, { label: w("columns.howLong"), width: 53 }, status], rows: rows.map((r) => [r.name, r.cells[0] || "–", state(r)]) });
      else if (l === "taken") blocks.push({ kind: "table", columns: [name, { label: w("columns.who"), width: 23 }, { label: w("columns.where"), width: 22 }, status], rows: rows.map((r) => [r.name, r.cells[0] || "–", r.cells[1] || "–", state(r)]) });
      else {
        blocks.push({ kind: "table", columns: [name, { label: w("columns.when"), width: 23 }, { label: w("columns.to"), width: 22 }, status], rows: rows.map((r) => [[r.name, r.cells[0]].filter(Boolean).join("\n"), r.cells[1] || "–", r.cells[2] || "–", state(r)]) });
        const described = rows.filter((r) => reportColumns(r).length || r.cells[4]);
        if (described.length) blocks.push({ kind: "text", text: "" }, { kind: "table", columns: [{ label: w("received.title"), width: 36 }, { label: w("columns.columns"), width: 30 }, { label: w("columns.email"), width: 34 }], rows: described.map((r) => [r.name, reportColumns(r).join(", ") || "–", r.cells[4] || "–"]) });
      }
      asked(rows);
    });
  }

  if (schedules.length) {
    const zone = commonZone(schedules);
    title1(t("specifications.sections.schedules"));
    blocks.push({ kind: "text", text: [d("schedulesIntro"), zone && d("schedulesZone", { zone })].filter(Boolean).join(" ") });
    blocks.push({
      kind: "table",
      columns: [{ label: d("scheduleType"), width: 24 }, { label: d("scheduleName"), width: 28 }, { label: d("when"), width: 32 }, { label: d("statusColumn"), width: 16 }],
      rows: sortSchedules(schedules).map((s) => [categoryName(s.category, t), [s.name, !s.enabled && t("visualizer.schedules.status.disabled")].filter(Boolean).join("\n"), [s.when || "?", !zone && s.timeZone].filter(Boolean).join("\n"), state(s)]),
    });
  }

  if (points.length) {
    title1(d("points"));
    blocks.push({
      kind: "table",
      columns: [{ label: d("section"), width: 20 }, { label: d("point"), width: 55 }, { label: d("owner"), width: 25 }],
      rows: points.map((p) => [t(`specifications.sections.${p.section}`), p.text, p.owner]),
    });
  }
  const title = d("title");
  return { title, subtitle: d("subtitle", { client: spec.client.name, date, count: points.length }), footer: `${spec.client.name} – ${title}`, blocks };
}
