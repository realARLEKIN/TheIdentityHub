import type { PlannedItem } from "../visualizers/schedules/plan";
import type { ContractFacts } from "./contractFacts";
import { HIDDEN, isEmpty, requestFact, safeAddress, safeText, safeValue, type RequestFact } from "./requestFacts";
import { endpointsOf, scheduleFacts, tenantFacts, type Endpoint, type TenantFacts } from "./tenantFacts";

/**
 * Ce qu'un tenant Saviynt dit d'une spécification, dans la même forme qu'un tenant ISC.
 *
 * Les attributs d'une connexion contiennent des identifiants : comme pour ISC, seuls sortent les
 * réglages d'une liste fermée et les requêtes HTTP passées par requestFacts.ts. Les autres sont nommés.
 */
type Row = Record<string, unknown>;
/** `null` : la lecture n'a pas abouti, à ne pas confondre avec une liste vide. */
export type SaviyntReads = { /** Détail de chaque connexion, ou sa ligne de liste si le détail n'a pas pu être lu. */ connections: Row[] | null; systems: Row[] | null; endpoints: Row[] | null; technical: Row[] | null; userUpdate: Row[] | null };
export type RuleFact = {
  id: string;
  name: string;
  kind: "technical" | "userUpdate";
  description: string;
  enabled: boolean;
  trigger: string;
  conditions: { open: boolean; attribute: string; op: string; value: string; close: boolean; next: string }[];
  /** Tels que Saviynt les donne ; `application` n'est connue que des règles techniques. */
  actions: { text: string; application: string }[];
  birthright: boolean;
  removesAccess: boolean;
  /** `null` : rien dans la règle ne dit à quel événement elle appartient. */
  event: "joiner" | "mover" | "leaver" | null;
  sure: boolean;
};

const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const rawOf = (r: Row): Row => (r.raw && typeof r.raw === "object" ? obj(r.raw) : r);
const isTrue = (v: unknown) => v === true || /^(true|1|yes|y|on)$/i.test(str(v));
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** Champ sans égard à la casse : la liste des connexions est en majuscules, leur détail en minuscules. */
const get = (r: Row, key: string) => r[key] ?? r[Object.keys(r).find((k) => same(k, key)) ?? key];

/** Saviynt rend les secrets masqués. */
const MASKED = /^[*•xX]{3,}$/;
const SECRET_KEY = /(password|passwd|pwd|passphrase|secret|token|private_?key|api_?key|access_?key|credentials?)$/i;
const SETTINGS: Record<string, string> = { url: "address", baseurl: "address", base_url: "address", instance_url: "address", connection_url: "address", provisioning_url: "writeAddress", login_url: "tokenAddress", jco_ashost: "address", prov_jco_ashost: "writeAddress", jco_sysnr: "systemNumber", jco_client: "sapClient", tenant_name: "tenantName", port: "port", drivername: "driver", base: "accountScope", searchfilter: "accountFilter", objectfilter: "accountFilter", groupsearchbasedn: "groupScope", forestlist: "domain" };
const IS_ADDRESS = new Set(["address", "writeAddress", "tokenAddress"]);

const CREATE = /^create_?account_?json$/i;
const UPDATE = /^update_?account_?json$/i;
const WRITES = /^(create|update|enable|disable|remove|delete|add|modify|reset|change|grant|revoke|provision).*(json|query|script)$/i;
/** Ces deux-là transforment ce qui entre dans Saviynt, ils n'écrivent pas dans le système. */
const TRANSFORMS = /^(modify_?user_?data_?json|update_?user_?json)$/i;
const ACCOUNT_MAPPING = /^(import_?account_?ent_?json|account_?import_?mapping|account_?attributes?)$/i;
const USER_MAPPING = /^(import_?user_?json|user_?import_?mapping|user_?attributes?)$/i;

const parse = (v: unknown): unknown => {
  if (v && typeof v === "object") return v;
  const s = str(v);
  if (!/^[[{]/.test(s)) return null;
  try {
    return JSON.parse(s) as unknown;
  } catch {
    return null;
  }
};
type Mapping = { field: string; path: string; type: string };
/** « NAME::sAMAccountName#String » (Active Directory) ou `{ "name": "userName~#~char" }` (les autres). */
function mappingsOf(value: unknown): Mapping[] {
  const text = typeof value === "string" ? value : "";
  if (text.includes("::")) return [...text.matchAll(/(\w+)::([^#,\]"]+?)(?:#(\w+))?(?=\s*(?:["',\]]|$))/g)].map((m) => ({ field: m[1].toLowerCase(), path: m[2].trim(), type: (m[3] ?? "").toLowerCase() }));
  const out: Mapping[] = [];
  const read = (map: Row) => {
    for (const [field, v] of Object.entries(map)) {
      const [path, type = ""] = str(v).split("~#~");
      if (path) out.push({ field: field.toLowerCase(), path, type: type.toLowerCase() });
    }
  };
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else for (const [k, x] of Object.entries(obj(v))) /^(colstopropsmap|importmapping)$/i.test(k) ? read(obj(x)) : walk(x);
  };
  const parsed = parse(value);
  walk(parsed);
  if (!out.length && Object.values(obj(parsed)).some((v) => str(v).includes("~#~"))) read(obj(parsed));
  return [...new Map(out.map((m) => [m.field, m])).values()];
}
const TYPES: Record<string, string> = { char: "string", number: "int", bool: "boolean" };

/** Réglages techniques d'un appel, sans intérêt pour un lecteur : ni repris ni nommés. */
const NOISE = new Set(["name", "connection", "url", "httpMethod", "httpHeaders", "httpParams", "successResponses", "unsuccessResponses", "http", "listField", "keyField", "colsToPropsMap", "callOrder", "stageNumber", "httpContentType"]);
/** Tout objet qui porte une adresse et une méthode HTTP est un appel, où qu'il soit dans le JSON. */
function requestsOf(attribute: string, value: unknown): { fact: RequestFact; url: string }[] {
  const out: { fact: RequestFact; url: string }[] = [];
  const walk = (v: unknown, key: string, parent: Row) => {
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${i + 1}`, {}));
    const e = obj(v);
    const [url, method] = [str(e.url), str(e.httpMethod)];
    if (url && method) {
      const around = key === "http" ? parent : {};
      const all: Row = { ...around, ...e };
      const params = e.httpParams;
      const codes = obj(e.successResponses ?? around.successResponses).statusCode;
      const label = str(all.name) || (key === "http" ? str(around["@key"]) : key);
      out.push({
        url,
        fact: requestFact({
          uniqueNameForEndPoint: [attribute, label].filter(Boolean).join(" · "),
          httpMethodType: method,
          contextUrl: url,
          header: e.httpHeaders,
          body: typeof params === "string" ? { bodyFormat: "raw", jsonBody: params } : isEmpty(params) ? undefined : /x-www-form-urlencoded/i.test(str(e.httpContentType)) ? { bodyFormData: params } : { bodyFormat: "raw", jsonBody: JSON.stringify(params) },
          resMappingObj: Object.fromEntries(Object.entries(obj(all.colsToPropsMap)).map(([k, x]) => [k, str(x).split("~#~")[0]])),
          rootPath: all.listField,
          responseCode: codes,
          ...Object.fromEntries(Object.entries(all).filter(([k]) => !NOISE.has(k) && k !== "@key")),
        }),
      });
    }
    for (const [k, x] of Object.entries(e)) if (x && typeof x === "object") walk(x, k, { ...e, "@key": key });
  };
  walk(parse(value), "", {});
  return out;
}
const hasCall = (v: unknown) => requestsOf("", v).length > 0;

/** Compte les secrets, sans en sortir ni la valeur ni le nom, y compris dans le JSON d'un attribut. */
function countSecrets(v: unknown, key = ""): number {
  if (Array.isArray(v)) return v.reduce<number>((n, x) => n + countSecrets(x, key), 0);
  if (v && typeof v === "object") return Object.entries(v).reduce((n, [k, x]) => n + countSecrets(x, k), 0);
  const s = str(v);
  if (!s) return 0;
  if (MASKED.test(s) || (SECRET_KEY.test(key) && !/^\S*\$\{[^}]+\}$/.test(s))) return 1;
  const nested = parse(s);
  return nested ? countSecrets(nested) : 0;
}

/** `{ "cn": "${user.displayname}" }` : une valeur par attribut de compte. */
function valuesOf(value: unknown): NonNullable<ContractFacts["create"]> {
  return Object.entries(obj(parse(value))).map(([name, v]) => {
    const text = safeValue(typeof v === "string" ? v.trim() : JSON.stringify(v ?? ""), name);
    return { name, steps: [], nested: false, required: null, pattern: "", hidden: text === HIDDEN, value: text === HIDDEN ? "" : text };
  });
}

/** Port d'une passerelle SAP : 33 suivi du numéro de système. */
const sap = (a: Row, prefix: string): Endpoint[] => {
  const nr = str(get(a, `${prefix}JCO_SYSNR`));
  return endpointsOf({ host: get(a, `${prefix}JCO_ASHOST`) }).map((e) => ({ ...e, protocol: "RFC", port: /^\d{1,2}$/.test(nr) ? `33${nr.padStart(2, "0")}` : "?" }));
};
function endpointsOfConnection(a: Row, urls: string[]): Endpoint[] {
  const plain = Object.fromEntries(Object.entries(a).filter(([k, v]) => !/JCO_ASHOST$/i.test(k) && typeof v === "string"));
  const all = [...endpointsOf(plain), ...sap(a, ""), ...sap(a, "PROV_"), ...urls.flatMap((url) => endpointsOf({ url }))];
  return [...new Map(all.map((e) => [`${e.host.toLowerCase()}:${e.port}`, e])).values()];
}

/** Une règle de corrélation d'un seul attribut se lit en deux colonnes ; les autres restent telles quelles. */
function correlationOf(rule: string): NonNullable<ContractFacts["correlation"]>[number] {
  const [a, b] = [/^\W*users?\.(\w+)\W*=\W*accounts?\.(\w+)\W*$/i.exec(rule), /^\W*accounts?\.(\w+)\W*=\W*users?\.(\w+)\W*$/i.exec(rule)];
  const [identity, account] = a ? [a[1], a[2]] : b ? [b[2], b[1]] : ["", ""];
  return { identity, account, operation: identity ? "=" : "", ignoreCase: false, match: "", filter: identity ? "" : safeText(rule) };
}

function contractOf(id: string, name: string, connection: Row | null, systems: Row[], endpoints: Row[] | null): { contract: ContractFacts; endpoints: Endpoint[]; users: Mapping[]; transforms: boolean } {
  const detail = connection && get(connection, "connectionattributes");
  const attributes = detail && typeof detail === "object" ? Object.fromEntries(Object.entries(obj(detail)).map(([k, v]) => [k, v])) : null;
  const a = attributes ?? {};
  const filled = Object.entries(a).filter(([, v]) => !isEmpty(v));
  const readable = filled.filter(([, v]) => !MASKED.test(str(v)));
  const named = (pattern: RegExp) => readable.filter(([k]) => pattern.test(k));
  const known = (pattern: RegExp) => Object.keys(a).some((k) => pattern.test(k));

  const settings: ContractFacts["settings"] = [];
  const shown = new Set<string>();
  for (const [k, v] of readable) {
    const key = SETTINGS[k.toLowerCase()];
    if (!key || typeof v === "object") continue;
    shown.add(k);
    settings.push({ key, value: IS_ADDRESS.has(key) ? safeAddress(str(v)) : safeValue(str(v)) });
  }
  const requests = readable.flatMap(([k, v]) => requestsOf(k, v).map((r) => ({ ...r, attribute: k })));
  const broken = readable.filter(([k, v]) => /json|mapping/i.test(k) && /^[[{]/.test(str(v)) && parse(v) === null && !mappingsOf(v).length).map(([k]) => k);

  const account = named(ACCOUNT_MAPPING);
  const mapped = account.flatMap(([, v]) => mappingsOf(v));
  const field = (m: Mapping) => (m.field === "accountid" ? "id" : m.field === "name" ? "name" : "");
  const part = (pattern: RegExp) => {
    if (!attributes || !known(pattern)) return null;
    const set = named(pattern);
    if (set.some(([k]) => broken.includes(k))) return null;
    return { creates: set.length > 0, byRequest: set.some(([, v]) => hasCall(v)), values: set.flatMap(([, v]) => (hasCall(v) ? [] : valuesOf(v))) };
  };
  const [create, update] = [part(CREATE), part(UPDATE)];
  const users = named(USER_MAPPING).flatMap(([, v]) => mappingsOf(v));
  const transforms = named(/^modify_?user_?data_?json$/i);
  const writes = readable.some(([k]) => WRITES.test(k) && !TRANSFORMS.test(k));
  const types = named(/^import_?account_?ent_?json$/i).flatMap(([, v]) => Object.entries(obj(obj(obj(parse(v)).entitlementParams).entTypes)));
  const listed = named(/^access_?import_?list$/i).flatMap(([, v]) => str(v).split(",").map((x) => x.trim()).filter(Boolean));
  const names = (endpoints ?? []).map((e) => str(e.displayName) || str(e.endpointname));
  const perEndpoint = (key: string) => (endpoints ?? []).flatMap((e, i) => (str(e[key]) ? [{ endpoint: names[i], value: str(e[key]) }] : []));
  const correlations = [...new Map(perEndpoint("userAccountCorrelationRule").map((r) => [r.value, r.value])).values()];
  const accountNames = perEndpoint("accountNameRule");
  const distinct = new Set(accountNames.map((r) => r.value)).size > 1;
  const workflows = (["accessAddWorkflow", "accessRemoveWorkflow"] as const).flatMap((key) => [...new Set(systems.map((s) => str(s[key])).filter(Boolean))].map((name) => ({ key, name })));

  return {
    endpoints: endpointsOfConnection(a, requests.map((r) => r.url)),
    users,
    transforms: transforms.length > 0,
    contract: {
      id,
      name,
      type: connection ? str(get(connection, "connectiontype")) : "",
      description: connection ? str(get(connection, "connectiondescription")) : "",
      owner: "",
      cluster: null,
      file: false,
      writes: writes || systems.some((s) => str(s.provisioningConnection)) ? true : Object.keys(a).some((k) => WRITES.test(k) && !TRANSFORMS.test(k)) ? false : null,
      profiles: users.length ? [name] : [],
      deleteThreshold: null,
      settings,
      otherSettings: readable.map(([k]) => k).filter((k) => !shown.has(k) && !SECRET_KEY.test(k) && !requests.some((r) => r.attribute === k)).sort(),
      secrets: countSecrets(a),
      requests: requests.map((r) => r.fact),
      schema: mapped.length ? { attributes: mapped.map((m) => ({ name: m.path, type: TYPES[m.type] ?? m.type, multi: false, entitlement: false, group: "", field: m.field })), accountId: mapped.find((m) => field(m) === "id")?.path ?? "", accountName: mapped.find((m) => field(m) === "name")?.path ?? "" } : null,
      correlation: endpoints && endpoints.length ? correlations.map(correlationOf) : null,
      create: create && create.values,
      creates: Boolean(create?.creates),
      createsByRequest: Boolean(create?.byRequest),
      sync: update && update.values.map((v) => ({ identity: v.hidden ? HIDDEN : (v.value ?? ""), account: v.name })),
      syncsByRequest: Boolean(update?.byRequest),
      syncOff: 0,
      access: types.length || listed.length ? [...types.map(([type, v]) => ({ name: type, enabled: true, entitlements: mappingsOf(v).filter((m) => m.field === "entitlement_value").map((m) => m.path), apps: names })), ...listed.map((type) => ({ name: type, enabled: true, entitlements: [], apps: names }))] : null,
      rules: [...new Map(accountNames.map((r) => [distinct ? r.endpoint : "", { key: "accountNameRule", name: safeText(distinct ? `${r.endpoint}: ${r.value}` : r.value) }])).values(), ...workflows],
      manager: null,
      nativeChange: null,
      systems: systems.map((s) => str(s.displayName) || str(s.systemname)),
      endpoints: names,
      automated: systems.length ? systems.every((s) => isTrue(s.automatedProvisioning)) : null,
      asks: [
        ...(connection ? [] : [{ part: "base" as const, key: "noConnection", names: [] }]),
        ...(users.length ? [{ part: "base" as const, key: "importsPeople", names: [] }] : []),
        ...(connection && !attributes ? [{ part: "settings" as const, key: "noDetail", names: [] }] : []),
        ...(broken.length ? [{ part: "settings" as const, key: "unreadable", names: broken }] : []),
        ...(transforms.length ? [{ part: "rules" as const, key: "transformsPeople", names: transforms.map(([k]) => k) }] : []),
      ],
    },
  };
}

/* ─── Règles ─── */

const ENDS = /^(enddate|terminat\w*|lastworkingday|leavedate)$/i;
const MOVES = /^(department\w*|dept\w*|title|job\w*|manager|owner|location\w*|city|country|costcenter|company\w*|employeetype|employeeclass|orgunitid|region|site\w*)$/i;
const CHANGES = /chang|updat|modif/i;
const OFF = /^(0|inactive|false|disabled|off)$/i;

/** Placée d'office seulement si la condition est sans ambiguïté ; sinon l'événement est proposé, ou rien. */
function placeRule(r: Pick<RuleFact, "kind" | "birthright" | "conditions" | "trigger">): Pick<RuleFact, "event" | "sure"> {
  if (r.kind === "technical") return r.birthright ? { event: "joiner", sure: true } : { event: null, sure: false };
  const on = (pattern: RegExp) => r.conditions.filter((c) => pattern.test(c.attribute));
  if (on(/^statuskey$/i).some((c) => OFF.test(c.value) && !/not/i.test(c.op))) return { event: "leaver", sure: true };
  if (on(ENDS).length) return { event: "leaver", sure: false };
  if (on(MOVES).some((c) => CHANGES.test(c.op) || CHANGES.test(c.value))) return { event: "mover", sure: true };
  if (/creat|insert|\bnew\b/i.test(r.trigger)) return { event: "joiner", sure: false };
  return { event: null, sure: false };
}

const words = (r: Row, skip: string[] = []) =>
  Object.entries(r)
    .filter(([k, v]) => !skip.includes(k) && str(v) && !/id$|key$|bracket|order/i.test(k))
    .map(([, v]) => str(v));

function ruleFact(raw: Row, kind: RuleFact["kind"]): RuleFact {
  const name = str(raw.ruleName) || str(raw.ruleId);
  const base = {
    id: `sav:rule:${kind}:${str(raw.ruleId) || name}`.slice(0, 90),
    name,
    kind,
    description: safeText(str(raw.ruleDescription)),
    enabled: !OFF.test(raw.status === false ? "false" : str(raw.status)),
    trigger: str(raw.triggerEvent),
    conditions: rows(raw.conditions).map((c) => ({ open: isTrue(c.openBracket) || str(c.openBracket) === "(", attribute: str(c.attribute) || words(c, ["condition", "conditionType", "objectValue", "nextCondition"]).join(" "), op: str(c.condition), value: safeText(str(c.objectValue)), close: isTrue(c.closeBracket) || str(c.closeBracket) === ")", next: str(c.nextCondition).toUpperCase() })),
    actions: (Array.isArray(raw.actions) ? raw.actions : []).map((x) => {
      const a = obj(x);
      if (typeof x === "string") return { text: safeText(x), application: "" };
      // Seule la forme des règles techniques est documentée ; ailleurs, les valeurs sont rendues telles quelles.
      if (kind === "technical" && str(a.objectType).includes("::")) return { text: safeText([str(a.objectAttribute), str(a.object)].filter(Boolean).join(": ")), application: str(a.objectType).split("::")[0].trim() };
      return { text: safeText(words(a).join(" · ")), application: "" };
    }),
    birthright: isTrue(raw.birthright),
    removesAccess: isTrue(raw.removeBirthrightAccess),
  };
  return { ...base, ...placeRule(base) };
}

const NO_ISC = { sources: [], identityProfiles: [], identityAttributes: [], transforms: [], schemasBySource: {}, provisioningPoliciesBySource: {}, attributeSyncBySource: {} } as unknown as Parameters<typeof tenantFacts>[0];

export function saviyntFacts(reads: SaviyntReads, env: Pick<TenantFacts, "classification" | "tenantName" | "host" | "failed">, schedules: PlannedItem[] = []): TenantFacts {
  const connections = (reads.connections ?? []).map(rawOf);
  const systems = (reads.systems ?? []).map(rawOf);
  const endpoints = reads.endpoints && reads.endpoints.map(rawOf);
  const nameOf = (c: Row) => str(get(c, "connectionname"));
  const linked = (s: Row, name: string) => [str(s.connectionname), str(s.provisioningConnection)].some((n) => n && same(n, name));
  const endpointsFor = (list: Row[]) => endpoints && endpoints.filter((e) => list.some((s) => same(str(s.systemname), str(e.securitysystem))));
  const found = [
    ...connections.filter(nameOf).map((c) => {
      const mine = systems.filter((s) => linked(s, nameOf(c)));
      return contractOf(`connection:${nameOf(c)}`, nameOf(c), c, mine, endpointsFor(mine));
    }),
    // Un système sans connexion existe aussi : ses comptes se gèrent autrement, et ça se demande.
    ...systems.filter((s) => reads.connections && !connections.some((c) => linked(s, nameOf(c)))).map((s) => contractOf(`system:${str(s.systemname)}`, str(s.displayName) || str(s.systemname), null, [s], endpointsFor([s]))),
  ];

  const people = found.filter((f) => f.users.length);
  const attributes = new Map<string, TenantFacts["attributes"][number]>();
  for (const f of people) {
    for (const m of f.users) {
      const row = attributes.get(m.field) ?? { key: m.field, name: m.field, rules: {} };
      row.rules[f.contract.id] = { steps: [{ key: "saviynt.accountAttribute", params: { label: `${f.contract.name}.${m.path}` } }] as TenantFacts["attributes"][number]["rules"][string]["steps"], nested: false, inputs: [`${f.contract.name}: ${m.path}`] };
      attributes.set(m.field, row);
    }
  }
  return {
    ...tenantFacts(NO_ISC, env, []),
    platform: "saviynt",
    sources: found.filter((f) => f.contract.id.startsWith("connection:")).map((f) => ({ name: f.contract.name, type: f.contract.type, cluster: null, file: false, endpoints: f.endpoints, creates: f.contract.creates, sync: (f.contract.sync ?? []).map((s) => s.account) })),
    contracts: found.map((f) => f.contract),
    profiles: people.map((f) => ({ id: f.contract.id, name: f.contract.name, source: f.contract.name })),
    attributes: [...attributes.values()],
    customRules: found.filter((f) => f.transforms).map((f) => f.contract.name),
    rules: [...(reads.technical ?? []).map((r) => ruleFact(rawOf(r), "technical")), ...(reads.userUpdate ?? []).map((r) => ruleFact(rawOf(r), "userUpdate"))],
    // Le fuseau par défaut de l'agenda n'est pas lu sur le tenant.
    schedules: scheduleFacts(schedules).map((s, i) => ({ ...s, timeZone: schedules[i].timeZoneSource === "item" ? s.timeZone : "", provisioning: /wsretry|provision/i.test(`${schedules[i].name} ${schedules[i].target}`) })),
  };
}
