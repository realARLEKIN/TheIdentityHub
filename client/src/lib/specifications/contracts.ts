import type { TFunction } from "i18next";
import { isReadId, isReplaceableId } from "./platform";
import { ruleText } from "./ruleText";
import { CONTRACT_PARTS, SAVIYNT_PARTS, point, type ContractPart, type ContractPartKey, type SpecContract, type SpecPlatform, type SpecRequest, type TenantFacts } from "./types";

type Facts = TenantFacts["contracts"][number];

/** Colonnes de chaque partie, communes à l'écran et au document. `width` : en % de la page. */
export const PART_COLUMNS: Record<ContractPartKey, { key: string; width: number }[]> = {
  base: [{ key: "item", width: 32 }, { key: "value", width: 68 }],
  settings: [{ key: "item", width: 32 }, { key: "value", width: 68 }],
  schema: [{ key: "accountAttribute", width: 40 }, { key: "type", width: 25 }, { key: "role", width: 35 }],
  correlation: [{ key: "accountAttribute", width: 35 }, { key: "identityAttribute", width: 35 }, { key: "match", width: 30 }],
  create: [{ key: "accountAttribute", width: 30 }, { key: "value", width: 56 }, { key: "required", width: 14 }],
  sync: [{ key: "identityAttribute", width: 50 }, { key: "accountAttribute", width: 50 }],
  access: [{ key: "accessProfile", width: 34 }, { key: "gives", width: 40 }, { key: "application", width: 26 }],
  operations: [{ key: "operation", width: 30 }, { key: "configured", width: 70 }],
  request: [{ key: "endpoint", width: 20 }, { key: "requestable", width: 14 }, { key: "query", width: 33 }, { key: "accountName", width: 33 }],
  form: [{ key: "field", width: 28 }, { key: "type", width: 20 }, { key: "required", width: 14 }, { key: "details", width: 38 }],
  rules: [{ key: "item", width: 40 }, { key: "value", width: 60 }],
};
/** Ce qu'une requête montre sous sa ligne, dans l'ordre. */
export const REQUEST_FIELDS = ["headers", "body", "response", "root", "paging", "success"] as const;

const MAX = 20_000;
const cut = (s: string) => (s.length > MAX ? `${s.slice(0, MAX - 1)}…` : s);

/** Lignes d'une partie ; le type et le sens, communs au contrat, ouvrent la première. */
export function partRows(c: SpecContract, key: ContractPartKey, t: TFunction): string[][] {
  const rows = c.parts[key]!.rows.filter((r) => r.some(Boolean));
  if (key !== "base") return rows;
  const w = (k: string) => t(`specifications.contracts.${k}`);
  return [...(c.type ? [[w("items.type"), c.type]] : []), ...(c.direction ? [[w("items.direction"), w(`directions.${c.direction}`)]] : []), ...rows];
}
export const partsOf = (c: SpecContract) => CONTRACT_PARTS.filter((k) => c.parts[k]);
export const openParts = (c: SpecContract) => partsOf(c).filter((k) => c.parts[k]!.status === "toConfirm");

/** Un système à décrire : chaque partie porte la question à poser. */
export function newContract(id: string, name: string, t: TFunction, platform: SpecPlatform): SpecContract {
  const part = (key: ContractPartKey): ContractPart => ({ rows: [], note: "", platform: "", unread: false, ...point("toConfirm", t(`specifications.contracts.ask.${key}`)) });
  return { id, name, type: "", direction: "", parts: Object.fromEntries(CONTRACT_PARTS.filter((k) => platform === "saviynt" || !(SAVIYNT_PARTS as readonly string[]).includes(k)).map((k) => [k, part(k)])) as SpecContract["parts"], requests: [] };
}
export const standardContracts = (t: TFunction, platform: SpecPlatform): SpecContract[] => [
  { ...newContract("standard-hr", t("specifications.standard.systems.hr"), t, platform), direction: "read" },
  { ...newContract("standard-ad", "Active Directory", t, platform), type: "Active Directory", direction: "readWrite" },
];

function requestOf(r: Facts["requests"][number], i: number, t: TFunction): SpecRequest {
  const w = (key: string, params?: Record<string, string>) => t(`specifications.contracts.${key}`, params);
  const show = (s: string) => cut(s.replaceAll("@hidden", w("hidden")));
  return {
    id: `r${i}`,
    name: [r.name, r.operation !== r.name && r.operation].filter(Boolean).join(" · ") || "?",
    method: r.method.slice(0, 20),
    url: show(r.url),
    headers: show(r.headers.map((h) => `${h.name}: ${h.value}`).join("\n")),
    body: show(r.body),
    response: cut(r.response.map((x) => `${x.path} → ${x.attribute}`).join("\n")),
    root: r.root,
    paging: r.paging ? w("pagingValue", r.paging) : "",
    success: r.success.join(", ") || w("successDefault"),
  };
}

/** `${user.x}` est la copie d'un attribut d'identité, même protégée contre l'absence de valeur ; toute autre expression reste telle quelle. */
export function copied(value: string): string | undefined {
  const inner = /^\$\{(.*)\}$/s.exec(value.trim())?.[1].replaceAll("?.", ".").replace(/[\s()]/g, "");
  const m = inner && /^(?:users?\.(\w+)|(?:if)?(?:null!=users?\.(\w+)|users?\.(\w+)!=null)[?{]users?\.(\w+)(?::|\}else\{)(?:''|"")\}?)$/.exec(inner);
  if (!m) return undefined;
  return m[1] ?? ((m[2] ?? m[3]) === m[4] ? m[4] : undefined);
}

/** Une partie que le tenant n'a pas donnée est une question ; une partie vide se dit en une ligne. */
export function contractsFromTenant(facts: TenantFacts, t: TFunction): SpecContract[] {
  const w = (key: string, params?: Record<string, string | number>) => t(`specifications.contracts.${key}`, params);
  const labels = new Map(facts.attributes.map((a) => [a.key, a.name]));
  const read = (rows: string[][], note = "", platform = "", questions: string[] = []): ContractPart => ({ rows: rows.map((r) => r.map(cut)), note, platform: cut(platform), unread: false, ...(questions.length ? point("toConfirm", questions.join("\n").slice(0, 4_000)) : point("read")) });
  const unread = (): ContractPart => ({ ...read([], "", "", [w("unread")]), unread: true });
  const item = (key: string, value: string | undefined | false | null) => (value ? [[w(`items.${key}`), value]] : []);

  const isc = facts.platform === "isc";
  return facts.contracts.map((s) => {
    const asked = (part: ContractPartKey) => (s.asks ?? []).filter((a) => a.part === part).map((a) => w(`ask.${a.key}`, { names: a.names.map((n) => (a.key === "missingOperations" ? w(`accountOperations.${n}`) : a.key === "notGiven" ? w(`columns.${n}`) : n)).join(", ") }));
    const typed = s.requests.filter((r) => r.typed || r.body === "@hidden").map((r) => r.name);
    const curl = s.requests.filter((r) => r.curl).map((r) => r.name);
    const role = (name: string, entitlement: boolean, group: string, field = "") =>
      [field && !["accountid", "name"].includes(field) && field, name === s.schema?.accountId && w("roles.id"), name === s.schema?.accountName && w("roles.name"), entitlement && (group ? w("roles.accessOf", { name: group }) : w("roles.access"))].filter(Boolean).join(", ");
    const type = (x: string, multi: boolean) => [t(`specifications.contracts.types.${x}`, { defaultValue: x }), multi && w("several")].filter(Boolean).join(", ");
    const createValue = (f: NonNullable<Facts["create"]>[number]) => {
      if (f.hidden) return w("hiddenValue");
      if (f.value !== undefined) return copied(f.value) ? w("ofIdentity", { name: copied(f.value)! }) : f.value || w("noValue");
      if (!f.steps.length) return w("noValue");
      const [step] = f.steps;
      if (f.steps.length === 1 && step.key.endsWith(".identityAttribute")) return w("ofIdentity", { name: labels.get(String(step.params.name)) ?? String(step.params.name) });
      return [ruleText({ steps: f.steps, inputs: [] }, t), f.pattern && w("pattern", { pattern: f.pattern.replaceAll("@hidden", w("hidden")) })].filter(Boolean).join("\n");
    };
    const nested = s.create?.filter((f) => f.nested).map((f) => f.name) ?? [];
    const match = (c: NonNullable<Facts["correlation"]>[number]) =>
      c.filter || [c.operation && c.operation !== "EQ" ? c.operation : t(`specifications.contracts.matches.${c.match || "EXACT"}`, { defaultValue: c.match }), c.ignoreCase && w("ignoreCase")].filter(Boolean).join(", ");
    const gives = (list: string[]) => (list.length > 15 ? w("more", { names: list.slice(0, 15).join(", "), count: list.length - 15 }) : list.join(", ") || "–");
    const rules = [
      ...s.rules.flatMap((r) => item(r.key, r.name)),
      ...item("manager", s.manager && `${s.manager.account} → ${s.manager.identity}`),
      ...item("nativeChange", s.nativeChange && (s.nativeChange.enabled ? s.nativeChange.operations.map((o) => t(`specifications.contracts.operations.${o}`, { defaultValue: o })).join(", ") || w("detected") : w("notDetected"))),
    ];

    const several = (s.endpoints?.length ?? 0) > 1;
    const details = (f: NonNullable<Facts["form"]>[number]) =>
      [
        several && f.endpoint,
        f.requestType && f.requestType !== "ACCOUNT" && w("form.requestType", { value: f.requestType }),
        f.values && w("form.values", { value: f.values }),
        f.preset && w("form.preset", { value: f.preset }),
        f.format && w("form.format", { value: f.format }),
        f.column && w("form.column", { value: f.column }),
        f.parent && w("form.parent", { value: f.parent }),
        f.readOnly && w("form.readOnly"),
        ...f.hidden.map((when) => w(`form.hidden.${when}`)),
      ].filter(Boolean).join("\n").replaceAll("@hidden", w("hidden"));
    const saviyntParts: Partial<SpecContract["parts"]> = isc
      ? {}
      : {
          operations: s.operations ? read(s.operations.map((o) => [w(`accountOperations.${o.key}`, { defaultValue: o.key }), o.value.replaceAll("@hidden", w("hidden")) || w("notConfigured")]), s.operations.length ? "" : w("none.operations"), "", asked("operations")) : unread(),
          request: s.request ? read(s.request.map((r) => [r.endpoint, r.requestable === null ? "–" : w(r.requestable ? "yes" : "no"), r.query === null ? "–" : r.query.replaceAll("@hidden", w("hidden")) || w("notConfigured"), r.accountName === null ? "–" : r.accountName.replaceAll("@hidden", w("hidden")) || w("notConfigured")]), "", "", asked("request")) : unread(),
          form: s.form ? read(s.form.map((f) => [f.name, w(`form.types.${f.type}`, { defaultValue: f.type }), f.required === null ? "–" : w(f.required ? "yes" : "no"), details(f)]), s.form.length ? "" : w("none.form")) : unread(),
        };

    return {
      id: `${isc ? "isc:source" : "sav"}:${s.id}`.slice(0, 100),
      name: s.name.slice(0, 200) || s.id,
      type: s.type,
      direction: s.writes === null ? "" : s.writes ? "readWrite" : "read",
      parts: {
        ...saviyntParts,
        base: read(
          [
            ...item("purpose", s.description),
            ...item("owner", s.owner),
            ...item("systems", s.systems?.join(", ")),
            ...item("endpoints", s.endpoints?.join(", ")),
            ...item("automated", typeof s.automated === "boolean" && w(s.automated ? "yes" : "no")),
            ...item("connection", isc && (s.file ? w("byFile") : s.cluster ? w("byCluster", { cluster: s.cluster }) : w("byCloud"))),
            ...item("identities", !facts.failed.includes("isc.identityProfiles.list") && (s.profiles.join(", ") || w("no"))),
            ...item("protection", Boolean(s.deleteThreshold) && w("threshold", { percent: s.deleteThreshold! })),
          ],
          "",
          "",
          [...(s.description ? [] : [w("ask.base")]), ...(s.writes === null ? [w("askDirection")] : []), ...asked("base")]
        ),
        settings: read(
          [
            ...s.settings.flatMap((x) => item(x.key, x.value.replaceAll("@hidden", w("hidden")))),
            ...(s.thresholds?.map((x) => [`${w("statusThreshold")} · ${w(`thresholds.${x.name}`, { defaultValue: x.name })}`, x.value === "true" ? w("yes") : x.value === "false" ? w("no") : x.value.replaceAll("@hidden", w("hidden")) || w("noValue")]) ?? []),
            ...(s.thresholds && !s.thresholds.length ? [[w("statusThreshold"), w("notConfigured")]] : []),
            ...item("secrets", s.secrets > 0 && w("secretsSet", { count: s.secrets }))],
          !s.settings.length && !s.thresholds && !s.secrets && !s.requests.length ? w("none.settings") : "",
          [
            s.otherSettings.length && w("otherSettings", { names: s.otherSettings.join(", ") }),
            ...s.requests.flatMap((r) => {
              const notes = [r.before && w("before", { rule: r.before }), r.after && w("after", { rule: r.after }), r.parent && w("parent", { name: r.parent }), r.unread.length && w("fieldsUnread", { names: r.unread.join(", ") })].filter(Boolean);
              return notes.length ? [`${r.name}: ${notes.join(" ")}`] : [];
            }),
          ].filter(Boolean).join("\n"),
          [...(typed.length ? [w("askTyped", { names: typed.join(", ") })] : []), ...(curl.length ? [w("askCurl", { names: curl.join(", ") })] : []), ...asked("settings")]
        ),
        schema: s.schema ? read(s.schema.attributes.map((a) => [a.name, type(a.type, a.multi), role(a.name, a.entitlement, a.group, a.field)]), s.schema.attributes.length ? "" : w("none.schema")) : unread(),
        correlation: s.correlation ? read(s.correlation.map((c) => [c.account, c.identity, match(c)]), s.correlation.length > 1 ? w("order") : s.correlation.length ? "" : w("none.correlation")) : unread(),
        create: s.create ? read(s.create.map((f) => [f.name, createValue(f), f.required === null ? "–" : f.required ? w("yes") : w("no")]), s.createsByRequest ? w(s.create.length ? "alsoByRequest" : "byRequest") : s.create.length ? "" : w(s.creates ? "none.createFields" : "none.create"), "", nested.length ? [w("askNested", { names: nested.join(", ") })] : []) : unread(),
        sync: s.sync ? read(s.sync.map((x) => [x.identity === "@hidden" ? w("hiddenValue") : (copied(x.identity) ?? x.identity), x.account]), [s.syncsByRequest && w(s.sync.length ? "alsoByRequest" : "byRequest"), !s.syncsByRequest && !s.sync.length && w("none.sync"), s.syncOff > 0 && w("syncOff", { count: s.syncOff })].filter(Boolean).join(" ")) : unread(),
        access: s.access ? read(s.access.map((a) => [a.enabled ? a.name : `${a.name}\n${w("disabled")}`, gives(a.entitlements), a.apps.join(", ") || w("noApplication")]), s.access.length ? "" : w("none.access")) : unread(),
        // Règles et workflows sont portés par le système Saviynt : sans lui, « aucune règle » serait une supposition.
          rules: { ...read(rules, s.rules.length || (!isc && !s.systems?.length) ? "" : w("none.rules"), "", !isc ? [...(rules.length || s.systems?.length ? [] : [w("unread")]), ...asked("rules")] : s.nativeChange ? [] : [w("askNativeChange")]), unread: isc ? !s.nativeChange : !s.systems?.length },
      },
      requests: s.requests.slice(0, 500).map((r, i) => requestOf(r, i, t)),
    };
  });
}

/** Lu sur un tenant ou posé par le modèle : une relecture le remplace. Un système ajouté à la main reste. */
export const isReplaceableContract = (c: SpecContract) => isReplaceableId(c.id);

/**
 * Partie par partie : une partie inchangée garde son état (confirmée, question réécrite), une partie
 * que cette lecture n'a pas obtenue garde ce qui avait été lu. `partial` : voir mergeSchedules.
 */
export function mergeContracts(current: SpecContract[], read: SpecContract[], partial: boolean): SpecContract[] {
  const fresh = read.map((r) => {
    const c = current.find((x) => x.id === r.id);
    if (!c) return r;
    const same = (k: ContractPartKey) => {
      const of = (x: SpecContract) => JSON.stringify([x.parts[k]?.rows, x.parts[k]?.note, x.parts[k]?.platform, k === "settings" && x.requests, k === "base" && [x.type, x.direction]]);
      return of(c) === of(r);
    };
    return { ...r, parts: Object.fromEntries(partsOf(r).map((k) => [k, c.parts[k] && ((r.parts[k]!.unread && !c.parts[k].unread) || same(k)) ? c.parts[k] : r.parts[k]])) as SpecContract["parts"] };
  });
  return [...fresh, ...current.filter((c) => !read.some((r) => r.id === c.id) && (!isReplaceableContract(c) || (partial && isReadId(c.id))))];
}
