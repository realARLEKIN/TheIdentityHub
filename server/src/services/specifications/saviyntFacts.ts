import type { PlannedItem } from "../visualizers/schedules/plan";
import type { ContractFacts } from "./contractFacts";
import { HIDDEN, isEmpty, requestFact, safeAddress, safeBody, safeText, safeValue, type RequestFact } from "./requestFacts";
import { SAVIYNT_KEYS } from "./pack";
import { endpointsOf, scheduleFacts, tenantFacts, type Endpoint, type TenantFacts } from "./tenantFacts";

/**
 * Ce qu'un tenant Saviynt dit d'une spécification, dans la même forme qu'un tenant ISC.
 *
 * Les attributs d'une connexion contiennent des identifiants : comme pour ISC, seuls sortent les
 * réglages d'une liste fermée et les requêtes HTTP passées par requestFacts.ts. Les autres sont nommés.
 */
type Row = Record<string, unknown>;
/** `null` : la lecture n'a pas abouti, à ne pas confondre avec une liste vide. */
export type SaviyntReads = { /** Détail de chaque connexion, ou sa ligne de liste si le détail n'a pas pu être lu. */ connections: Row[] | null; systems: Row[] | null; endpoints: Row[] | null; technical: Row[] | null; userUpdate: Row[] | null; dynamicAttributes: Row[] | null };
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
const has = (r: Row, key: string) => Object.keys(r).some((k) => same(k, key));

/** Saviynt rend les secrets masqués. */
const MASKED = /^[*•xX]{3,}$/;
const SECRET_KEY = /(password|passwd|pwd|passphrase|secret|token|private_?key|api_?key|access_?key|credentials?)$/i;
const SETTINGS: Record<string, string> = { url: "address", baseurl: "address", base_url: "address", instance_url: "address", connection_url: "address", provisioning_url: "writeAddress", login_url: "tokenAddress", jco_ashost: "address", prov_jco_ashost: "writeAddress", jco_sysnr: "systemNumber", jco_client: "sapClient", tenant_name: "tenantName", port: "port", drivername: "driver", base: "accountScope", searchfilter: "accountFilter", objectfilter: "accountFilter", groupsearchbasedn: "groupScope", forestlist: "domain" };
const IS_ADDRESS = new Set(["address", "writeAddress", "tokenAddress"]);

const CREATE = /^create_?account_?json$/i;
const UPDATE = /^update_?account_?json$/i;
const WRITES = /^(create|update|enable|disable|remove|delete|add|modify|reset|change|grant|revoke|provision|deprovision|lock|unlock|firefighter).*(json|query|script|command|payload|action)$/i;
/** Ces deux-là transforment ce qui entre dans Saviynt, ils n'écrivent pas dans le système. */
const TRANSFORMS = /^(modify_?user_?data_?json|update_?user_?json)$/i;
/** Le même geste porte un nom différent selon le connecteur ; l'ordre est celui de la vie d'un compte. */
const OPERATIONS: [string, RegExp][] = [
  ["createAccount", /^(create|provision)account$/],
  ["updateAccount", /^(update|modify)account$/],
  ["enable", /^enableaccount$/],
  ["disable", /^disableaccount$/],
  ["lock", /^lockaccount$/],
  ["unlock", /^unlockaccount$/],
  ["removeAccount", /^(remove|delete|deprovision)account$/],
  ["addAccess", /^(add|grant)access$/],
  ["removeAccess", /^(remove|revoke)access$/],
  ["password", /^(change|reset|resetandchange)pass(word|wrd|wd)?$/],
];
const operationOf = (attribute: string) => {
  const name = attribute.toLowerCase().replace(/_/g, "").replace(/(json|query|script|command|payload|action)$/, "");
  return OPERATIONS.find(([, pattern]) => pattern.test(name))?.[0];
};
const ACCOUNT_MAPPING = /^(import_?account_?ent_?json|account_?import_?mapping|account_?attributes?)$/i;
const USER_MAPPING = /^(import_?user_?json|user_?import_?mapping|user_?attributes?)$/i;

/**
 * Saviynt accepte des JSON qui n'en sont pas tout à fait : guillemets dans une expression `${…}`, expression
 * ou clé sans guillemets, retour à la ligne dans un texte, virgule en trop. Les valeurs ne changent pas.
 */
function repair(s: string): string {
  let out = "";
  let [quoted, bare, depth] = [false, false, 0];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (!quoted && !bare) {
      const word = /^[A-Za-z_][\w.]*/.exec(s.slice(i, i + 200))?.[0];
      if (word) {
        out += /^(true|false|null)$/.test(word) ? word : JSON.stringify(word);
        i += word.length - 1;
      } else if (c === "$" && s[i + 1] === "{") {
        out += '"${';
        [bare, depth] = [true, 1];
        i++;
      } else if (c === '"') {
        out += c;
        quoted = true;
      } else if (c !== "," || !/^\s*[}\]]/.test(s.slice(i + 1, i + 200))) out += c;
    } else if (c === "\\") out += /["\\/bfnrtu]/.test(s[i + 1] ?? "") ? c + s[++i] : "\\\\";
    else if (c === '"' && !depth) {
      out += c;
      quoted = false;
    } else {
      if (c === "{" && (depth || s[i - 1] === "$")) depth++;
      else if (c === "}" && depth) depth--;
      out += c === '"' ? '\\"' : c < " " ? JSON.stringify(c).slice(1, -1) : c;
      if (bare && !depth) {
        out += '"';
        bare = false;
      }
    }
  }
  return out;
}
const parse = (v: unknown): unknown => {
  if (v && typeof v === "object") return v;
  const s = str(v);
  if (!/^[[{]/.test(s)) return null;
  for (const read of [() => s, () => repair(s)]) {
    try {
      return JSON.parse(read()) as unknown;
    } catch {
      /* essai suivant */
    }
  }
  return null;
};
/** Une ligne par valeur, à toute profondeur : `ADDRESS.LASTNAME`. `separator` : entre les valeurs d'une liste. */
function flat(value: unknown, path = "", separator = ", "): [string, string][] {
  if (!value || typeof value !== "object") return [[path, value === null ? "null" : str(value) || String(value ?? "")]];
  if (Array.isArray(value)) {
    if (value.every((x) => !x || typeof x !== "object")) return [[path, value.map(String).join(separator)]];
    return value.flatMap((x, i) => flat(x, value.length > 1 ? `${path}[${i + 1}]` : path, separator));
  }
  const entries = Object.entries(value);
  return entries.length ? entries.flatMap(([k, x]) => flat(x, path ? `${path}.${k}` : k, separator)) : path ? [[path, ""]] : [];
}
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
type Call = { fact: RequestFact; url: string; label: string; params: unknown };
function requestsOf(attribute: string, value: unknown): Call[] {
  const out: Call[] = [];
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
        label,
        params,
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
const valuesOf = (value: unknown, prefix = ""): NonNullable<ContractFacts["create"]> =>
  flat(parse(value)).map(([name, v]) => {
    const text = safeValue(v, name);
    return { name: prefix + name, steps: [], nested: false, required: null, pattern: "", hidden: text === HIDDEN, value: text === HIDDEN ? "" : text };
  });
/** Le corps des appels porte les attributs ; `partly` : au moins un appel n'a rien donné à lire. */
function bodiesOf(calls: Call[]): { values: NonNullable<ContractFacts["create"]>; partly: boolean } {
  const read = calls.map((c) => ({ label: c.label, sent: !isEmpty(c.params), values: parse(c.params) ? valuesOf(c.params) : [] }));
  const several = read.filter((c) => c.values.length).length > 1;
  const values = read.flatMap((c) => c.values.map((v) => (several && c.label ? { ...v, name: `${c.label}: ${v.name}` } : v)));
  return { values, partly: !values.length || read.some((c) => c.sent && !c.values.length) };
}

/** Un objet JSON se lit ligne à ligne ; une requête SQL, une commande ou un JSON abîmé reste tel quel. */
function operationText(value: unknown): string {
  const calls = requestsOf("", value);
  if (calls.length) return calls.map(({ fact }) => `${fact.method} ${fact.url}`).join("\n");
  const parsed = parse(value);
  if (!parsed) return safeBody(str(value));
  return flat(parsed, "", "\n").map(([name, v]) => [name, safeValue(v, name)].filter(Boolean).join(": ")).join("\n");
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

/** Statuts et seuils d'import : un attribut à part, ou un objet dans le JSON d'import (REST). `[]` : attribut vide. */
function thresholdsOf(readable: [string, unknown][], attributes: Row | null): [NonNullable<ContractFacts["thresholds"]> | null, string[]] {
  const KEY = /^status_?(and_?)?threshold_?config$/i;
  const out = new Map<string, string>();
  const add = (v: unknown) => flat(v).forEach(([name, value]) => name && out.set(name, safeValue(value, name)));
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else for (const [k, x] of Object.entries(obj(v))) KEY.test(k) && parse(x) ? add(parse(x)) : walk(x);
  };
  const own = readable.filter(([k]) => KEY.test(k)).map(([k, v]) => [k, parse(v)] as const);
  for (const [, v] of own) if (v) Object.keys(obj(v)).some((k) => KEY.test(k)) ? walk(v) : add(v);
  for (const [k, v] of readable) if (!KEY.test(k)) walk(parse(v));
  const names = own.filter(([, v]) => v).map(([k]) => k);
  return [out.size || Object.keys(attributes ?? {}).some((k) => KEY.test(k)) ? [...out].map(([name, value]) => ({ name, value })) : null, names];
}

/** Une liste incomplète ne permet pas de dire « aucun ». */
type Lists = { fields: Row[] | null; allFields: boolean; allSystems: boolean; allEndpoints: boolean };
function contractOf(id: string, name: string, connection: Row | null, systems: Row[], endpoints: Row[] | null, lists: Lists): { contract: ContractFacts; endpoints: Endpoint[]; users: Mapping[]; transforms: boolean } {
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
    // Rempli mais rendu masqué : on ne sait pas ce qu'il contient.
    if (!set.length && filled.some(([k]) => pattern.test(k))) return null;
    const read = set.map(([k, v]) => {
      const calls = requestsOf(k, v);
      if (calls.length) return bodiesOf(calls);
      if (parse(v)) return { values: valuesOf(v), partly: false };
      // Illisible même réparé : le texte tel quel, plutôt que rien.
      const text = safeBody(str(v));
      return { values: [{ name: k, steps: [], nested: false, required: null, pattern: "", hidden: text === HIDDEN, value: text === HIDDEN ? "" : text }], partly: false };
    });
    return { creates: set.length > 0, byRequest: read.some((x) => x.partly), values: read.flatMap((x) => x.values) };
  };
  const [create, update] = [part(CREATE), part(UPDATE)];
  const [thresholds, thresholdNames] = thresholdsOf(readable, attributes);
  const users = named(USER_MAPPING).flatMap(([, v]) => mappingsOf(v));
  const transforms = named(/^modify_?user_?data_?json$/i);
  const writes = readable.some(([k]) => WRITES.test(k) && !TRANSFORMS.test(k));
  const types = named(/^import_?account_?ent_?json$/i).flatMap(([, v]) => Object.entries(obj(obj(obj(parse(v)).entitlementParams).entTypes)));
  const listed = named(/^access_?import_?list$/i).flatMap(([, v]) => str(v).split(",").map((x) => x.trim()).filter(Boolean));
  const names = (endpoints ?? []).map((e) => str(get(e, "displayName")) || str(get(e, "endpointname")));
  const correlations = [...new Set((endpoints ?? []).map((e) => str(get(e, "userAccountCorrelationRule"))).filter(Boolean))];
  const given = (e: Row, key: string) => (has(e, key) ? safeText(str(get(e, key))) : null);
  const request = endpoints?.length ? endpoints.map((e, i) => ({ endpoint: names[i], requestable: str(get(e, "requestable")) || typeof get(e, "requestable") === "boolean" ? isTrue(get(e, "requestable")) : null, query: given(e, "accessquery"), accountName: given(e, "accountNameRule") })) : null;
  const notGiven = (["requestable", "query", "accountName"] as const).filter((key) => request?.some((r) => r[key] === null));
  const fields = endpoints?.length ? lists.fields && endpoints.flatMap((e, i) => formOf(lists.fields!, e, names[i])) : null;

  const writing = Object.keys(a).filter((k) => WRITES.test(k) && !TRANSFORMS.test(k));
  const configured = readable.filter(([k]) => writing.includes(k) && !CREATE.test(k) && !UPDATE.test(k)).map(([k, v]) => ({ attribute: k, key: operationOf(k) ?? k, value: operationText(v) }));
  const empty = [...new Set(writing.filter((k) => !filled.some(([f]) => f === k) && !CREATE.test(k) && !UPDATE.test(k)).flatMap((k) => operationOf(k) ?? []))].filter((key) => !configured.some((o) => o.key === key));
  const rank = (key: string) => (OPERATIONS.findIndex(([k]) => k === key) + OPERATIONS.length + 1) % (OPERATIONS.length + 1);
  const operations = attributes && [...configured.map(({ key, value }) => ({ key, value })), ...empty.map((key) => ({ key, value: "" }))].sort((x, y) => rank(x.key) - rank(y.key));
  // Une opération au JSON abîmé est montrée telle quelle : rien à demander.
  const unread = broken.filter((k) => !configured.some((o) => o.attribute === k));
  const missing = writing.length ? ["enable", "disable"].filter((key) => !writing.some((k) => operationOf(k) === key)) : [];
  const workflows = (["accessAddWorkflow", "accessRemoveWorkflow"] as const).flatMap((key) => [...new Set(systems.map((s) => str(get(s, key))).filter(Boolean))].map((name) => ({ key, name })));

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
      writes: writes || systems.some((s) => str(get(s, "provisioningConnection"))) ? true : writing.length ? false : null,
      profiles: users.length ? [name] : [],
      deleteThreshold: null,
      settings,
      otherSettings: readable.map(([k]) => k).filter((k) => !shown.has(k) && !SECRET_KEY.test(k) && !requests.some((r) => r.attribute === k) && !configured.some((o) => o.attribute === k) && !thresholdNames.includes(k) && !CREATE.test(k) && !UPDATE.test(k)).sort(),
      thresholds,
      secrets: countSecrets(a),
      requests: requests.map((r) => r.fact),
      schema: mapped.length ? { attributes: mapped.map((m) => ({ name: m.path, type: TYPES[m.type] ?? m.type, multi: false, entitlement: false, group: "", field: m.field })), accountId: mapped.find((m) => field(m) === "id")?.path ?? "", accountName: mapped.find((m) => field(m) === "name")?.path ?? "" } : null,
      correlation: endpoints?.some((e) => has(e, "userAccountCorrelationRule")) ? correlations.map(correlationOf) : null,
      create: create && create.values,
      creates: Boolean(create?.creates),
      createsByRequest: Boolean(create?.byRequest),
      sync: update && update.values.map((v) => ({ identity: v.hidden ? HIDDEN : (v.value ?? ""), account: v.name })),
      syncsByRequest: Boolean(update?.byRequest),
      syncOff: 0,
      access: types.length || listed.length ? [...types.map(([type, v]) => ({ name: type, enabled: true, entitlements: mappingsOf(v).filter((m) => m.field === "entitlement_value").map((m) => m.path), apps: names })), ...listed.map((type) => ({ name: type, enabled: true, entitlements: [], apps: names }))] : null,
      rules: workflows,
      manager: null,
      nativeChange: null,
      systems: systems.map((s) => str(get(s, "displayName")) || str(get(s, "systemname"))),
      endpoints: names,
      automated: systems.length ? systems.every((s) => isTrue(get(s, "automatedProvisioning"))) : null,
      operations,
      request,
      form: fields && (fields.length || lists.allFields) ? fields : null,
      asks: [
        ...(connection ? [] : [{ part: "base" as const, key: "noConnection", names: [] }]),
        ...(users.length ? [{ part: "base" as const, key: "importsPeople", names: [] }] : []),
        ...(connection && !attributes ? [{ part: "settings" as const, key: "noDetail", names: [] }] : []),
        ...(connection && !systems.length && lists.allSystems ? [{ part: "base" as const, key: "noSystem", names: [] }] : []),
        ...(systems.length && endpoints && !endpoints.length && lists.allEndpoints ? [{ part: "base" as const, key: "noEndpoint", names: [] }] : []),
        ...(unread.length ? [{ part: "settings" as const, key: "unreadable", names: unread }] : []),
        ...(missing.length ? [{ part: "operations" as const, key: "missingOperations", names: missing }] : []),
        ...(notGiven.length ? [{ part: "request" as const, key: "notGiven", names: notGiven }] : []),
        ...(transforms.length ? [{ part: "rules" as const, key: "transformsPeople", names: transforms.map(([k]) => k) }] : []),
      ],
    },
  };
}

/** Champs du formulaire de demande d'un endpoint, dans l'ordre où il les montre. */
function formOf(all: Row[], endpoint: Row, endpointName: string): NonNullable<ContractFacts["form"]> {
  const order = (r: Row) => Number(str(get(r, "orderindex")) || Infinity);
  return all
    .filter((r) => same(str(get(r, "endpoint")), str(get(endpoint, "endpointname"))) && (!str(get(r, "securitysystem")) || same(str(get(r, "securitysystem")), str(get(endpoint, "securitysystem")))))
    .sort((x, y) => (order(x) === order(y) ? 0 : order(x) - order(y)))
    .map((r) => {
      const [text, name] = [(key: string) => str(get(r, key)), str(get(r, "attributename"))];
      const preset = text("defaultvalue");
      return {
        endpoint: endpointName,
        // « attributelable » : l'orthographe de l'API. Le libellé porte parfois des balises de mise en forme.
        name: text("attributelable").replace(/##Sav\w+##/g, "").trim() || name,
        type: text("attributetype").toUpperCase(),
        requestType: text("requesttype").toUpperCase(),
        required: has(r, "required") ? isTrue(get(r, "required")) : null,
        readOnly: has(r, "editable") && !isTrue(get(r, "editable")),
        hidden: (["create", "update"] as const).filter((when) => isTrue(get(r, `hideon${when}`))),
        values: safeText(text("attributevalue")),
        preset: preset && (/password/i.test(text("attributetype")) ? HIDDEN : safeText(safeValue(preset, name))),
        format: text("regex"),
        column: text("accountscolumn"),
        parent: text("parentattribute"),
      };
    });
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
  // Selon la version, le système désigne sa connexion par `connectionname` ou `connection`, par son nom ou par sa clé.
  const linked = (s: Row, c: Row) => ["connectionname", "connection", "provisioningConnection"].map((key) => str(get(s, key))).some((n) => n && (same(n, nameOf(c)) || n === str(get(c, "connectionkey"))));
  const complete = (list: unknown, key: string) => Boolean(list) && !env.failed.includes(key);
  const lists: Lists = { fields: reads.dynamicAttributes && reads.dynamicAttributes.map(rawOf), allFields: complete(reads.dynamicAttributes, SAVIYNT_KEYS.dynamicAttributes), allSystems: complete(systems, SAVIYNT_KEYS.systems), allEndpoints: complete(endpoints, SAVIYNT_KEYS.endpoints) };
  const endpointsFor = (list: Row[]) => endpoints && endpoints.filter((e) => list.some((s) => same(str(get(s, "systemname")), str(get(e, "securitysystem")))));
  const found = [
    ...connections.filter(nameOf).map((c) => {
      const mine = systems.filter((s) => linked(s, c));
      return contractOf(`connection:${nameOf(c)}`, nameOf(c), c, mine, endpointsFor(mine), lists);
    }),
    // Un système sans connexion existe aussi : ses comptes se gèrent autrement, et ça se demande.
    ...systems.filter((s) => reads.connections && !connections.some((c) => linked(s, c))).map((s) => contractOf(`system:${str(get(s, "systemname"))}`, str(get(s, "displayName")) || str(get(s, "systemname")), null, [s], endpointsFor([s]), lists)),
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
    sources: found.filter((f) => f.contract.id.startsWith("connection:")).map((f) => ({ name: f.contract.name, type: f.contract.type, cluster: null, file: false, endpoints: f.endpoints, creates: f.contract.creates, sync: (f.contract.sync ?? []).map((s) => s.account).filter((name) => !UPDATE.test(name)) })),
    contracts: found.map((f) => f.contract),
    profiles: people.map((f) => ({ id: f.contract.id, name: f.contract.name, source: f.contract.name })),
    attributes: [...attributes.values()],
    customRules: found.filter((f) => f.transforms).map((f) => f.contract.name),
    rules: [...(reads.technical ?? []).map((r) => ruleFact(rawOf(r), "technical")), ...(reads.userUpdate ?? []).map((r) => ruleFact(rawOf(r), "userUpdate"))],
    // Le fuseau par défaut de l'agenda n'est pas lu sur le tenant.
    schedules: scheduleFacts(schedules).map((s, i) => ({ ...s, timeZone: schedules[i].timeZoneSource === "item" ? s.timeZone : "", provisioning: /wsretry|provision/i.test(`${schedules[i].name} ${schedules[i].target}`) })),
  };
}
