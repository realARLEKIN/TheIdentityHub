import type { TFunction } from "i18next";
import type { TemplateConnexion, TemplateContenu } from "@/lib/types";
import { lifecycleFromTenant, standardLifecycle, standardStates, statesFromTenant } from "./lifecycle";
import { point, type Point, type SpecificationDraft, type TenantFacts } from "./types";

/** Brouillons d'une spécification, rédigés dans la langue du document (`t` est fixé sur elle). */

const ISC = "SailPoint ISC";
const zone = (name: string, color: string) => ({ name, color, parent: null });
const system = (name: string, extra: Partial<TemplateContenu["systems"][number]> = {}) => ({ name, description: null, ip: null, domain: null, zone: null, ...extra });
type Rule = TenantFacts["attributes"][number]["rules"][string];
/** Une règle lue, en phrases : une correspondance simple se lit « Copié depuis… », son attribut exact est à part. */
function ruleText({ steps, inputs }: Rule, t: TFunction): string {
  if (steps.length === 1 && steps[0].key.endsWith(".accountAttribute")) return t("specifications.draft.copied", { source: (inputs[0] ?? String(steps[0].params.label).replace(".", ": ")).split(": ")[0] });
  const previous = t("specifications.draft.previous");
  return steps.map((s) => t(s.key, Object.fromEntries(Object.entries(s.params).map(([k, v]) => [k, v === "@previous" ? previous : v])))).join(" ");
}
const isIp = (v: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(v);

export const STANDARD_ATTRIBUTES = ["employeeNumber", "firstName", "lastName", "displayName", "login", "email", "department", "manager", "startDate", "endDate", "lifecycleState"] as const;

/** Modèle de départ d'une nouvelle intégration : tout reste à confirmer. */
export function standardDraft(t: TFunction): SpecificationDraft {
  const s = (key: string) => t(`specifications.standard.${key}`);
  const zones = { cloud: s("zones.cloud"), admin: s("zones.admin"), internal: s("zones.internal") };
  const va = s("systems.cluster");
  const flow = (source: string, destination: string, protocol: string, port: string): TemplateConnexion => ({ source, destination, protocol, port });
  const connections = [
    flow(s("systems.users"), ISC, "HTTPS", "443"),
    flow(va, ISC, "HTTPS", "443"),
    flow(va, "Active Directory", "LDAPS", "636"),
    flow(va, "IQService", "TLS", "5051"),
    flow(va, s("systems.hr"), "HTTPS", "443"),
  ];
  return {
    matrix: {
      zones: [zone(zones.cloud, "#0284c7"), zone(zones.admin, "#7c3aed"), zone(zones.internal, "#059669")],
      systems: [
        system(ISC, { zone: zones.cloud }),
        system(s("systems.users")),
        system(va, { zone: zones.admin }),
        system("Active Directory", { zone: zones.internal }),
        system("IQService", { zone: zones.internal }),
        system(s("systems.hr")),
      ],
      connections,
    },
    flowPoints: connections.map(() => point("toConfirm")),
    content: {
      architecture: { clusters: [{ id: "cluster", name: va, count: 2, addresses: "", ...point("toConfirm") }], flows: {} },
      identityModel: {
        types: [
          { id: "employee", name: s("types.employee") },
          { id: "contractor", name: s("types.contractor") },
        ],
        attributes: STANDARD_ATTRIBUTES.map((key) => {
          const a = (field: string) => t(`specifications.standard.attributes.${key}.${field}`, { defaultValue: "" });
          return { id: key, name: a("name"), values: { employee: a("employee"), contractor: a("contractor") }, sources: {}, rule: a("rule"), example: a("example"), platform: a("platform"), ...point("toConfirm") };
        }),
        states: standardStates(t),
      },
      lifecycle: standardLifecycle(t),
    },
  };
}

/**
 * Brouillon tiré d'un tenant. Ce qui est lu est marqué « lu », jamais « confirmé » ; ce que le
 * tenant ne dit pas (zone, port inconnu, raison d'une règle) reste une question.
 */
export function draftFromTenant(facts: TenantFacts, t: TFunction): SpecificationDraft {
  const d = (key: string, params?: Record<string, string | number>) => t(`specifications.draft.${key}`, params);
  const cloud = t("specifications.standard.zones.cloud");
  const systems: TemplateContenu["systems"] = [];
  // Le contenu d'une matrice se désigne par nom : deux systèmes ne peuvent pas porter le même.
  const add = (name: string, extra?: Partial<TemplateContenu["systems"][number]>) => {
    let unique = name;
    for (let n = 2; systems.some((s) => s.name === unique); n++) unique = `${name} (${n})`;
    systems.push(system(unique, extra));
    return unique;
  };
  const addresses = (hosts: string[]) => ({ ip: hosts.filter(isIp).join(", ") || null, domain: hosts.filter((h) => !isIp(h)).join(", ") || null });

  const clusterName = (name: string) => `${t("specifications.standard.systems.cluster")} ${name}`;
  const isc = add(ISC, { zone: cloud, domain: facts.host || null });
  const clusterSystem = new Map(facts.clusters.map((c) => [c.name, add(clusterName(c.name), { ip: c.appliances.map((a) => a.address).filter(Boolean).join(", ") || null })]));
  const connections: TemplateConnexion[] = [];
  const flowPoints: Point[] = [];
  const connect = (source: string, destination: string, protocol: string, port: string) => {
    if (connections.some((c) => c.source === source && c.destination === destination && c.protocol === protocol && c.port === port)) return;
    connections.push({ source, destination, protocol, port });
    flowPoints.push(port === "?" ? point("toConfirm", d("unknownPort", { system: destination })) : point("read"));
  };
  for (const name of clusterSystem.values()) connect(name, isc, "HTTPS", "443");

  const iqServices = new Map<string, string>();
  for (const source of facts.sources.filter((s) => !s.file)) {
    const from = (source.cluster && clusterSystem.get(source.cluster)) || isc;
    const own = source.endpoints.filter((e) => !e.iqService);
    const name = add(source.name, { description: source.type || null, ...addresses([...new Set(own.map((e) => e.host))]) });
    if (!own.length) connect(from, name, "?", "?");
    for (const e of own) connect(from, name, e.protocol, e.port);
    for (const e of source.endpoints.filter((x) => x.iqService)) {
      const iq = iqServices.get(e.host) ?? add("IQService", addresses([e.host]));
      iqServices.set(e.host, iq);
      connect(from, iq, e.protocol, e.port);
    }
  }

  return {
    matrix: { zones: [zone(cloud, "#0284c7")], systems, connections },
    flowPoints,
    content: {
      architecture: {
        clusters: facts.clusters.map((c, i) => ({
          id: `cluster-${i}`,
          name: clusterName(c.name),
          count: c.appliances.length,
          addresses: c.appliances.map((a) => [a.name, a.address].filter(Boolean).join(": ")).join("\n"),
          ...(c.appliances.length ? point("read") : point("toConfirm", d("unknownAppliances", { cluster: c.name }))),
        })),
        flows: {},
      },
      identityModel: {
        types: facts.profiles.map((p) => ({ id: p.id, name: p.name })),
        attributes: facts.attributes.map((a) => {
          const rules = facts.profiles.filter((p) => a.rules[p.id]).map((p) => ({ profile: p.name, ...a.rules[p.id] }));
          const custom = [...new Set(rules.map((r) => r.rule).filter(Boolean))];
          return {
            id: a.key,
            name: a.name,
            values: Object.fromEntries(Object.entries(a.rules).map(([id, r]) => [id, ruleText(r, t)])),
            sources: Object.fromEntries(Object.entries(a.rules).map(([id, r]) => [id, r.inputs.join("\n")])),
            rule: "",
            example: "",
            platform: rules.flatMap((r) => (r.transform || r.rule ? [d(r.rule ? "usesRule" : "usesTransform", { profile: r.profile, name: (r.rule || r.transform)! })] : [])).join("\n"),
            ...(custom.length ? point("toConfirm", d("customRule", { name: custom.join(", ") })) : rules.some((r) => r.nested) ? point("toConfirm", d("nested")) : point("read")),
          };
        }),
        states: statesFromTenant(facts, t),
      },
      lifecycle: lifecycleFromTenant(facts, t),
    },
  };
}
