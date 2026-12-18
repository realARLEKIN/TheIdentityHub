import type { Mechanism } from "./model";
import { iso3166, normalizeNames } from "./transformText";
import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";
import { dateMath, dateMathOutput, parseIso, readDate, sameInstant, writeDate } from "./transformDates";

/**
 * Données réelles d'une identité, lues le long du lignage du modèle (onglet « Identités »).
 *
 * Fonctions PURES : aucune lecture réseau ni base. Les valeurs arrivent du tenant à chaque
 * demande, servent à cette réponse et ne sont ni stockées ni journalisées.
 *
 * Pour chaque attribut d'identité du profil :
 *   - origine : l'attribut du compte source lu par la correspondance du profil, et sa valeur ;
 *   - identité : la valeur de l'identité, comparée à ce que la correspondance produit à partir
 *     des comptes (quand le transform est recalculable) ;
 *   - cibles : chaque champ de compte cible alimenté par cet attribut (politique Create / Update,
 *     synchronisation d'attributs), avec la valeur attendue et la valeur réelle du compte.
 *
 * Le recalcul couvre les transforms simples (casse, espaces, table de correspondance,
 * concaténation, première valeur valide, remplacement, découpe…) ; une règle, un générateur ou
 * un modèle Velocity complexe donne « calculé, non comparé » — on n'invente jamais de verdict.
 */

type Row = Record<string, unknown>;
export type DataStatus = "ok" | "bad" | "drift" | "calc" | "none";
/** Explication courte, en clé i18n (`visualizer.isc.data.reason.<code>`) + paramètres. */
export type Reason = { code: string; params?: Record<string, string> };

export type EvalResult = { ok: true; value: unknown } | { ok: false; reason: Reason };
/**
 * Trace d'un recalcul : un nœud par étape du transform (imbrications et références suivies),
 * avec la valeur produite ou la raison de l'échec. Ne sert qu'à l'affichage d'une identité.
 */
export type TraceNode = { type: string; label?: string; value?: unknown; error?: Reason; children?: TraceNode[] };

const obj = (v: unknown): Row | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : null);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v : undefined);
const rawOf = (r: Row): Row => obj(r.raw) ?? r;
const ok = (value: unknown): EvalResult => ({ ok: true, value });
const fail = (code: string, params?: Record<string, string>): EvalResult => ({ ok: false, reason: { code, params } });
const MAX_DEPTH = 25;

/** Valeur ramenée à une chaîne comparable : vide pour null, liste triée pour un multivalué. */
export function normalize(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (Array.isArray(v)) return v.map(normalize).filter(Boolean).sort().join(" | ");
  if (typeof v === "object") return JSON.stringify(v);
  return String(v).trim();
}
const isEmpty = (v: unknown) => normalize(v) === "";
/** Valeur attendue et valeur réelle équivalentes (même texte, ou même instant écrit autrement). */
export const sameValue = (a: unknown, b: unknown) => normalize(a) === normalize(b) || sameInstant(a, b);
const asText = (v: unknown): string | null => (v === null || v === undefined ? null : Array.isArray(v) ? v.map(String).join(",") : String(v));

export type EvalContext = {
  /** Attributs du compte, par id de source. */
  accounts: Map<string, Row>;
  sourceIdByName: Map<string, string>;
  /** Attributs de l'identité. */
  identity: Row;
  /** Transforms nommés du tenant, par id et par nom. */
  transforms: Map<string, Row>;
  /** Instant « now » des transforms de date (ms) ; l'heure courante par défaut. */
  now?: number;
  /**
   * Identités référencées par getReferenceIdentityAttribute, chargées à part : `manager` et
   * `uid:<nom>` → attributs ; null = référence absente (pas de manager). Clé manquante = non chargée.
   */
  references?: Map<string, Row | null>;
};

function sourceIdOf(a: Row, ctx: EvalContext): string | undefined {
  return str(a.sourceId) ?? ctx.sourceIdByName.get(str(a.sourceName) ?? str(a.applicationName) ?? "");
}

/** Clé d'une identité référencée : le manager, ou une identité désignée par son uid. */
export const referenceKey = (uid: string) => (uid === "manager" ? "manager" : `uid:${uid}`);

/** Identités que les transforms du profil vont chercher (getReferenceIdentityAttribute). */
export function referencedIdentities(prep: PreparedProfile): { manager: boolean; uids: string[] } {
  const uids = new Set<string>();
  let manager = false;
  const walk = (v: unknown, depth = 0) => {
    if (depth > MAX_DEPTH || !v || typeof v !== "object") return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    const o = v as Row;
    const a = obj(o.attributes);
    if (o.type === "rule" && a?.operation === "getReferenceIdentityAttribute" && str(a.uid)) {
      if (a.uid === "manager") manager = true;
      else uids.add(a.uid as string);
    }
    Object.values(o).forEach((x) => walk(x, depth + 1));
  };
  // Correspondances du profil, champs des politiques et transforms nommés (références suivies).
  walk(prep.rows.map((r) => r.def));
  walk(prep.fields.map((f) => f.transform));
  walk([...prep.transforms.values()]);
  return { manager, uids: [...uids] };
}

/** Libellé d'une étape de trace : ce qu'elle lit ou référence. */
function traceLabel(o: Row): string | undefined {
  const a = obj(o.attributes) ?? {};
  switch (o.type) {
    case "accountAttribute":
      return [str(a.sourceName) ?? str(a.applicationName), str(a.attributeName)].filter(Boolean).join(".") || undefined;
    case "identityAttribute":
      return str(a.name);
    case "rule":
      if (a.operation === "getReferenceIdentityAttribute") return `${str(a.uid) ?? "?"}.${str(a.attributeName) ?? "?"}`;
      return str(a.id) ?? str(a.name);
    case "reference":
      return str(a.id) ?? str(a.name);
    default:
      return str(o.name);
  }
}

/**
 * Évalue un transform ISC sur des valeurs réelles, ou dit pourquoi ce n'est pas possible.
 * Avec `trace`, chaque étape y ajoute son nœud ; une concaténation ou une première valeur
 * valide poursuit alors au-delà d'une étape non recalculable, pour montrer toute la chaîne
 * (le résultat, lui, reste « non recalculable »).
 */
export function evaluateTransform(def: unknown, ctx: EvalContext, implicit?: EvalResult, depth = 0, trace?: TraceNode[]): EvalResult {
  const o = obj(def);
  const node: TraceNode | undefined = trace ? { type: o ? (str(o.type) ?? "?") : "value", label: o ? traceLabel(o) : undefined } : undefined;
  if (node) trace!.push(node);
  const r = evaluateNode(def, ctx, implicit, depth, node);
  if (node) {
    if (r.ok) node.value = r.value;
    else node.error = r.reason;
  }
  return r;
}

function evaluateNode(def: unknown, ctx: EvalContext, implicit: EvalResult | undefined, depth: number, node: TraceNode | undefined): EvalResult {
  if (depth > MAX_DEPTH) return fail("tooDeep");
  if (typeof def === "string" || typeof def === "number" || typeof def === "boolean") return ok(def);
  const o = obj(def);
  if (!o) return fail("unsupported", { type: "?" });
  const a = obj(o.attributes) ?? {};
  const type = str(o.type) ?? "?";
  const now = ctx.now ?? Date.now();
  const sub = (d: unknown, imp?: EvalResult) => {
    if (node && !node.children) node.children = [];
    return evaluateTransform(d, ctx, imp, depth + 1, node?.children);
  };
  /** Entrée explicite (`attributes.input`), sinon l'entrée implicite héritée. */
  const input = (): EvalResult => (a.input !== undefined ? sub(a.input, implicit) : (implicit ?? fail("noInput", { type })));
  const onText = (f: (s: string) => unknown): EvalResult => {
    const r = input();
    if (!r.ok) return r;
    const t = asText(r.value);
    return ok(t === null ? null : f(t));
  };

  switch (type) {
    case "accountAttribute": {
      const sid = sourceIdOf(a, ctx);
      const attr = str(a.attributeName);
      if (!attr) return fail("unsupported", { type });
      const acct = sid ? ctx.accounts.get(sid) : undefined;
      return ok(acct ? (acct[attr] ?? null) : null);
    }
    case "identityAttribute": {
      const name = str(a.name);
      return name ? ok(ctx.identity[name] ?? null) : fail("unsupported", { type });
    }
    case "static": {
      const value = typeof a.value === "string" ? a.value : a.value === undefined ? "" : String(a.value);
      // Velocity : seules les substitutions simples ($x, ${x}) d'autres attributs du transform.
      if (/[#(]/.test(value)) return fail("velocity");
      let failed: EvalResult | null = null;
      const out = value.replace(/\$!?\{?([A-Za-z_]\w*)\}?/g, (_m, v: string) => {
        if (!(v in a)) {
          failed = fail("velocity");
          return "";
        }
        const r = sub(a[v], implicit);
        if (!r.ok) failed = r;
        return r.ok ? (asText(r.value) ?? "") : "";
      });
      return failed ?? ok(out);
    }
    case "lower":
      return onText((s) => s.toLowerCase());
    case "upper":
      return onText((s) => s.toUpperCase());
    case "trim":
      return onText((s) => s.trim());
    case "decomposeDiacriticalMarks":
      return onText((s) => s.normalize("NFD").replace(/[̀-ͯ]/g, ""));
    case "getEndOfString": {
      const n = Number(a.numChars);
      return Number.isFinite(n) ? onText((s) => s.slice(-n)) : fail("unsupported", { type });
    }
    case "substring": {
      const begin = Number(a.begin ?? 0) + Number(a.beginOffset ?? 0);
      const end = a.end === undefined || Number(a.end) === -1 ? undefined : Number(a.end) + Number(a.endOffset ?? 0);
      return onText((s) => s.substring(begin, end));
    }
    case "leftPad":
    case "rightPad": {
      const len = Number(a.length);
      const pad = typeof a.padding === "string" && a.padding ? a.padding : " ";
      if (!Number.isFinite(len)) return fail("unsupported", { type });
      return onText((s) => (type === "leftPad" ? s.padStart(len, pad) : s.padEnd(len, pad)));
    }
    case "split": {
      const delim = typeof a.delimiter === "string" ? a.delimiter : "";
      const idx = Number(a.index);
      if (!delim || !Number.isFinite(idx)) return fail("unsupported", { type });
      return onText((s) => s.split(delim)[idx] ?? null);
    }
    case "indexOf":
      return typeof a.substring === "string" ? onText((s) => s.indexOf(a.substring as string)) : fail("unsupported", { type });
    case "replace": {
      if (typeof a.regex !== "string") return fail("unsupported", { type });
      try {
        const re = new RegExp(a.regex, "g");
        const rep = typeof a.replacement === "string" ? a.replacement : "";
        return onText((s) => s.replace(re, rep));
      } catch {
        return fail("unsupported", { type });
      }
    }
    case "replaceAll": {
      const table = obj(a.table);
      if (!table) return fail("unsupported", { type });
      try {
        const pairs = Object.entries(table).map(([k, v]) => [new RegExp(k, "g"), String(v)] as const);
        return onText((s) => pairs.reduce((acc, [re, rep]) => acc.replace(re, rep), s));
      } catch {
        return fail("unsupported", { type });
      }
    }
    case "lookup": {
      const table = obj(a.table);
      if (!table) return fail("unsupported", { type });
      const r = input();
      if (!r.ok) return r;
      const key = asText(r.value) ?? "";
      return ok(key in table ? table[key] : "default" in table ? table.default : null);
    }
    case "concat": {
      const values = Array.isArray(a.values) ? a.values : [];
      let out = "";
      let failed: EvalResult | null = null;
      for (const v of values) {
        const r = sub(v, implicit);
        if (!r.ok) {
          failed ??= r;
          if (!node) return r;
        } else out += asText(r.value) ?? "";
      }
      return failed ?? ok(out);
    }
    case "firstValid": {
      // Une étape non recalculable AVANT la première valeur non vide laisse le résultat inconnu
      // (elle aurait pu gagner) ; après, elle n'est jamais atteinte.
      const values = Array.isArray(a.values) ? a.values : [];
      let failed: EvalResult | null = null;
      for (const v of values) {
        const r = sub(v, implicit);
        if (!r.ok) {
          failed ??= r;
          if (!node) return r;
        } else if (!isEmpty(r.value)) return failed ?? r;
      }
      return failed ?? ok(null);
    }
    case "conditional": {
      const expr = str(a.expression);
      const m = expr?.match(/^\s*(\S+)\s+eq\s+(.+?)\s*$/);
      if (!m) return fail("unsupported", { type });
      const operand = (t: string): EvalResult => {
        const v = t.match(/^\$\{?([A-Za-z_]\w*)\}?$/);
        if (!v) return ok(t);
        return v[1] in a ? sub(a[v[1]], implicit) : fail("velocity");
      };
      const l = operand(m[1]);
      const r = operand(m[2]);
      if (!l.ok) return l;
      if (!r.ok) return r;
      const branch = normalize(l.value) === normalize(r.value) ? a.positiveCondition : a.negativeCondition;
      return typeof branch === "string" ? operand(branch) : sub(branch, implicit);
    }
    case "reference": {
      const id = str(a.id);
      const target = id ? ctx.transforms.get(id) : undefined;
      if (!target) return fail("unresolved", { name: id ?? "?" });
      // L'entrée donnée à la référence devient l'entrée implicite du transform référencé.
      const imp = a.input !== undefined ? sub(a.input, implicit) : implicit;
      const r = sub(target, imp);
      return r;
    }
    case "dateFormat": {
      const inFmt = str(a.inputFormat) ?? "ISO8601";
      const outFmt = str(a.outputFormat) ?? "ISO8601";
      const r = input();
      if (!r.ok) return r;
      const text = asText(r.value);
      if (text === null || !text.trim()) return ok(null);
      const ms = readDate(text, inFmt, now);
      if (ms === null) return fail("dateParse", { value: text, format: inFmt });
      const out = writeDate(ms, outFmt);
      return out === null ? fail("dateFormat", { format: outFmt }) : ok(out);
    }
    case "dateMath": {
      const expression = str(a.expression) ?? "";
      let base: number | null = null;
      // Avec « now », ISC ignore l'entrée.
      if (!/^\s*now/.test(expression)) {
        const r = input();
        if (!r.ok) return r;
        const text = asText(r.value);
        if (text === null || !text.trim()) return ok(null);
        base = parseIso(text);
        if (base === null) return fail("dateParse", { value: text, format: "ISO8601" });
      }
      const ms = dateMath(expression, base, a.roundUp === true || a.roundUp === "true", now);
      return ms === null ? fail("dateExpression", { expression }) : ok(dateMathOutput(ms));
    }
    case "dateCompare": {
      const date = (v: unknown): EvalResult => {
        if (typeof v === "string" && v.trim().toLowerCase() === "now") return ok(now);
        const r = typeof v === "string" ? ok(v) : sub(v, implicit);
        if (!r.ok) return r;
        const text = asText(r.value) ?? "";
        const ms = parseIso(text);
        return ms === null ? fail("dateParse", { value: text, format: "ISO8601" }) : ok(ms);
      };
      const first = date(a.firstDate);
      const second = date(a.secondDate);
      if (!first.ok) return first;
      if (!second.ok) return second;
      const x = first.value as number;
      const y = second.value as number;
      const op = (str(a.operator) ?? "").toLowerCase();
      const cmp = op === "lt" ? x < y : op === "lte" ? x <= y : op === "gt" ? x > y : op === "gte" ? x >= y : null;
      if (cmp === null) return fail("unsupported", { type });
      const branch = cmp ? a.positiveCondition : a.negativeCondition;
      return typeof branch === "string" ? ok(branch) : sub(branch, implicit);
    }
    case "iso3166": {
      const format = str(a.format) ?? "alpha2";
      return onText((s) => iso3166(s, format));
    }
    case "normalizeNames": {
      const r = input();
      if (!r.ok) return r;
      const text = asText(r.value);
      if (text === null) return ok(null);
      const out = normalizeNames(text);
      return out === null ? fail("nameMac", { value: text }) : ok(out);
    }
    case "base64Encode":
      return onText((s) => Buffer.from(s, "utf8").toString("base64"));
    case "base64Decode":
      return onText((s) => Buffer.from(s, "base64").toString("utf8"));
    case "uuid":
    case "randomAlphaNumeric":
    case "randomNumeric":
      return fail("random", { type });
    case "e164phone": {
      // Numéro invalide → null, comme ISC (libphonenumber, métadonnées complètes).
      const region = (str(a.defaultRegion) ?? "US").toUpperCase() as CountryCode;
      return onText((s) => {
        const n = parsePhoneNumberFromString(s, region);
        return n && n.isValid() ? n.number : null;
      });
    }
    case "rule": {
      if (a.operation === "getReferenceIdentityAttribute") {
        const uid = str(a.uid);
        const attr = str(a.attributeName);
        if (!uid || !attr) return fail("unsupported", { type: "getReferenceIdentityAttribute" });
        const key = referenceKey(uid);
        if (!ctx.references?.has(key)) return fail("referenceNotLoaded", { uid });
        const ref = ctx.references.get(key);
        return ok(ref ? (ref[attr] ?? null) : null);
      }
      return fail("rule", { name: str(a.name) ?? "?" });
    }
    default:
      return fail("unsupported", { type });
  }
}

/** Entrée implicite d'une correspondance de profil : l'attribut de compte porté à côté du transform. */
function implicitOfMapping(a: Row, ctx: EvalContext, trace?: TraceNode[]): EvalResult | undefined {
  return str(a.attributeName) ? evaluateTransform({ type: "accountAttribute", attributes: a }, ctx, undefined, 0, trace) : undefined;
}

/** Premier attribut de compte lu par un transform (références suivies) : l'« origine » affichée. */
export function originOf(def: unknown, transforms: Map<string, Row>, depth = 0): { sourceId?: string; sourceName?: string; attribute: string } | null {
  if (depth > MAX_DEPTH) return null;
  const o = obj(def);
  if (!o) return null;
  const a = obj(o.attributes) ?? {};
  if (o.type === "accountAttribute" && str(a.attributeName)) {
    return { sourceId: str(a.sourceId), sourceName: str(a.sourceName) ?? str(a.applicationName), attribute: str(a.attributeName)! };
  }
  if (o.type !== "accountAttribute" && str(a.attributeName)) {
    // Correspondance de profil : l'attribut de compte implicite est porté par le transform lui-même.
    return { sourceId: str(a.sourceId), sourceName: str(a.sourceName), attribute: str(a.attributeName)! };
  }
  if (o.type === "reference") {
    const viaInput = a.input !== undefined ? originOf(a.input, transforms, depth + 1) : null;
    return viaInput ?? originOf(transforms.get(str(a.id) ?? ""), transforms, depth + 1);
  }
  for (const v of [a.input, ...(Array.isArray(a.values) ? a.values : []), ...Object.values(a)]) {
    const found = originOf(v, transforms, depth + 1);
    if (found) return found;
  }
  return null;
}

/** Attributs d'identité dont dépend un transform de politique (références suivies, modèles de générateur). */
export function identityRefs(def: unknown, transforms: Map<string, Row>, acc = new Set<string>(), depth = 0): Set<string> {
  if (depth > MAX_DEPTH) return acc;
  if (Array.isArray(def)) {
    for (const v of def) identityRefs(v, transforms, acc, depth + 1);
    return acc;
  }
  const o = obj(def);
  if (!o) return acc;
  const a = obj(o.attributes) ?? {};
  if (o.type === "identityAttribute" && str(a.name)) acc.add(str(a.name)!);
  if (o.type === "reference") identityRefs(transforms.get(str(a.id) ?? ""), transforms, acc, depth + 1);
  const template = str(a.template);
  if (template) for (const m of template.matchAll(/\$\(?([A-Za-z_][A-Za-z0-9_]*)\)?/g)) if (!/^uniqueCounter$/i.test(m[1])) acc.add(m[1]);
  for (const v of Object.values(a)) identityRefs(v, transforms, acc, depth + 1);
  return acc;
}

export type ValueCell = { value: unknown; status: DataStatus; expected?: unknown; reason?: Reason; trace?: TraceNode[] };
export type TargetCell = ValueCell & { sourceId: string; sourceName: string; attribute: string; mechanisms: Mechanism[]; port: string };
export type AnalysisRow = {
  attr: string;
  displayName?: string;
  origin: { sourceId: string | null; sourceName: string; attribute: string; value: unknown; port: string | null } | null;
  transform: { name?: string; type: string } | null;
  identity: ValueCell & { port: string };
  targets: TargetCell[];
};
export type AnalysisAccount = { id: string; name: string; sourceId: string; sourceName: string; disabled: boolean; attributes: Row; used: string[] };
export type IdentityAnalysis = {
  identity: { id: string; name: string; email?: string; employeeNumber?: string; lifecycleState?: string; profileId?: string; profileName?: string; modified?: string };
  rows: AnalysisRow[];
  accounts: AnalysisAccount[];
  counts: Record<DataStatus, number>;
};

export type AnalysisData = {
  sources: Row[];
  identityProfiles: Row[];
  identityAttributes: Row[];
  transforms: Row[];
  provisioningPoliciesBySource: Record<string, Row[]>;
  attributeSyncBySource: Record<string, Row | null>;
};
export type IdentityDoc = { id: string; name: string; uid?: string; managerId?: string; attributes: Row; email?: string; employeeNumber?: string; lifecycleState?: string; profileId?: string; profileName?: string; modified?: string };
export type AccountDoc = { id: string; name?: string; sourceId: string; sourceName?: string; disabled?: boolean; attributes: Row };

type TargetField = { sourceId: string; field: string; mechanisms: Set<Mechanism>; transform: unknown; attrs: Set<string> };

/**
 * Préparation commune à toutes les identités d'un profil (une fois par analyse ou par scan) :
 * correspondances du profil, champs cibles par attribut d'identité.
 */
export function prepareProfile(data: AnalysisData, profileId: string) {
  const transforms = new Map<string, Row>();
  for (const r of data.transforms) {
    const raw = rawOf(r);
    const def = { ...raw, type: str(raw.type) ?? str(r.type), attributes: obj(raw.attributes) ?? {} };
    for (const k of [str(r.id) ?? str(raw.id), str(r.name) ?? str(raw.name)]) if (k) transforms.set(k, def);
  }
  const sources = new Map<string, string>();
  const sourceIdByName = new Map<string, string>();
  for (const s of data.sources) {
    const id = str(s.id);
    if (!id) continue;
    const name = str(s.name) ?? id;
    sources.set(id, name);
    sourceIdByName.set(name, id);
  }
  const displayNames = new Map<string, string>();
  for (const r of data.identityAttributes) {
    const raw = rawOf(r);
    const name = str(r.name) ?? str(raw.name);
    const dn = str(r.displayName) ?? str(raw.displayName);
    if (name && dn) displayNames.set(name, dn);
  }

  const profile = data.identityProfiles.find((p) => (str(p.id) ?? str(rawOf(p).id)) === profileId);
  const mappings = profile ? ((obj(rawOf(profile).identityAttributeConfig)?.attributeTransforms ?? []) as Row[]) : [];

  // Champs cibles : politiques Create / Update (état voulu du compte) et synchronisation d'attributs.
  const fields = new Map<string, TargetField>();
  const fieldOf = (sourceId: string, field: string) => {
    const key = `${sourceId}|${field}`;
    if (!fields.has(key)) fields.set(key, { sourceId, field, mechanisms: new Set(), transform: undefined, attrs: new Set() });
    return fields.get(key)!;
  };
  for (const [sourceId, policies] of Object.entries(data.provisioningPoliciesBySource)) {
    for (const pr of policies ?? []) {
      const pol = rawOf(pr);
      const usage = String(str(pr.usageType) ?? str(pol.usageType) ?? "").toUpperCase();
      const mech: Mechanism | null = usage === "CREATE" ? "C" : usage === "UPDATE" ? "U" : null;
      if (!mech) continue;
      for (const fld of Array.isArray(pol.fields) ? (pol.fields as Row[]) : []) {
        const name = str(fld.name);
        const tr = obj(fld.transform);
        if (!name || !tr) continue;
        const refs = identityRefs({ ...tr, attributes: { ...(obj(tr.attributes) ?? {}), ...(obj(fld.attributes) ?? {}) } }, transforms);
        if (!refs.size) continue;
        const f = fieldOf(sourceId, name);
        f.mechanisms.add(mech);
        // L'Update dit l'état courant attendu ; la Create, l'état à la création.
        if (mech === "U" || f.transform === undefined) f.transform = tr;
        refs.forEach((r) => f.attrs.add(r));
      }
    }
  }
  for (const [sourceId, cfg] of Object.entries(data.attributeSyncBySource)) {
    if (!cfg) continue;
    const attrs = (Array.isArray(cfg.attributes) ? cfg.attributes : rawOf(cfg).attributes) as Row[] | undefined;
    for (const at of attrs ?? []) {
      const ia = str(at.name);
      const target = str(at.target);
      if (!ia || !target || at.enabled === false) continue;
      const f = fieldOf(sourceId, target);
      f.mechanisms.add("S");
      f.attrs.add(ia);
    }
  }

  const rows = (Array.isArray(mappings) ? mappings : [])
    .map((m) => ({ attr: str(m.identityAttributeName), def: obj(m.transformDefinition) }))
    .filter((m): m is { attr: string; def: Row } => Boolean(m.attr && m.def));
  const mapped = new Set(rows.map((r) => r.attr));
  // Un attribut provisionné mais non calculé par ce profil (attribut système…) a aussi sa ligne.
  for (const f of fields.values()) for (const a of f.attrs) if (!mapped.has(a)) {
    rows.push({ attr: a, def: null as unknown as Row });
    mapped.add(a);
  }

  return { transforms, sources, sourceIdByName, displayNames, rows, fields: [...fields.values()], profile };
}
export type PreparedProfile = ReturnType<typeof prepareProfile>;

const MECH_ORDER: Mechanism[] = ["C", "U", "S"];

/** Analyse d'une identité le long du lignage de son profil. */
export function analyzeIdentity(prep: PreparedProfile, identity: IdentityDoc, accountDocs: AccountDoc[], opts: { trace?: boolean; references?: Map<string, Row | null> } = {}): IdentityAnalysis {
  const accounts = new Map<string, Row>();
  for (const acc of accountDocs) if (!accounts.has(acc.sourceId)) accounts.set(acc.sourceId, acc.attributes ?? {});
  const ctx: EvalContext = { accounts, sourceIdByName: prep.sourceIdByName, identity: identity.attributes ?? {}, transforms: prep.transforms, references: opts.references };
  const used = new Map<string, Set<string>>();
  const markUsed = (sid: string | null | undefined, attr: string) => {
    if (!sid) return;
    if (!used.has(sid)) used.set(sid, new Set());
    used.get(sid)!.add(attr);
  };
  const counts: Record<DataStatus, number> = { ok: 0, bad: 0, drift: 0, calc: 0, none: 0 };

  const rows: AnalysisRow[] = prep.rows.map(({ attr, def }) => {
    const value = ctx.identity[attr] ?? null;
    let identityCell: ValueCell;
    let origin: AnalysisRow["origin"] = null;
    let transform: AnalysisRow["transform"] = null;
    if (!def) {
      identityCell = { value, status: "calc", reason: { code: "notMapped" } };
    } else {
      const o = originOf(def, prep.transforms);
      if (o) {
        const sid = o.sourceId ?? prep.sourceIdByName.get(o.sourceName ?? "") ?? null;
        const acct = sid ? accounts.get(sid) : undefined;
        origin = { sourceId: sid, sourceName: o.sourceName ?? (sid ? (prep.sources.get(sid) ?? sid) : "?"), attribute: o.attribute, value: acct ? (acct[o.attribute] ?? null) : null, port: sid ? `src:${sid}|${o.attribute}` : null };
        markUsed(sid, o.attribute);
      }
      const a = obj(def.attributes) ?? {};
      if (def.type !== "accountAttribute") {
        const name = def.type === "reference" || def.type === "rule" ? (str(a.id) ?? str(a.name)) : undefined;
        const refType = name ? str(prep.transforms.get(name)?.type) : undefined;
        transform = { name, type: refType ?? str(def.type) ?? "?" };
      }
      if (attr === "manager") identityCell = { value, status: "calc", reason: { code: "managerResolved" } };
      else {
        // Trace : l'entrée implicite de la correspondance (attribut du compte) en tête, puis le transform.
        const trace: TraceNode[] | undefined = opts.trace ? [] : undefined;
        const r = evaluateTransform(def, ctx, implicitOfMapping(a, ctx, trace), 0, trace);
        if (!r.ok) identityCell = { value, status: "calc", reason: r.reason };
        else if (sameValue(r.value, value)) identityCell = { value, status: "ok", expected: r.value };
        else identityCell = { value, status: "bad", expected: r.value, reason: { code: "notRefreshed" } };
        if (trace) identityCell.trace = trace;
      }
    }
    counts[identityCell.status]++;

    const targets: TargetCell[] = prep.fields
      .filter((f) => f.attrs.has(attr))
      .map((f) => {
        const mechanisms = MECH_ORDER.filter((m) => f.mechanisms.has(m));
        const base = { sourceId: f.sourceId, sourceName: prep.sources.get(f.sourceId) ?? f.sourceId, attribute: f.field, mechanisms, port: `tgt:${f.sourceId}|${f.field}` };
        const acct = accounts.get(f.sourceId);
        markUsed(f.sourceId, f.field);
        let cell: ValueCell;
        if (!acct) cell = { value: null, status: "none", reason: { code: "noAccount", params: { source: base.sourceName } } };
        else {
          const actual = acct[f.field] ?? null;
          // Synchronisation : copie directe de l'attribut d'identité. Politique : transform recalculé.
          const trace: TraceNode[] | undefined = opts.trace && !f.mechanisms.has("S") ? [] : undefined;
          const exp: EvalResult = f.mechanisms.has("S") ? ok(value) : evaluateTransform(f.transform, ctx, undefined, 0, trace);
          if (!exp.ok) cell = { value: actual, status: isEmpty(actual) ? "none" : "calc", reason: isEmpty(actual) ? { code: "empty" } : exp.reason };
          else if (sameValue(exp.value, actual)) cell = { value: actual, status: "ok", expected: exp.value };
          else if (f.mechanisms.has("S")) cell = { value: actual, status: "bad", expected: exp.value, reason: { code: "syncMismatch", params: { source: base.sourceName, field: f.field } } };
          else if (f.mechanisms.has("U")) cell = { value: actual, status: "bad", expected: exp.value, reason: { code: "updateMismatch", params: { source: base.sourceName, field: f.field } } };
          else cell = { value: actual, status: "drift", expected: exp.value, reason: { code: "createOnly", params: { field: f.field } } };
          if (trace) cell.trace = trace;
        }
        counts[cell.status]++;
        return { ...base, ...cell };
      });

    return { attr, displayName: prep.displayNames.get(attr), origin, transform, identity: { ...identityCell, port: `identity|${attr}` }, targets };
  });

  return {
    identity: {
      id: identity.id,
      name: identity.name,
      email: identity.email,
      employeeNumber: identity.employeeNumber,
      lifecycleState: identity.lifecycleState,
      profileId: identity.profileId,
      profileName: identity.profileName,
      modified: identity.modified,
    },
    rows,
    accounts: accountDocs.map((a) => ({
      id: a.id,
      name: a.name ?? a.id,
      sourceId: a.sourceId,
      sourceName: a.sourceName ?? prep.sources.get(a.sourceId) ?? a.sourceId,
      disabled: a.disabled === true,
      attributes: a.attributes ?? {},
      used: [...(used.get(a.sourceId) ?? [])],
    })),
    counts,
  };
}

/** Une cellule du scan : un attribut d'identité × (identité | champ cible). */
export type ScanCell = {
  attr: string;
  column: string;
  label: string;
  /** Source cible de la colonne (null : identité comparée à son origine). */
  sourceId: string | null;
  sourceName: string | null;
  mechanisms: Mechanism[];
  counts: Record<DataStatus, number>;
  /** Identités en écart (Mismatch ou Drift) — noms seulement, jamais de valeurs. */
  issues: { id: string; name: string; status: "bad" | "drift" }[];
};
export type ProfileScan = { scanned: number; accounts: number; rows: { attr: string; displayName?: string; cells: ScanCell[] }[] };

const ISSUES_MAX = 200;

/** Agrège des analyses d'identités en taux de cohérence par attribut et par cible. */
export function aggregateScan(analyses: IdentityAnalysis[], accountsCount: number): ProfileScan {
  const rows = new Map<string, { attr: string; displayName?: string; cells: Map<string, ScanCell> }>();
  const empty = (): Record<DataStatus, number> => ({ ok: 0, bad: 0, drift: 0, calc: 0, none: 0 });
  for (const an of analyses) {
    for (const r of an.rows) {
      if (!rows.has(r.attr)) rows.set(r.attr, { attr: r.attr, displayName: r.displayName, cells: new Map() });
      const row = rows.get(r.attr)!;
      const add = (column: string, label: string, mechanisms: Mechanism[], st: DataStatus, source: { id: string; name: string } | null) => {
        if (!row.cells.has(column)) row.cells.set(column, { attr: r.attr, column, label, sourceId: source?.id ?? null, sourceName: source?.name ?? null, mechanisms, counts: empty(), issues: [] });
        const c = row.cells.get(column)!;
        c.counts[st]++;
        if ((st === "bad" || st === "drift") && c.issues.length < ISSUES_MAX) c.issues.push({ id: an.identity.id, name: an.identity.name, status: st });
      };
      add("identity", "identity", [], r.identity.status, null);
      for (const t of r.targets) add(t.port, `${t.sourceName}.${t.attribute}`, t.mechanisms, t.status, { id: t.sourceId, name: t.sourceName });
    }
  }
  return {
    scanned: analyses.length,
    accounts: accountsCount,
    rows: [...rows.values()].map((r) => ({ attr: r.attr, displayName: r.displayName, cells: [...r.cells.values()] })),
  };
}

/* ─── Export des écarts (issue #2) ─── */

/** Filtres communs à l'écran et à l'export : sources cibles, colonne « identité », cellule. */
export type DriftFilter = {
  /** Écarts seulement (Mismatch, Drift) ou tout ce qui a été comparé. */
  scope: "drifts" | "all";
  /** Sources cibles retenues ; null = toutes. */
  sources: string[] | null;
  /** Garder la comparaison identité ↔ origine. */
  includeIdentity: boolean;
  /** Une seule cellule du balayage (attribut × colonne). */
  cell?: { attr: string; column: string } | null;
  /** Valeurs d'attributs dans le fichier (sinon noms, attributs, cibles et statuts seulement). */
  includeValues: boolean;
};

/** Une ligne du fichier : une identité × un attribut × (son origine | une cible). Format stable, documenté. */
export type DriftRow = {
  identityId: string;
  identityName: string;
  employeeNumber?: string;
  email?: string;
  lifecycleState?: string;
  profileName?: string;
  attr: string;
  displayName?: string;
  originSource?: string;
  originAttribute?: string;
  originValue?: unknown;
  transform?: string;
  identityValue?: unknown;
  /** null : ligne « identité comparée à son origine ». */
  target: { sourceId: string; sourceName: string; attribute: string } | null;
  mechanisms: Mechanism[];
  account?: string;
  targetValue?: unknown;
  expected?: unknown;
  status: DataStatus;
  reason?: Reason;
};

export const EXPORT_ROWS_MAX = 100_000;

const keepColumn = (f: DriftFilter, attr: string, column: string, sourceId: string | null) =>
  (sourceId === null ? f.includeIdentity : !f.sources || f.sources.includes(sourceId)) && (!f.cell || (f.cell.attr === attr && f.cell.column === column));
const keepStatus = (f: DriftFilter, st: DataStatus) => f.scope === "all" || st === "bad" || st === "drift";

/**
 * Lignes d'export, à partir des analyses d'identités. Sans `includeValues`, aucune valeur
 * d'attribut, ni numéro d'employé, ni e-mail, ni motif (dont les paramètres portent des valeurs).
 */
export function driftRows(analyses: IdentityAnalysis[], f: DriftFilter, max = EXPORT_ROWS_MAX): { rows: DriftRow[]; truncated: boolean } {
  const rows: DriftRow[] = [];
  const v = (x: unknown) => (f.includeValues ? x : undefined);
  for (const an of analyses) {
    const id = an.identity;
    const accountOf = (sourceId: string) => an.accounts.find((a) => a.sourceId === sourceId)?.name;
    const base = {
      identityId: id.id,
      identityName: id.name,
      employeeNumber: f.includeValues ? id.employeeNumber : undefined,
      email: f.includeValues ? id.email : undefined,
      lifecycleState: id.lifecycleState,
      profileName: id.profileName,
    };
    for (const r of an.rows) {
      const common = {
        ...base,
        attr: r.attr,
        displayName: r.displayName,
        originSource: r.origin?.sourceName,
        originAttribute: r.origin?.attribute,
        originValue: v(r.origin?.value),
        transform: r.transform ? r.transform.name ?? r.transform.type : undefined,
        identityValue: v(r.identity.value),
      };
      if (keepColumn(f, r.attr, "identity", null) && keepStatus(f, r.identity.status)) {
        if (rows.length >= max) return { rows, truncated: true };
        rows.push({ ...common, target: null, mechanisms: [], expected: v(r.identity.expected), status: r.identity.status, reason: f.includeValues ? r.identity.reason : undefined });
      }
      for (const t of r.targets) {
        if (!keepColumn(f, r.attr, t.port, t.sourceId) || !keepStatus(f, t.status)) continue;
        if (rows.length >= max) return { rows, truncated: true };
        rows.push({
          ...common,
          target: { sourceId: t.sourceId, sourceName: t.sourceName, attribute: t.attribute },
          mechanisms: t.mechanisms,
          account: accountOf(t.sourceId),
          targetValue: v(t.value),
          expected: v(t.expected),
          status: t.status,
          reason: f.includeValues ? t.reason : undefined,
        });
      }
    }
  }
  return { rows, truncated: false };
}

/** Taux par attribut × colonne pour le fichier (feuilles Synthèse et Par cible), filtres appliqués, sans noms. */
export function driftSummary(analyses: IdentityAnalysis[], f: DriftFilter): (Omit<ScanCell, "issues"> & { displayName?: string })[] {
  const scan = aggregateScan(analyses, 0);
  return scan.rows.flatMap((r) => r.cells.filter((c) => keepColumn(f, c.attr, c.column, c.sourceId)).map(({ issues: _issues, ...c }) => ({ ...c, displayName: r.displayName })));
}

/* ─── Vérification par ISC (aperçu d'identité) ─── */

/** Types de correspondance que l'aperçu d'identité d'ISC accepte en tête (documentation de l'API). */
const PREVIEWABLE = new Set(["accountAttribute", "reference", "rule"]);

/**
 * agree : ISC donne ce que l'on a recalculé ; disagree : ISC donne autre chose ;
 * iscOnly : on ne savait pas recalculer, ISC donne la valeur ; iscError : ISC signale une erreur ;
 * notPreviewable : correspondance que l'aperçu refuse ; missing : ISC n'a rien renvoyé.
 */
export type PreviewVerdict = "agree" | "disagree" | "iscOnly" | "iscError" | "notPreviewable" | "missing";
export type AttributePreview = { attr: string; verdict: PreviewVerdict; iscValue?: unknown; errors?: string[]; identityMatches?: boolean };

/** Corps de l'aperçu : les correspondances du profil acceptées par ISC, telles quelles. */
export function previewBody(prep: PreparedProfile, identityId: string) {
  const attributeTransforms = prep.rows
    .filter((r) => r.def && PREVIEWABLE.has(str(r.def.type) ?? ""))
    .map((r) => ({ identityAttributeName: r.attr, transformDefinition: r.def }));
  return { identityId, identityAttributeConfig: { enabled: true, attributeTransforms } };
}

/** Réponse de l'aperçu confrontée à notre recalcul et à la valeur de l'identité, attribut par attribut. */
export function readPreview(prep: PreparedProfile, analysis: IdentityAnalysis, response: unknown): AttributePreview[] {
  // Le catalogue rend la réponse sous `raw` (mapping { raw: "." }) : on lit dedans s'il y est.
  const list = rawOf(obj(response) ?? {}).previewAttributes;
  const byName = new Map<string, Row>();
  for (const p of Array.isArray(list) ? list : []) {
    const o = obj(p);
    const name = o && str(o.name);
    if (name) byName.set(name, o);
  }
  return analysis.rows
    .filter((row) => prep.rows.some((r) => r.attr === row.attr && r.def))
    .map((row): AttributePreview => {
      const def = prep.rows.find((r) => r.attr === row.attr)!.def!;
      if (!PREVIEWABLE.has(str(def.type) ?? "")) return { attr: row.attr, verdict: "notPreviewable" };
      const p = byName.get(row.attr);
      if (!p) return { attr: row.attr, verdict: "missing" };
      const errors = (Array.isArray(p.errorMessages) ? p.errorMessages : []).map((e) => str(obj(e)?.text) ?? "").filter(Boolean);
      const iscValue = p.value ?? null;
      if (errors.length) return { attr: row.attr, verdict: "iscError", iscValue, errors };
      const identityMatches = sameValue(iscValue, row.identity.value);
      if (row.identity.expected === undefined) return { attr: row.attr, verdict: "iscOnly", iscValue, identityMatches };
      return { attr: row.attr, verdict: sameValue(iscValue, row.identity.expected) ? "agree" : "disagree", iscValue, identityMatches };
    });
}
