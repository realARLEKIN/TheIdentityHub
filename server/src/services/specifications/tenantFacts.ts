import type { PlannedItem } from "../visualizers/schedules/plan";
import type { RuleSummary } from "../visualizers/schedules/rule";
import { placeStates, readLifecycleTransform, type Condition, type Placement } from "./lifecycleRules";
import { workflowFact, type WorkflowFact } from "./workflowFacts";
import { contractFacts, type ContractFacts, type ContractReads } from "./contractFacts";
import { notificationFacts, type NotificationFacts, type NotificationReads } from "./notificationFacts";
import { brandFacts, type BrandFact } from "./brandFacts";
import { accessFacts, type AccessFacts, type AccessReads } from "./accessFacts";
import { NO_REVIEWS, reviewFacts, type ReviewFacts, type ReviewReads } from "./reviewFacts";
import { processFacts, type ProcessFacts, type ProcessReads } from "./processFacts";
import { explainTransform, type Explain } from "../visualizers/isc/model";
import type { RuleFact } from "./saviyntFacts";
import type { IscRawModel } from "../visualizers/isc/load.service";

/**
 * Ce qu'un tenant ISC sait dire d'une spécification, sans phrase rédigée (le client les écrit
 * dans la langue du document).
 *
 * `connectorAttributes` d'une source contient ses identifiants : on n'en sort JAMAIS que des
 * noms d'hôtes et des ports, et les réglages d'une liste fermée (contractFacts.ts, requestFacts.ts).
 */
type Row = Record<string, unknown>;
export type Endpoint = { host: string; port: string; protocol: string; iqService?: boolean };
/** Étapes dans l'ordre du calcul ; `nested` : un calcul imbriqué n'a pas pu être mis en phrase. */
export type AttributeRule = { steps: Explain[]; nested: boolean; transform?: string; rule?: string; /** Attributs de compte lus, « Source: attribut ». */ inputs: string[] };
export type LifecycleState = { name: string; technicalName: string; enabled: boolean; actions: { action: string; sources: string[]; all: boolean }[]; accessProfiles: number; removesAccess: boolean; /** Façons d'arriver à cet état ; `null` si le calcul ne se lit pas, vide s'il ne le rend jamais. */ when: Condition[][] | null } & Placement;
/** Tient la place de « le résultat de l'étape précédente », que le client traduit. */
export const PREVIOUS = "@previous";
export type TenantFacts = {
  platform: "isc" | "saviynt";
  classification: string;
  tenantName: string;
  host: string;
  /** Lectures qui ont échoué (clé de capability) : le brouillon est alors incomplet. */
  failed: string[];
  clusters: { name: string; appliances: { name: string; /** Nom dans ISC, quand `name` vient d'ailleurs : il retrouve une appliance déjà nommée ainsi. */ listedName: string; address: string }[] }[];
  sources: { name: string; type: string; cluster: string | null; file: boolean; endpoints: Endpoint[]; /** Politique de création, et attributs tenus à jour sur les comptes. */ creates: boolean; sync: string[] }[];
  contracts: ContractFacts[];
  profiles: { id: string; name: string; source: string }[];
  attributes: { key: string; name: string; rules: Record<string, AttributeRule> }[];
  transforms: number;
  customRules: string[];
  /** États de cycle de vie, par profil d'identité, dans l'ordre. */
  states: Record<string, LifecycleState[]>;
  /** Valeurs que le calcul de l'état rend sans qu'un état porte ce nom, par profil ; absent si le calcul ne se lit pas. */
  unknownStates: Record<string, string[]>;
  /** Rôles actifs donnés d'office par un critère. */
  autoRoles: string[];
  /** Tous les workflows, actifs ou non : ce qui les lance, et leurs étapes. */
  workflows: WorkflowFact[];
  notifications: NotificationFacts;
  processes: ProcessFacts;
  access: AccessFacts;
  /** `null` : pas lu. */
  branding: BrandFact[] | null;
  /** Campagnes de certification, recherches, abonnements et séparation des tâches. */
  reviews: ReviewFacts;
  schedules: { id: string; category: string; name: string; summary: RuleSummary | null; timeZone: string; enabled: boolean; /** Active, mais sans aucune exécution à venir. */ ended: boolean; platform: string; /** Saviynt : envoie les tâches aux applications. */ provisioning?: boolean }[];
  /** Saviynt : règles techniques et règles de mise à jour. */
  rules: RuleFact[];
};

const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const rawOf = (r: Row): Row => (r.raw && typeof r.raw === "object" ? obj(r.raw) : r);

const DEFAULT_PORT: Record<string, string> = { https: "443", http: "80", ldaps: "636", ldap: "389", sqlserver: "1433", oracle: "1521", postgresql: "5432", mysql: "3306", mariadb: "3306", db2: "50000" };
const URL_VALUE = /^(jdbc:)?([a-z][a-z0-9+]*):(?:[a-z0-9]+:)?(?:@?\/\/|@)(?:[^/@\s]*@)?([a-z0-9][a-z0-9.-]*)(?::(\d{1,5}))?/i;
const HOST_VALUE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i;
const ADDRESS_KEY = /(url|host|hostname|server)$/i;

/**
 * Cluster hébergé par SailPoint pour les connecteurs SaaS : ce n'est pas une appliance du client,
 * la connexion part du tenant ISC lui-même.
 */
const SAAS_CLUSTER = /^sp_connect_proxy_cluster/i;

/** Valeurs que la phrase d'un transform nomme déjà clairement. */
const SIMPLE = new Set(["accountAttribute", "identityAttribute", "static"]);

const host = (v: unknown) => (HOST_VALUE.test(str(v)) ? str(v) : "");
const port = (v: unknown) => (/^\d{1,5}$/.test(str(v)) ? str(v) : "");
const isTrue = (v: unknown) => v === true || v === "true";
/** « DC=acme,DC=com » → « acme.com ». */
const domainOf = (dn: unknown) => [...str(dn).matchAll(/DC=([^,]+)/gi)].map((m) => m[1].trim()).join(".");

export function endpointsOf(connectorAttributes: unknown): Endpoint[] {
  const a = obj(connectorAttributes);
  const out: Endpoint[] = [];
  const ldap = (h: string, p: string, ssl: boolean) => h && out.push({ host: h, port: p || (ssl ? "636" : "389"), protocol: ssl ? "LDAPS" : "LDAP" });

  // Active Directory : un bloc par domaine, ses contrôleurs, ou le domaine quand aucun n'est cité.
  for (const d of Array.isArray(a.domainSettings) ? a.domainSettings.map(obj) : []) {
    const servers = (Array.isArray(d.servers) ? d.servers : [d.servers]).map(host).filter(Boolean);
    for (const h of servers.length ? servers : [host(domainOf(d.domainDN))]) ldap(h, port(d.port), isTrue(d.useSSL));
  }
  const iq = host(a.IQServiceHost);
  if (iq) out.push({ host: iq, port: port(a.IQServicePort) || "5050", protocol: isTrue(a.useTLSForIQService) ? "TLS" : "TCP", iqService: true });

  for (const [key, value] of Object.entries(a)) {
    if (key === "IQServiceHost" || !ADDRESS_KEY.test(key)) continue;
    const m = URL_VALUE.exec(str(value));
    if (m) {
      const scheme = m[2].toLowerCase();
      out.push({ host: m[3], port: m[4] ?? DEFAULT_PORT[scheme] ?? "?", protocol: m[1] ? "TCP" : scheme.toUpperCase() });
    } else if (host(value)) {
      if (/^ldap/i.test(str(a.connectorName)) || a.useSSL !== undefined) ldap(host(value), port(a.port), isTrue(a.useSSL));
      else out.push({ host: host(value), port: port(a.port) || "?", protocol: "TCP" });
    }
  }
  return [...new Map(out.map((e) => [`${e.host.toLowerCase()}:${e.port}`, e])).values()];
}

/** Adresse interne, sinon celle de la liste, sinon le nom d'hôte ; une adresse de bouclage ne dit rien. */
const applianceAddress = (v: Row) => [str(v.internalIp), str(v.ipAddress), str(v.hostname)].find((x) => x && !/^(127\.|0\.0\.0\.0|::1$|localhost)/i.test(x)) ?? "";

/** La description d'abord ; « VA-<identifiant> » n'est que le nom donné d'office, le nom d'hôte en dit plus. */
const applianceName = (v: Row) => {
  const name = str(v.name);
  return str(v.description).replace(/\s+/g, " ").slice(0, 80).trim() || (/^VA-[0-9a-f-]{32,36}$/i.test(name) && str(v.hostname)) || name;
};

/** Les planifications de l'agenda, sans leur charge utile. Un fuseau supposé (réglage du tenant illisible) est tu. */
export const scheduleFacts = (items: PlannedItem[]): TenantFacts["schedules"] =>
  items.map((i) => ({ id: i.id, category: i.category, name: i.name || i.target, summary: i.summary, timeZone: i.timeZoneSource === "fallback" ? "" : i.timeZone, enabled: i.status === "active", ended: i.status === "active" && Boolean(i.summary) && !i.next, platform: i.schedule.text }));

export function tenantFacts(data: IscRawModel["data"], env: Pick<TenantFacts, "classification" | "tenantName" | "host" | "failed">, appliances: Row[], lifecycle: { states: Record<string, Row[]>; roles: Row[]; workflows: Row[] } = { states: {}, roles: [], workflows: [] }, schedules: PlannedItem[] = [], reads: ContractReads = { correlation: {}, nativeChange: {}, accessProfiles: null }, notifications: NotificationReads = { templates: null, defaults: null, preferences: null, brandings: null }, processes: ProcessReads = { launchers: null, forms: null, config: null, settings: null, accessProfiles: null, groups: null }, access: AccessReads = { sso: null, session: null, lockout: null, network: null, profiles: null, levels: null }, logos: Record<string, string> = {}, reviews: ReviewReads = NO_REVIEWS): TenantFacts {
  const transforms = new Map(data.transforms.map((r) => rawOf(r)).map((t) => [str(t.name), t]));
  const customRules = new Set<string>();

  /** Attributs de compte dont dépend une définition, à travers les transforms qu'elle référence. */
  const inputsOf = (value: unknown, seen: string[] = []): string[] => {
    if (Array.isArray(value)) return value.flatMap((v) => inputsOf(v, seen));
    const def = obj(value);
    const a = obj(def.attributes);
    const own = str(a.sourceName) && str(a.attributeName) ? [`${str(a.sourceName)}: ${str(a.attributeName)}`] : [];
    const id = def.type === "reference" ? str(a.id) : "";
    const target = id && !seen.includes(id) ? inputsOf(transforms.get(id), [...seen, id]) : [];
    return [...own, ...target, ...(def.type === undefined ? Object.values(def) : Object.values(a)).flatMap((v) => (v && typeof v === "object" ? inputsOf(v, seen) : []))];
  };

  // Un transform nommé est expliqué par ce qu'il fait, son nom restant en note technique.
  // `input` est déroulé en étapes ; `seen` protège d'une référence circulaire.
  const ruleOf = (definition: unknown, implicit?: string, seen: string[] = []): Omit<AttributeRule, "inputs"> => {
    const def = obj(definition);
    const a = obj(def.attributes);
    if (def.type === "reference") {
      const id = str(a.id);
      const target = transforms.get(id);
      const input = str(a.attributeName) ? `${str(a.sourceName) || "?"}.${str(a.attributeName)}` : implicit;
      if (!target || seen.includes(id)) return { steps: [explainTransform(def, input)], nested: true, transform: id };
      return { ...ruleOf(target, input, [...seen, id]), transform: id };
    }
    if (def.type === "rule") {
      return { steps: [explainTransform(def)], nested: false, rule: str(a.name) };
    }
    const { input, ...others } = a;
    const nested = Object.values(others).flat().some((v) => obj(v).type !== undefined && !SIMPLE.has(str(obj(v).type)));
    if (obj(input).type === undefined || SIMPLE.has(str(obj(input).type))) return { steps: [explainTransform(def, implicit)], nested };
    const before = ruleOf(input, implicit, seen);
    return { ...before, steps: [...before.steps, explainTransform({ ...def, attributes: others }, PREVIOUS)], nested: nested || before.nested };
  };

  const labels = new Map(data.identityAttributes.map(rawOf).map((a) => [str(a.name), str(a.displayName) || str(a.name)]));
  const attributes = new Map<string, TenantFacts["attributes"][number]>();
  const profiles = data.identityProfiles.map(rawOf).map((p) => {
    const id = str(p.id);
    const list = obj(p.identityAttributeConfig).attributeTransforms;
    for (const t of Array.isArray(list) ? list.map(obj) : []) {
      const key = str(t.identityAttributeName);
      if (!key) continue;
      const row = attributes.get(key) ?? { key, name: labels.get(key) ?? key, rules: {} };
      const rule = ruleOf(t.transformDefinition);
      if (rule.rule) customRules.add(rule.rule);
      row.rules[id] = { ...rule, inputs: [...new Set(inputsOf(t.transformDefinition))] };
      attributes.set(key, row);
    }
    return { id, name: str(p.name) || id, source: str(obj(p.authoritativeSource).name) };
  });

  const clusterNames = new Map<string, string>();
  const saasClusters = new Set<string>();
  const sources = data.sources.map(rawOf).map((s) => {
    const cluster = obj(s.cluster);
    if (SAAS_CLUSTER.test(str(cluster.name))) saasClusters.add(str(cluster.id));
    else if (str(cluster.id)) clusterNames.set(str(cluster.id), str(cluster.name) || str(cluster.id));
    const type = str(s.type) || str(s.connectorName);
    return {
      name: str(s.name),
      type,
      cluster: clusterNames.get(str(cluster.id)) ?? null,
      file: /delimited|flat ?file/i.test(type),
      endpoints: endpointsOf({ connectorName: s.connectorName, ...obj(s.connectorAttributes) }),
      creates: (data.provisioningPoliciesBySource[str(s.id)] ?? []).some((p) => str(p.usageType) === "CREATE"),
      sync: (Array.isArray(data.attributeSyncBySource[str(s.id)]?.attributes) ? (data.attributeSyncBySource[str(s.id)]!.attributes as unknown[]) : [])
        .map(obj)
        .filter((a) => a.enabled === true)
        .map((a) => str(a.displayName) || str(a.name)),
    };
  });
  for (const v of appliances) if (str(v.clusterId) && !clusterNames.has(str(v.clusterId)) && !saasClusters.has(str(v.clusterId))) clusterNames.set(str(v.clusterId), str(v.clusterId));

  const sourceNames = new Map(data.sources.map(rawOf).map((s) => [str(s.id), str(s.name)]));
  const named = (ids: unknown) => (Array.isArray(ids) ? ids.map((i) => sourceNames.get(str(i)) ?? str(i)).filter(Boolean) : []);
  const unknownStates: Record<string, string[]> = {};
  const lifecycleOf = (profile: string, technicalNames: string[]) => {
    const list = obj(data.identityProfiles.map(rawOf).find((p) => str(p.id) === profile)?.identityAttributeConfig).attributeTransforms;
    const mapping = (Array.isArray(list) ? list.map(obj) : []).find((x) => x.identityAttributeName === "cloudLifecycleState");
    const reading = mapping ? readLifecycleTransform(mapping.transformDefinition, technicalNames, { transforms, sourceNames, labels }) : null;
    if (reading) unknownStates[profile] = reading.unknown;
    return reading;
  };
  const states = Object.fromEntries(
    Object.entries(lifecycle.states).map(([profile, stored]) => {
      const rows = stored.map(rawOf);
      const reading = lifecycleOf(profile, rows.map((s) => str(s.technicalName) || str(s.name)));
      const read = rows.map((s) => ({
        name: str(s.name) || str(s.technicalName),
        technicalName: str(s.technicalName) || str(s.name),
        enabled: s.enabled !== false,
        actions: (Array.isArray(s.accountActions) ? s.accountActions.map(obj) : []).map((a) => {
          const excluded = named(a.excludeSourceIds);
          const all = a.allSources === true || excluded.length > 0;
          // « Toutes sauf… » se lit mieux en liste ; sans exclusion, l'action vise toutes les sources.
          return { action: str(a.action), all: all && !excluded.length, sources: all ? (excluded.length ? [...sourceNames.values()].filter((n) => !excluded.includes(n)) : []) : named(a.sourceIds) };
        }),
        accessProfiles: Array.isArray(s.accessProfileIds) ? s.accessProfileIds.length : 0,
        removesAccess: obj(s.accessActionConfiguration).removeAllAccessEnabled === true,
        when: reading && (reading.when.get(str(s.technicalName) || str(s.name)) ?? []),
        identityState: str(s.identityState),
        priority: typeof s.priority === "number" ? s.priority : null,
      }));
      return [profile, placeStates(read).map(({ identityState: _i, priority: _p, ...s }) => s)];
    })
  );
  const allStates = Object.values(states).flat();
  const eventOf = (name: string) => {
    const found = allStates.filter((s) => s.technicalName.toLowerCase() === name.toLowerCase());
    return found.length ? { technicalName: found[0].technicalName, events: [...new Set(found.flatMap((s) => s.event ?? []))] } : undefined;
  };
  const active = (r: Row) => r.enabled !== false;

  return {
    platform: "isc",
    rules: [],
    ...env,
    states,
    unknownStates,
    autoRoles: lifecycle.roles.map(rawOf).filter((r) => active(r) && obj(r.membership).type === "STANDARD").map((r) => str(r.name)),
    workflows: lifecycle.workflows.map(rawOf).map((w) => workflowFact(w, eventOf)),
    notifications: notificationFacts(lifecycle.workflows.map(rawOf), notifications),
    processes: processFacts(lifecycle.workflows.map(rawOf), lifecycle.roles.map(rawOf), processes),
    access: accessFacts(access),
    branding: brandFacts(notifications.brandings, logos),
    reviews: reviewFacts(reviews, sourceNames, new Map(lifecycle.roles.map(rawOf).map((r) => [str(r.id), str(r.name)]))),
    schedules: scheduleFacts(schedules),
    clusters: [...clusterNames].map(([id, name]) => ({
      name,
      appliances: appliances.filter((v) => str(v.clusterId) === id).map((v) => ({ name: applianceName(v), listedName: str(v.name), address: applianceAddress(v) })),
    })),
    sources,
    contracts: contractFacts(data, reads, sources, ruleOf, labels),
    profiles,
    attributes: [...attributes.values()],
    transforms: data.transforms.length,
    customRules: [...customRules],
  };
}
