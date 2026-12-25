import type { TFunction } from "i18next";
import type { Connection, System, Zone } from "@/lib/types";
import { point, type Point, type Specification } from "./types";

/**
 * Le document, en blocs neutres : l'aperçu à l'écran et le fichier Word lisent la même liste,
 * ils ne peuvent donc pas diverger. `t` est fixé sur la langue du document.
 */
export type Cell = string | { text: string; warning: true };
export type Block =
  | { kind: "heading"; level: 1 | 2; text: string }
  | { kind: "text"; text: string }
  | { kind: "diagram" }
  | { kind: "table"; columns: { label: string; width: number }[]; rows: Cell[][] };
export type SpecDocument = { title: string; subtitle: string; footer: string; blocks: Block[] };

export type SpecMatrix = { zones: Zone[]; systems: System[]; connections: Connection[] };
export type OpenPoint = { section: "architecture" | "identityModel"; text: string; owner: string };

/** Un flux sans état enregistré (ajouté depuis la matrice, réimporté) reste à confirmer. */
export const flowPoint = (spec: Specification, connectionId: string): Point => spec.content.architecture.flows[connectionId] ?? point("toConfirm");

export const addressOf = (s: System | undefined) => [s?.domain, s?.ip].filter(Boolean).join("\n");
const nameAndAddress = (s: System | undefined) => [s?.name ?? "?", addressOf(s)].filter(Boolean).join("\n");
export const portOf = (c: Connection) => (c.port === "?" ? "?" : `${c.protocol} ${c.port}`);

export function openPoints(spec: Specification, matrix: SpecMatrix, t: TFunction): OpenPoint[] {
  const out: OpenPoint[] = [];
  const add = (section: OpenPoint["section"], p: Point, fallback: string) => p.status === "toConfirm" && out.push({ section, text: p.question || fallback, owner: p.owner });
  const system = new Map(matrix.systems.map((s) => [s.id, s]));
  for (const c of spec.content.architecture.clusters) add("architecture", c, t("specifications.points.cluster", { name: c.name }));
  for (const c of matrix.connections) {
    add("architecture", flowPoint(spec, c.id), t("specifications.points.flow", { source: system.get(c.sourceId)?.name, destination: system.get(c.destinationId)?.name, port: portOf(c) }));
  }
  const unzoned = matrix.systems.filter((s) => !s.zoneId);
  if (unzoned.length) out.push({ section: "architecture", text: t("specifications.points.zones", { systems: unzoned.map((s) => s.name).join(", ") }), owner: "" });
  for (const a of spec.content.identityModel.attributes) add("identityModel", a, t("specifications.points.attribute", { name: a.name }));
  return out;
}

export function buildDocument(spec: Specification, matrix: SpecMatrix, t: TFunction, date: string): SpecDocument {
  const d = (key: string, params?: Record<string, string | number>) => t(`specifications.document.${key}`, params);
  const { clusters } = spec.content.architecture;
  const { types, attributes } = spec.content.identityModel;
  const points = openPoints(spec, matrix, t);
  const system = new Map(matrix.systems.map((s) => [s.id, s]));
  const zoneName = (s: System | undefined) => matrix.zones.find((z) => z.id === s?.zoneId)?.name ?? "?";
  const state = (p: Point): Cell => (p.status === "toConfirm" ? { text: d("status.toConfirm"), warning: true } : d(`status.${p.status}`));

  const blocks: Block[] = [{ kind: "heading", level: 1, text: `1. ${t("specifications.sections.architecture")}` }];
  const appliances = clusters.reduce((n, c) => n + c.count, 0);
  const clusterSystems = new Set(matrix.systems.filter((s) => clusters.some((c) => c.name === s.name)).map((s) => s.id));
  const targets = new Set(matrix.connections.filter((c) => clusterSystems.has(c.sourceId) && !system.get(c.destinationId)?.name.startsWith("SailPoint")).map((c) => c.destinationId)).size;
  const direct = new Set(matrix.connections.filter((c) => system.get(c.sourceId)?.name.startsWith("SailPoint") && !clusterSystems.has(c.destinationId)).map((c) => c.destinationId)).size;
  // « Aucun port entrant » n'est écrit que si la matrice le montre.
  const outboundOnly = clusterSystems.size > 0 && !matrix.connections.some((c) => clusterSystems.has(c.destinationId));
  blocks.push({
    kind: "text",
    text: [d("cloud"), appliances > 0 && d("appliances", { count: appliances }), targets > 0 && d("targets", { count: targets }), outboundOnly && d("outbound"), direct > 0 && d("direct", { count: direct })].filter(Boolean).join(" "),
  });
  if (matrix.systems.length) blocks.push({ kind: "diagram" });

  let n = 0;
  if (clusters.length) {
    blocks.push({ kind: "heading", level: 2, text: `1.${++n} ${t("specifications.architecture.clusters")}` });
    blocks.push({
      kind: "table",
      columns: [{ label: d("cluster"), width: 30 }, { label: d("count"), width: 15 }, { label: d("addresses"), width: 35 }, { label: d("statusColumn"), width: 20 }],
      rows: clusters.map((c) => [c.name, String(c.count), c.addresses, state(c)]),
    });
  }
  if (matrix.connections.length) {
    blocks.push({ kind: "heading", level: 2, text: `1.${++n} ${t("specifications.architecture.flows")}` });
    blocks.push({
      kind: "table",
      columns: [{ label: d("source"), width: 26 }, { label: d("destination"), width: 28 }, { label: d("zones"), width: 20 }, { label: d("port"), width: 12 }, { label: d("statusColumn"), width: 14 }],
      rows: matrix.connections.map((c) => {
        const [from, to] = [system.get(c.sourceId), system.get(c.destinationId)];
        return [nameAndAddress(from), nameAndAddress(to), d("fromTo", { from: zoneName(from), to: zoneName(to) }), portOf(c), state(flowPoint(spec, c.id))];
      }),
    });
  }

  blocks.push({ kind: "heading", level: 1, text: `2. ${t("specifications.sections.identityModel")}` });
  if (types.length) blocks.push({ kind: "text", text: d("types", { count: types.length, names: types.map((x) => x.name).join(", ") }) });
  if (attributes.length) {
    blocks.push({ kind: "heading", level: 2, text: `2.1 ${d("attributes")}` });
    blocks.push({
      kind: "table",
      columns: [{ label: d("attribute"), width: 20 }, ...types.map((x) => ({ label: x.name, width: 64 / types.length })), { label: d("statusColumn"), width: 16 }],
      rows: attributes.map((a) => [a.name, ...types.map((x) => a.values[x.id] || "–"), state(a)]),
    });
  }
  const calculated = attributes.filter((a) => a.rule);
  if (calculated.length) {
    blocks.push({ kind: "heading", level: 2, text: `2.2 ${d("calculations")}` });
    blocks.push({ kind: "table", columns: [{ label: d("attribute"), width: 20 }, { label: d("rule"), width: 48 }, { label: d("example"), width: 32 }], rows: calculated.map((a) => [a.name, a.rule, a.example]) });
  }

  if (points.length) {
    blocks.push({ kind: "heading", level: 1, text: `3. ${d("points")}` });
    blocks.push({
      kind: "table",
      columns: [{ label: d("section"), width: 20 }, { label: d("point"), width: 55 }, { label: d("owner"), width: 25 }],
      rows: points.map((p) => [t(`specifications.sections.${p.section}`), p.text, p.owner]),
    });
  }
  const title = d("title");
  return { title, subtitle: d("subtitle", { client: spec.client.name, date, count: points.length }), footer: `${spec.client.name} – ${title}`, blocks };
}
