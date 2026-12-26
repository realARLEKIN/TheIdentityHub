import type { IscRawModel } from "../visualizers/isc/load.service";
import type { Explain } from "../visualizers/isc/model";
import { HIDDEN, isEmpty, requestFact, safeAddress, safeValue, type RequestFact } from "./requestFacts";

/**
 * Contrat d'interface d'une source : ce que le tenant en dit, partie par partie. `null` : la lecture
 * n'a pas abouti, à ne pas confondre avec une partie vide.
 */
type Row = Record<string, unknown>;
type RuleReader = (definition: unknown) => { steps: Explain[]; nested: boolean };
/** Lectures propres aux contrats, par id de source ; une source absente n'a pas pu être lue. */
export type ContractReads = { correlation: Record<string, Row>; nativeChange: Record<string, Row>; accessProfiles: Row[] | null };
export type ContractFacts = {
  id: string;
  name: string;
  type: string;
  description: string;
  owner: string;
  cluster: string | null;
  file: boolean;
  /** `null` : la source ne dit pas si elle sait écrire. */
  writes: boolean | null;
  profiles: string[];
  deleteThreshold: number | null;
  settings: { key: string; value: string }[];
  /** Réglages renseignés dont la valeur n'est pas reprise. */
  otherSettings: string[];
  secrets: number;
  requests: RequestFact[];
  schema: { attributes: { name: string; type: string; multi: boolean; entitlement: boolean; group: string; /** Saviynt : champ du compte qui le reçoit. */ field?: string }[]; accountId: string; accountName: string } | null;
  correlation: { identity: string; account: string; operation: string; ignoreCase: boolean; match: string; filter: string }[] | null;
  create: { name: string; steps: Explain[]; nested: boolean; /** `null` : le tenant ne le dit pas. */ required: boolean | null; pattern: string; hidden: boolean; /** Saviynt : l'expression telle quelle. */ value?: string }[] | null;
  /** Une politique de création existe sur la source. */
  creates: boolean;
  sync: { identity: string; account: string }[] | null;
  syncOff: number;
  access: { name: string; enabled: boolean; entitlements: string[]; apps: string[] }[] | null;
  rules: { key: string; name: string }[];
  manager: { account: string; identity: string } | null;
  nativeChange: { enabled: boolean; operations: string[] } | null;
  /** Saviynt : ce que porte la connexion, et ce qu'elle laisse à demander. */
  systems?: string[];
  endpoints?: string[];
  automated?: boolean | null;
  /** Saviynt : statuts de compte et seuils d'import ; vide : non configuré, `null` : le tenant n'en parle pas. */
  thresholds?: { name: string; value: string }[] | null;
  /** Une partie des valeurs n'a pas pu être tirée des requêtes HTTP. */
  createsByRequest?: boolean;
  syncsByRequest?: boolean;
  /** Ce que la connexion sait faire en plus de créer et mettre à jour ; `value` vide : rien n'est configuré. */
  operations?: { key: string; value: string }[] | null;
  /** Demande d'accès, par endpoint ; `null` dans une ligne : le tenant ne donne pas ce champ. */
  request?: { endpoint: string; requestable: boolean | null; query: string | null; accountName: string | null }[] | null;
  /** Champs du formulaire de demande (dynamic attributes). */
  form?: { endpoint: string; name: string; type: string; requestType: string; required: boolean | null; readOnly: boolean; hidden: ("create" | "update")[]; values: string; preset: string; format: string; column: string; parent: string }[] | null;
  asks?: { part: "base" | "settings" | "operations" | "request" | "rules"; key: string; names: string[] }[];
};

const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const isTrue = (v: unknown) => v === true || v === "true";
const rawOf = (r: Row): Row => (r.raw && typeof r.raw === "object" ? obj(r.raw) : r);

/** Réglages dont la valeur est utile et sans danger. Tout autre réglage n'est que nommé. */
const ADDRESSES: Record<string, string> = { genericWebServiceBaseUrl: "address", url: "address", host: "address", token_url: "tokenAddress" };
const VALUES: Record<string, string> = { port: "port", useSSL: "ssl", authenticationMethod: "signIn", grant_type: "grantType", timeoutInSeconds: "timeout", driverClass: "driver", SQL: "query", delimiter: "delimiter", filetype: "fileType", fileEncoding: "encoding", encoding: "encoding" };
const SECRET_KEY = /(password|passwd|passphrase|secret|token|private_?key|api_?key|credentials?)$/i;

/** Compte les secrets renseignés, sans en sortir ni la valeur ni le nom. */
function countSecrets(v: unknown, listed: Set<string>): number {
  if (Array.isArray(v)) return v.reduce<number>((n, x) => n + countSecrets(x, listed), 0);
  if (!v || typeof v !== "object") return 0;
  return Object.entries(v).reduce((n, [k, x]) => n + (k !== "encrypted" && (listed.has(k) || SECRET_KEY.test(k)) && typeof x === "string" && x !== "" ? 1 : countSecrets(x, listed)), 0);
}

export function settingsOf(connectorAttributes: unknown): Pick<ContractFacts, "settings" | "otherSettings" | "secrets" | "requests"> {
  const a = obj(connectorAttributes);
  const listed = new Set(str(a.encrypted).split(",").map((k) => k.trim()).filter(Boolean));
  const settings: ContractFacts["settings"] = [];
  const known = new Set(["encrypted", "connectionParameters"]);
  const add = (key: string, value: string) => value && settings.push({ key, value });

  for (const [attribute, key] of [...Object.entries(ADDRESSES), ...Object.entries(VALUES)]) {
    if (listed.has(attribute) || isEmpty(a[attribute]) || typeof a[attribute] === "object") continue;
    known.add(attribute);
    const value = typeof a[attribute] === "string" ? (a[attribute] as string) : String(a[attribute]);
    // Un séparateur peut être une tabulation : on ne le rogne pas.
    add(key, attribute in ADDRESSES ? safeAddress(value.trim()) : safeValue(attribute === "delimiter" ? value.replace("\t", "\\t") : value.trim()));
  }
  for (const d of rows(a.domainSettings)) {
    known.add("domainSettings");
    const ssl = isTrue(d.useSSL);
    const servers = (Array.isArray(d.servers) ? d.servers : [d.servers]).map(str).filter(Boolean).map((s) => `${s}:${str(d.port) || (ssl ? "636" : "389")} (${ssl ? "LDAPS" : "LDAP"})`);
    add("domain", [str(d.domainDN), ...servers].filter(Boolean).map((v) => safeValue(v)).join("\n"));
  }
  for (const key of Object.keys(a).filter((k) => /searchDNs?$/i.test(k) && Array.isArray(a[k]))) {
    known.add(key);
    add(/group/i.test(key) ? "groupScope" : "accountScope", rows(a[key]).map((s) => [str(s.searchDN), str(s.iterateSearchFilter)].filter(Boolean).map((v) => safeValue(v)).join("  ")).filter(Boolean).join("\n"));
  }
  if (str(a.IQServiceHost)) {
    for (const k of ["IQServiceHost", "IQServicePort", "useTLSForIQService"]) known.add(k);
    add("iqService", safeValue(`${str(a.IQServiceHost)}:${str(a.IQServicePort) || "5050"}${isTrue(a.useTLSForIQService) ? " (TLS)" : ""}`));
  }

  return {
    settings,
    otherSettings: Object.keys(a).filter((k) => !known.has(k) && !listed.has(k) && !SECRET_KEY.test(k) && !isEmpty(a[k])).sort(),
    secrets: countSecrets(a, listed),
    requests: rows(a.connectionParameters)
      .map((r, i) => ({ r, order: Number(str(r.sequenceNumberForEndpoint)) || i + 1 }))
      .sort((x, y) => x.order - y.order)
      .map(({ r }) => requestFact(r)),
  };
}

export function contractFacts(data: IscRawModel["data"], reads: ContractReads, basics: { cluster: string | null; file: boolean; creates: boolean }[], ruleOf: RuleReader, labels: Map<string, string>): ContractFacts[] {
  const label = (name: string) => labels.get(name) || name;
  return data.sources.map(rawOf).map((s, i) => {
    const id = str(s.id);
    const schemas = data.schemasBySource[id];
    const account = schemas?.map(rawOf).find((x) => str(x.name).toLowerCase() === "account");
    const policies = data.provisioningPoliciesBySource[id];
    const sync = data.attributeSyncBySource[id];
    const correlation = reads.correlation[id];
    const change = reads.nativeChange[id];
    const manager = obj(s.managerCorrelationMapping);
    return {
      id,
      name: str(s.name),
      type: str(s.type) || str(s.connectorName),
      description: str(s.description),
      owner: str(obj(s.owner).name),
      cluster: basics[i].cluster,
      file: basics[i].file,
      creates: basics[i].creates,
      writes: Array.isArray(s.features) ? s.features.includes("PROVISIONING") : null,
      profiles: data.identityProfiles.map(rawOf).filter((p) => str(obj(p.authoritativeSource).id) === id).map((p) => str(p.name)),
      deleteThreshold: typeof s.deleteThreshold === "number" ? s.deleteThreshold : null,
      ...settingsOf(s.connectorAttributes),
      schema: schemas
        ? {
            attributes: rows(account?.attributes).map((x) => ({ name: str(x.name), type: str(x.type).toLowerCase(), multi: x.isMulti === true || x.isMultiValued === true, entitlement: x.isEntitlement === true, group: str(obj(x.schema).name) })),
            accountId: str(account?.identityAttribute),
            accountName: str(account?.displayAttribute),
          }
        : null,
      // `property` est l'attribut d'identité, `value` celui du compte.
      correlation: correlation ? rows(correlation.attributeAssignments).map((x) => ({ identity: label(str(x.property)), account: str(x.value), operation: str(x.operation), ignoreCase: x.ignoreCase === true, match: str(x.matchMode), filter: x.complex === true ? str(x.filterString) : "" })) : null,
      create: policies
        ? policies.map(rawOf).filter((p) => str(p.usageType) === "CREATE").flatMap((p) => rows(p.fields)).map((x) => {
            const name = str(x.name);
            const type = str(obj(x.transform).type);
            const rule = isEmpty(x.transform) ? { steps: [], nested: false } : ruleOf(x.transform);
            // Le mot de passe initial peut être écrit en dur, même derrière un transform nommé.
            const secret = str(x.type) === "secret" || SECRET_KEY.test(name);
            const hidden = (secret && !["", "rule", "identityAttribute"].includes(type)) || rule.steps.some((e) => Object.values(e.params).some((v) => typeof v === "string" && safeValue(v) === HIDDEN));
            return { name, steps: hidden ? [] : rule.steps.map(({ key, params }) => ({ key, params })), nested: rule.nested && !hidden, required: x.isRequired === true, pattern: hidden ? "" : safeValue(str(obj(x.attributes).template), name), hidden };
          })
        : null,
      sync: sync ? rows(sync.attributes).filter((x) => x.enabled === true).map((x) => ({ identity: str(x.displayName) || label(str(x.name)), account: str(x.target) })) : null,
      syncOff: rows(sync?.attributes).filter((x) => x.enabled !== true).length,
      access: reads.accessProfiles && reads.accessProfiles.filter((p) => str(obj(p.source).id) === id).map((p) => ({ name: str(p.name), enabled: p.enabled !== false, entitlements: rows(p.entitlements).map((e) => str(e.name) || str(e.value)).filter(Boolean), apps: rows(p.apps).map((x) => str(x.name)).filter(Boolean) })),
      rules: (["accountCorrelationRule", "managerCorrelationRule", "beforeProvisioningRule"] as const).map((key) => ({ key, name: str(obj(s[key]).name) })).filter((r) => r.name),
      manager: str(manager.accountAttributeName) ? { account: str(manager.accountAttributeName), identity: label(str(manager.identityAttributeName)) } : null,
      nativeChange: change ? { enabled: change.enabled === true, operations: Array.isArray(change.operations) ? change.operations.map(str).filter(Boolean) : [] } : null,
    };
  });
}
