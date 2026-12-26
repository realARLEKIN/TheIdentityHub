import type { TFunction } from "i18next";
import type { TemplateConnexion, TemplateContenu } from "@/lib/types";
import { accessFromTenant, standardAccess } from "./access";
import { brandingFromTenant, standardBranding } from "./branding";
import { contractsFromTenant, standardContracts } from "./contracts";
import { lifecycleFromTenant, standardLifecycle, standardStates, statesFromTenant } from "./lifecycle";
import { processesFromTenant, standardProcesses } from "./processes";
import { certificationsFromTenant, reportingFromTenant, standardCertifications, standardReporting } from "./reviews";
import { ruleText } from "./ruleText";
import { notificationsFromTenant, standardNotifications } from "./notifications";
import { schedulesFromTenant, standardSchedules } from "./schedules";
import { platformT } from "./platform";
import { lifecycleFromRules, rulesFromTenant } from "./rules";
import { point, type Point, type SpecPlatform, type SpecificationDraft, type SpecLanguage, type TenantFacts } from "./types";

/** Brouillons d'une spécification, rédigés dans la langue du document (`t` est fixé sur elle). */

const zone = (name: string, color: string, parent: string | null = null) => ({ name, color, parent });
const CLUSTER_COLOR = "#7c3aed";
const COMPANY_COLOR = "#d97706";
const system = (name: string, extra: Partial<TemplateContenu["systems"][number]> = {}) => ({ name, description: null, ip: null, domain: null, zone: null, ...extra });
export const isIp = (v: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(v);

/** Adresse qu'Internet ne connaît pas. */
const isPrivate = (host: string) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || !host.includes(".") || /\.(local|lan|internal|intra|corp|home)$/i.test(host);

export const STANDARD_ATTRIBUTES = ["employeeNumber", "firstName", "lastName", "displayName", "login", "email", "department", "manager", "startDate", "endDate", "lifecycleState"] as const;

/** Modèle de départ d'une nouvelle intégration : tout reste à confirmer. */
export function standardDraft(base: TFunction, platform: SpecPlatform = "isc"): SpecificationDraft {
  const t = platformT(base, platform);
  const ISC = t("specifications.thisPlatform");
  const s = (key: string) => t(`specifications.standard.${key}`);
  const zones = { cloud: s("zones.cloud"), company: s("zones.company"), admin: s("zones.admin"), internal: s("zones.internal") };
  const va = s("systems.cluster");
  // Le cluster est une zone ; ses appliances ouvrent les flux.
  const appliances = [1, 2].map((n) => t("specifications.architecture.applianceName", { n }));
  const flow = (source: string, destination: string, protocol: string, port: string): TemplateConnexion => ({ source, destination, protocol, port });
  const saviynt = platform === "saviynt";
  const connections = saviynt ? [flow(s("systems.users"), ISC, "HTTPS", "443"), flow(ISC, "Active Directory", "LDAPS", "636"), flow(ISC, s("systems.hr"), "HTTPS", "443")] : [
    flow(s("systems.users"), ISC, "HTTPS", "443"),
    ...appliances.map((a) => flow(a, ISC, "HTTPS", "443")),
    ...appliances.map((a) => flow(a, "Active Directory", "LDAPS", "636")),
    ...appliances.map((a) => flow(a, "IQService", "TLS", "5051")),
    ...appliances.map((a) => flow(a, s("systems.hr"), "HTTPS", "443")),
  ];
  return {
    matrix: {
      zones: [zone(zones.cloud, "#0284c7"), zone(zones.company, COMPANY_COLOR), ...(saviynt ? [] : [zone(zones.admin, "#64748b", zones.company), zone(va, CLUSTER_COLOR, zones.admin)]), zone(zones.internal, "#059669", zones.company)],
      systems: [
        system(ISC, { zone: zones.cloud }),
        system(s("systems.users"), { zone: zones.company }),
        ...(saviynt ? [] : appliances.map((a) => system(a, { zone: va }))),
        system("Active Directory", { zone: zones.internal }),
        ...(saviynt ? [] : [system("IQService", { zone: zones.internal })]),
        system(s("systems.hr"), { zone: zones.company }),
      ],
      connections,
    },
    flowPoints: connections.map((c) => point("toConfirm", saviynt && c.source === ISC ? t("specifications.draft.reach", { system: c.destination }) : "")),
    content: {
      architecture: { clusters: saviynt ? [] : [{ id: "cluster", name: va, count: 2, addresses: "", ...point("toConfirm") }], flows: {} },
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
      contracts: standardContracts(t, platform),
      access: standardAccess(t),
      branding: standardBranding(t),
      certifications: standardCertifications(t),
      reporting: standardReporting(t),
      schedules: standardSchedules(t, platform),
      notifications: standardNotifications(t),
      lifecycle: standardLifecycle(t),
      rules: [],
      processes: standardProcesses(t),
    },
  };
}

/**
 * Brouillon tiré d'un tenant. Ce qui est lu est marqué « lu », jamais « confirmé » ; ce que le
 * tenant ne dit pas (zone, port inconnu, raison d'une règle) reste une question.
 */
export function draftFromTenant(facts: TenantFacts, base: TFunction, lang: SpecLanguage): SpecificationDraft {
  const t = platformT(base, facts.platform);
  const ISC = t("specifications.thisPlatform");
  const saviynt = facts.platform === "saviynt";
  const d = (key: string, params?: Record<string, string | number>) => t(`specifications.draft.${key}`, params);
  const cloud = t("specifications.standard.zones.cloud");
  const apps = t("specifications.standard.zones.apps");
  // Ce que joint une appliance est dans le système d'information du client, comme elle.
  const company = t("specifications.standard.zones.company");
  // Sans cluster, c'est le cloud de SailPoint qui s'y connecte : une application en ligne, sauf avis contraire.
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
  // Un cluster est une zone et ses appliances des systèmes ; sans appliance connue, une seule tient la place, à confirmer.
  const clusterAppliances = new Map(
    facts.clusters.map((c) => [c.name, (c.appliances.length ? c.appliances : [{ name: "", address: "" }]).map((a, i) => add(a.name || t("specifications.architecture.applianceName", { n: i + 1 }), { zone: clusterName(c.name), ...addresses(a.address ? [a.address] : []) }))])
  );
  const connections: TemplateConnexion[] = [];
  const flowPoints: Point[] = [];
  /** Saviynt n'a pas d'appliance : comment il joint un système interne ne se lit pas, et se demande. */
  const internal = (e: { host: string; protocol: string }) => saviynt && (e.protocol !== "HTTPS" || isPrivate(e.host));
  const connect = (source: string, destination: string, protocol: string, port: string, ask = "") => {
    if (connections.some((c) => c.source === source && c.destination === destination && c.protocol === protocol && c.port === port)) return;
    connections.push({ source, destination, protocol, port });
    const questions = [port === "?" && d("unknownPort", { system: destination }), ask].filter(Boolean);
    flowPoints.push(questions.length ? point("toConfirm", questions.join(" ")) : point("read"));
  };
  for (const list of clusterAppliances.values()) for (const name of list) connect(name, isc, "HTTPS", "443");

  const iqServices = new Map<string, string>();
  for (const source of facts.sources.filter((s) => !s.file)) {
    const from = (source.cluster && clusterAppliances.get(source.cluster)) || [isc];
    const open = (destination: string, protocol: string, port: string, ask = "") => from.forEach((f) => connect(f, destination, protocol, port, ask));
    const own = source.endpoints.filter((e) => !e.iqService);
    const name = add(source.name, { description: source.type || null, zone: source.cluster || own.some(internal) ? company : apps, ...addresses([...new Set(own.map((e) => e.host))]) });
    if (!own.length) open(name, "?", "?");
    for (const e of own) open(name, e.protocol, e.port, internal(e) ? d("reach", { system: name }) : "");
    for (const e of source.endpoints.filter((x) => x.iqService)) {
      const iq = iqServices.get(e.host) ?? add("IQService", { zone: source.cluster ? company : apps, ...addresses([e.host]) });
      iqServices.set(e.host, iq);
      open(iq, e.protocol, e.port);
    }
  }

  const used = (name: string) => systems.some((s) => s.zone === name);
  const schedules = schedulesFromTenant(facts, t, lang);
  const rules = rulesFromTenant(facts, t);
  return {
    matrix: { zones: [zone(cloud, "#0284c7"), ...(used(apps) ? [zone(apps, "#0891b2")] : []), ...(facts.clusters.length || used(company) ? [zone(company, COMPANY_COLOR)] : []), ...facts.clusters.map((c) => zone(clusterName(c.name), CLUSTER_COLOR, company))], systems, connections },
    flowPoints,
    content: {
      architecture: {
        clusters: facts.clusters.map((c, i) => ({
          id: `cluster-${i}`,
          name: clusterName(c.name),
          count: c.appliances.length,
          addresses: c.appliances.map((a) => [a.name, a.address].filter(Boolean).join(": ")).join("\n"),
          ...(!c.appliances.length ? point("toConfirm", d("unknownAppliances", { cluster: c.name })) : c.appliances.some((a) => !a.address) ? point("toConfirm", d("unknownAddresses", { cluster: c.name })) : point("read")),
        })),
        flows: {},
      },
      identityModel: {
        types: facts.profiles.map((p) => ({ id: p.id, name: p.name })),
        attributes: facts.attributes.map((a) => {
          const rules = facts.profiles.filter((p) => a.rules[p.id]).map((p) => ({ profile: p.name, ...a.rules[p.id] }));
          // Le calcul de l'état se lit mieux état par état que dans le texte d'un transform.
          const calculated = (id: string) => a.key === "cloudLifecycleState" && facts.unknownStates[id] !== undefined && !a.rules[id].steps[0]?.key.endsWith(".accountAttribute");
          const unknown = a.key === "cloudLifecycleState" ? [...new Set(Object.values(facts.unknownStates).flat())] : [];
          const custom = [...new Set(rules.map((r) => r.rule).filter(Boolean))];
          return {
            id: a.key,
            name: a.name,
            values: Object.fromEntries(Object.entries(a.rules).map(([id, r]) => [id, calculated(id) ? d("lifecycle.calculated") : ruleText(r, t)])),
            sources: Object.fromEntries(Object.entries(a.rules).map(([id, r]) => [id, r.inputs.join("\n")])),
            rule: "",
            example: "",
            platform: rules.flatMap((r) => (r.transform || r.rule ? [d(r.rule ? "usesRule" : "usesTransform", { profile: r.profile, name: (r.rule || r.transform)! })] : [])).join("\n"),
            ...(custom.length ? point("toConfirm", d("customRule", { name: custom.join(", ") })) : unknown.length ? point("toConfirm", d("lifecycle.unknownStates", { names: unknown.join(", ") })) : facts.profiles.some((p) => a.rules[p.id]?.nested && !calculated(p.id)) ? point("toConfirm", d("nested")) : /^customproperty\d+$/.test(a.key) ? point("toConfirm", d("customProperty", { name: a.name })) : point("read")),
          };
        }),
        // Saviynt ne connaît que deux états ; ce qui y mène n'est écrit nulle part.
        states: saviynt ? standardStates(t).filter((s) => ["active", "inactive"].includes(s.id)).map((s) => ({ ...s, from: "", access: "", platform: `statuskey = ${s.id === "active" ? 1 : 0}`, question: d("lifecycle.stateFrom", { state: s.name }) })) : statesFromTenant(facts, t),
      },
      contracts: contractsFromTenant(facts, t),
      schedules,
      rules,
      // Ce que l'API de Saviynt ne donne pas part du modèle standard, à confirmer.
      ...(saviynt
        ? { access: standardAccess(t), branding: standardBranding(t), certifications: standardCertifications(t), reporting: standardReporting(t), notifications: standardNotifications(t), processes: standardProcesses(t), lifecycle: lifecycleFromRules(facts, rules, (id) => schedules.find((s) => s.id === id)?.when ?? "", t) }
        : { access: accessFromTenant(facts, t, lang), branding: brandingFromTenant(facts, t), certifications: certificationsFromTenant(facts, t, lang), reporting: reportingFromTenant(facts, t, lang), notifications: notificationsFromTenant(facts, t), processes: processesFromTenant(facts, t), lifecycle: lifecycleFromTenant(facts, t) }),
    },
  };
}
