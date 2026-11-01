import { analyzeRuleSource } from "./ruleSource";

/**
 * Modèle de lignage d'identité — construit à partir des données brutes ISC (load.service).
 *
 * Fonction PURE (aucun accès réseau ni base), testée unitairement : `buildIdentityModel(data)`.
 *
 *   attribut de compte source ──(1:1 · transform · règle)──► attribut d'identité   [profil d'identité]
 *   attribut d'identité ──(identityAttribute · transform · règle)──► attribut de compte cible
 *                          [Create · Update · Enable · Disable · … · Attribute sync]
 *
 * Le graphe est neutre vis-à-vis de la plateforme : nœuds (sources, attributs d'identité,
 * cibles, logique) et liens entre « ports ». Un port est `<nodeId>|<attribut>` pour une ligne
 * d'attribut, `<nodeId>` seul pour un nœud de logique (transform, règle).
 */

export type NodeKind = "source" | "identity" | "target" | "transform" | "rule";
export type Lane = "sources" | "identityLogic" | "identity" | "provisioningLogic" | "targets";
/** Mécanismes de provisioning : un par usage de politique, plus la synchronisation d'attributs. */
export type Mechanism = "C" | "U" | "E" | "D" | "X" | "P" | "K" | "O" | "S";
export type Port = string;

export const USAGE_MECHANISM: Record<string, Mechanism> = {
  CREATE: "C",
  UPDATE: "U",
  ENABLE: "E",
  DISABLE: "D",
  DELETE: "X",
  CHANGE_PASSWORD: "P",
  UNLOCK: "K",
};
const MECHANISM_ORDER: Mechanism[] = ["C", "U", "E", "D", "X", "P", "K", "O", "S"];

export type ModelRow = {
  name: string;
  /** Type (attribut d'identité) ou type de champ (politique). */
  type?: string;
  displayName?: string;
  mechanisms?: Mechanism[];
  /** Usages bruts des politiques qui écrivent cette ligne (CREATE, UPDATE, …). */
  usageTypes?: string[];
  /** Même attribut côté source (lu) et côté cible (écrit) : aller-retour. */
  roundTrip?: Port;
  /** Valeur statique d'un champ de politique (masquée pour un secret). */
  staticValue?: string;
  /** Synchronisation déclarée mais désactivée. */
  syncDisabled?: boolean;
  /** Attribut d'identité système (ISC). */
  system?: boolean;
  /** Attribut référencé mais absent du catalogue / du schéma. */
  unknown?: boolean;
};

export type ModelNode = {
  id: string;
  kind: NodeKind;
  lane: Lane;
  title: string;
  subtitle?: string;
  sourceId?: string;
  /** Source autoritaire d'un profil d'identité. */
  authoritative?: boolean;
  rows?: ModelRow[];
  logic?: {
    type: string;
    /** Une phrase, en clé i18n + paramètres. */
    explain: Explain;
    definition: unknown;
    /** Transforms référencés (chaîne `reference`), par nom. */
    nested: string[];
    /** Transform nommé du tenant (sinon défini en ligne dans un profil ou une politique). */
    named: boolean;
    /** Règle : code source (null quand il n'a pas pu être lu). */
    ruleSource?: string | null;
    /** Règle : type ISC (IdentityAttribute, AttributeGenerator, BeforeProvisioning…). */
    ruleType?: string;
    /** Règle : d'où vient le code — export SP-Config (cloud), API des règles de connecteur, ou indisponible. */
    ruleOrigin?: "cloud" | "connector" | "unavailable" | "notLoaded";
    /** Règle : lectures reconnues dans le code, avec le port relié et la position de l'appel. */
    ruleInputs?: { call: string; port: Port | null; span: [number, number] }[];
    ruleDynamicCalls?: { call: string; span: [number, number] }[];
    ruleReturnedValues?: string[];
  };
};

export type ModelEdge = {
  from: Port;
  to: Port;
  /** Lien de correspondance d'un profil d'identité. */
  profileIds?: string[];
  /** Lien de provisioning. */
  mechanisms?: Mechanism[];
  usageTypes?: string[];
  /** Entrée déduite (modèle de générateur, code de règle) plutôt que déclarée. */
  inferred?: boolean;
};

export type CheckCode =
  | "UNMAPPED_ATTRIBUTE"
  | "NEVER_PROVISIONED"
  | "ROUND_TRIP"
  | "UNRESOLVED_TRANSFORM"
  | "UNKNOWN_SOURCE"
  | "UNKNOWN_SOURCE_ATTRIBUTE"
  | "UNKNOWN_IDENTITY_ATTRIBUTE"
  | "RULE_DYNAMIC_INPUTS"
  | "RULE_SOURCE_UNAVAILABLE";

export type ModelCheck = { code: CheckCode; ports: Port[]; detail: Record<string, string> };

export type IdentityModel = {
  nodes: ModelNode[];
  edges: ModelEdge[];
  profiles: { id: string; name: string; priority: number | null; authoritativeSourceId: string | null; authoritativeSourceName: string | null }[];
  checks: ModelCheck[];
  stats: { sources: number; targets: number; identityAttributes: number; profiles: number; transforms: number; rules: number; edges: number };
};

type Row = Record<string, unknown>;
export type ModelInput = {
  sources: Row[];
  identityProfiles: Row[];
  identityAttributes: Row[];
  transforms: Row[];
  connectorRules?: Row[];
  schemasBySource: Record<string, Row[]>;
  provisioningPoliciesBySource: Record<string, Row[]>;
  attributeSyncBySource: Record<string, Row | null>;
  /** Règles avec leur code : cloud (export SP-Config) et de connecteur. */
  rules?: { name: string; type?: string; script?: string | null; origin: "cloud" | "connector" }[];
  /** L'export SP-Config des règles cloud a abouti (une règle absente est alors « indisponible »). */
  cloudRulesExported?: boolean;
};

export const IDENTITY_NODE = "identity";
export const port = (nodeId: string, attr?: string): Port => (attr === undefined ? nodeId : `${nodeId}|${attr}`);
export const splitPort = (p: Port) => {
  const i = p.indexOf("|");
  return i < 0 ? { nodeId: p, attr: undefined } : { nodeId: p.slice(0, i), attr: p.slice(i + 1) };
};

const obj = (v: unknown): Row | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : null);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v : undefined);
/** Ligne d'une capability : l'objet ISC complet est dans `raw` (chemin « . »). */
const rawOf = (r: Row): Row => obj(r.raw) ?? r;
const SECRET_NAME = /pass(word)?|secret|pwd|token/i;

/* ───────────────────────────── Description d'une valeur / d'un transform ───────────────────────────── */

/** Libellé court d'une valeur de transform (pour les phrases d'explication). */
export function shortLabel(v: unknown): string {
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  const o = obj(v);
  if (!o) return "…";
  const a = obj(o.attributes) ?? {};
  switch (o.type) {
    case "accountAttribute":
      return `${str(a.sourceName) ?? str(a.applicationName) ?? str(a.sourceId) ?? "?"}.${str(a.attributeName) ?? "?"}`;
    case "identityAttribute":
      return `identity.${str(a.name) ?? "?"}`;
    case "reference":
      return `transform “${str(a.id) ?? "?"}”`;
    case "rule":
      return `rule “${str(a.name) ?? "?"}”`;
    case "static":
      return JSON.stringify(str(a.value) ?? "");
    case undefined:
      return "…";
    default:
      return String(o.type);
  }
}

const list = (v: unknown) => (Array.isArray(v) ? v.map(shortLabel).join(", ") : "");
const inputOf = (a: Row, fallback?: string) => (a.input !== undefined ? shortLabel(a.input) : (fallback ?? "…"));

/**
 * Explication d'un transform en une phrase, sous forme de CLÉ i18n + paramètres : le serveur ne
 * connaît pas la langue de l'utilisateur (convention du projet, cf. lib/i18nMessage.ts). Les
 * paramètres sont des libellés techniques (noms d'attributs, valeurs), non traduits.
 */
export type Explain = { key: string; params: Record<string, string | number> };
const ex = (type: string, params: Record<string, string | number> = {}): Explain => ({ key: `visualizer.isc.explain.${type}`, params });

export function explainTransform(def: unknown, implicitInput?: string): Explain {
  const o = obj(def);
  if (!o) return ex("unknown", { type: "?" });
  const a = obj(o.attributes) ?? {};
  const input = inputOf(a, implicitInput);
  switch (o.type) {
    case "accountAttribute":
      return ex("accountAttribute", { label: shortLabel(o) });
    case "identityAttribute":
      return ex("identityAttribute", { name: str(a.name) ?? "?" });
    case "firstValid":
      return ex("firstValid", { list: list(a.values) });
    case "concat":
      return ex("concat", { list: list(a.values) });
    case "conditional":
      return ex("conditional", { expr: str(a.expression) ?? "?", yes: shortLabel(a.positiveCondition), no: shortLabel(a.negativeCondition) });
    case "lookup": {
      const table = obj(a.table) ?? {};
      const count = Object.keys(table).filter((k) => k !== "default").length;
      return table.default !== undefined ? ex("lookupDefault", { input, count, def: shortLabel(table.default) }) : ex("lookup", { input, count });
    }
    case "dateFormat":
      return ex("dateFormat", { input, from: str(a.inputFormat) ?? "ISO8601", to: str(a.outputFormat) ?? "ISO8601" });
    case "dateCompare":
      return ex("dateCompare", { first: shortLabel(a.firstDate), op: str(a.operator) ?? "?", second: shortLabel(a.secondDate), yes: shortLabel(a.positiveCondition), no: shortLabel(a.negativeCondition) });
    case "dateMath":
      return ex("dateMath", { expr: str(a.expression) ?? "?", input });
    case "lower":
    case "upper":
    case "trim":
    case "e164phone":
    case "decomposeDiacriticalMarks":
    case "base64Encode":
    case "base64Decode":
      return ex(String(o.type), { input });
    case "replace":
      return ex("replace", { input, regex: str(a.regex) ?? "?", replacement: str(a.replacement) ?? "" });
    case "replaceAll":
      return ex("replaceAll", { input, count: Object.keys(obj(a.table) ?? {}).length });
    case "split":
      return ex("split", { input, index: String(a.index ?? 0), delimiter: str(a.delimiter) ?? "?" });
    case "substring":
      return ex("substring", { input, begin: String(a.begin ?? 0), end: String(a.end ?? "∞") });
    case "leftPad":
    case "rightPad":
      return ex("pad", { input, length: String(a.length ?? "?"), padding: str(a.padding) ?? " " });
    case "static":
      return ex("static", { value: JSON.stringify(str(a.value) ?? "") });
    case "getReferenceIdentityAttribute":
      return ex("getReferenceIdentityAttribute", { attribute: str(a.attributeName) ?? "?", uid: str(a.uid) ?? "?" });
    case "uuid":
      return ex("uuid");
    case "randomAlphaNumeric":
    case "randomNumeric":
      return ex("random", { length: String(a.length ?? "?") });
    case "usernameGenerator":
      return ex("usernameGenerator", { list: list(a.patterns) });
    case "reference":
      return ex("reference", { name: str(a.id) ?? "?" });
    case "rule":
      return ex("rule", { name: str(a.name) ?? "?" });
    default:
      return ex("unknown", { type: String(o.type ?? "?") });
  }
}

/* ───────────────────────────── Construction ───────────────────────────── */

type Source = { id: string; name: string; type?: string; authoritative: boolean; accountAttrs: Set<string> | null };

export function buildIdentityModel(input: ModelInput): IdentityModel {
  const nodes = new Map<string, ModelNode>();
  const edges = new Map<string, ModelEdge>();
  const checks: ModelCheck[] = [];
  const checkKeys = new Set<string>();
  const addCheck = (code: CheckCode, ports: Port[], detail: Record<string, string>) => {
    const key = `${code}:${ports.join(",")}`;
    if (checkKeys.has(key)) return;
    checkKeys.add(key);
    checks.push({ code, ports, detail });
  };

  /* Sources et schémas de compte */
  const sources = new Map<string, Source>();
  const sourceByName = new Map<string, Source>();
  for (const r of input.sources) {
    const raw = rawOf(r);
    const id = str(r.id) ?? str(raw.id);
    if (!id) continue;
    const name = str(r.name) ?? str(raw.name) ?? id;
    const schemas = (input.schemasBySource[id] ?? []).map(rawOf);
    const account = schemas.find((s) => String(s.name ?? "").toLowerCase() === "account") ?? schemas[0];
    const attrs = Array.isArray(account?.attributes)
      ? new Set((account!.attributes as Row[]).map((a) => str(a.name)).filter((x): x is string => Boolean(x)))
      : null;
    const s: Source = { id, name, type: str(r.type) ?? str(raw.type), authoritative: raw.authoritative === true || r.authoritative === true, accountAttrs: attrs };
    sources.set(id, s);
    sourceByName.set(name, s);
    sourceByName.set(name.toLowerCase(), s);
  }
  const resolveSource = (a: Row): Source | null => {
    const id = str(a.sourceId) ?? str(obj(a.source)?.id);
    if (id && sources.has(id)) return sources.get(id)!;
    const name = str(a.sourceName) ?? str(a.applicationName) ?? str(obj(a.source)?.name);
    if (!name) return null;
    return sourceByName.get(name) ?? sourceByName.get(name.replace(/ \[source\]$/i, "").toLowerCase()) ?? null;
  };

  /* Transforms nommés (par id et par nom) */
  const transforms = new Map<string, Row>();
  for (const r of input.transforms) {
    const raw = rawOf(r);
    const id = str(r.id) ?? str(raw.id);
    const name = str(r.name) ?? str(raw.name);
    const def = { ...raw, type: str(raw.type) ?? str(r.type), attributes: obj(raw.attributes) ?? {} };
    if (id) transforms.set(id, def);
    if (name) transforms.set(name, def);
  }

  /* Catalogue des attributs d'identité */
  const identityRows = new Map<string, ModelRow>();
  for (const r of input.identityAttributes) {
    const raw = rawOf(r);
    const name = str(r.name) ?? str(raw.name);
    if (!name) continue;
    identityRows.set(name, {
      name,
      displayName: str(r.displayName) ?? str(raw.displayName),
      type: str(r.type) ?? str(raw.type),
      system: (r.system ?? raw.system) === true,
    });
  }
  const knownIdentity = new Set(identityRows.keys());
  const identityRow = (name: string): Port => {
    if (!identityRows.has(name)) identityRows.set(name, { name, unknown: knownIdentity.size > 0 });
    return port(IDENTITY_NODE, name);
  };

  /* Nœuds */
  const sourceNodeId = (s: Source) => `src:${s.id}`;
  const targetNodeId = (s: Source) => `tgt:${s.id}`;
  function rowNode(id: string, kind: "source" | "target", lane: Lane, s: Source): ModelNode {
    if (!nodes.has(id)) {
      nodes.set(id, {
        id,
        kind,
        lane,
        title: s.name,
        subtitle: s.type,
        sourceId: s.id,
        authoritative: kind === "source" && s.authoritative ? true : undefined,
        rows: [],
      });
    }
    return nodes.get(id)!;
  }
  function ensureRow(n: ModelNode, name: string): ModelRow {
    let r = n.rows!.find((x) => x.name === name);
    if (!r) {
      r = { name };
      n.rows!.push(r);
    }
    return r;
  }
  const unknownSources = new Map<string, Source>();
  /** Port d'un attribut de compte LU (côté sources). */
  function accountInput(a: Row): Port | null {
    const attr = str(a.attributeName);
    if (!attr) return null;
    let s = resolveSource(a);
    if (!s) {
      const name = str(a.sourceName) ?? str(a.applicationName) ?? str(a.sourceId) ?? "unknown";
      s = unknownSources.get(name) ?? { id: `unknown:${name}`, name, authoritative: false, accountAttrs: null };
      unknownSources.set(name, s);
      addCheck("UNKNOWN_SOURCE", [port(sourceNodeId(s), attr)], { source: name });
    }
    const n = rowNode(sourceNodeId(s), "source", "sources", s);
    const row = ensureRow(n, attr);
    if (s.accountAttrs && !s.accountAttrs.has(attr)) {
      row.unknown = true;
      addCheck("UNKNOWN_SOURCE_ATTRIBUTE", [port(n.id, attr)], { source: s.name, attribute: attr });
    }
    return port(n.id, attr);
  }

  function addEdge(e: ModelEdge) {
    const key = `${e.from}->${e.to}`;
    const prev = edges.get(key);
    if (!prev) {
      edges.set(key, { ...e, profileIds: e.profileIds ? [...e.profileIds] : undefined, mechanisms: e.mechanisms ? [...e.mechanisms] : undefined, usageTypes: e.usageTypes ? [...e.usageTypes] : undefined });
      return;
    }
    if (e.profileIds) prev.profileIds = [...new Set([...(prev.profileIds ?? []), ...e.profileIds])];
    if (e.mechanisms) prev.mechanisms = MECHANISM_ORDER.filter((m) => prev.mechanisms?.includes(m) || e.mechanisms!.includes(m));
    if (e.usageTypes) prev.usageTypes = [...new Set([...(prev.usageTypes ?? []), ...e.usageTypes])];
    if (!e.inferred) prev.inferred = undefined;
  }

  function logicNode(id: string, kind: "transform" | "rule", lane: Lane, title: string, def: unknown, named: boolean, implicitInput?: string): ModelNode {
    if (!nodes.has(id)) {
      const type = kind === "rule" ? "rule" : String(obj(def)?.type ?? "transform");
      nodes.set(id, {
        id,
        kind,
        lane,
        title,
        logic: { type, explain: explainTransform(def, implicitInput), definition: def, nested: [], named, ruleSource: kind === "rule" ? null : undefined },
      });
    }
    return nodes.get(id)!;
  }

  type Ctx = { lane: "identityLogic" | "provisioningLogic"; edge: Omit<ModelEdge, "from" | "to">; into: Port; nested: Set<string>; seen: Set<string> };

  /**
   * Parcourt une définition de transform et relie ses ENTRÉES au port `ctx.into` (le nœud de
   * logique qui l'héberge). Les références à d'autres transforms sont résolues récursivement
   * et « aplaties » dans le nœud de tête (listées dans `nested`) ; les règles deviennent des
   * nœuds amont.
   */
  function walk(v: unknown, ctx: Ctx) {
    if (Array.isArray(v)) return v.forEach((x) => walk(x, ctx));
    const o = obj(v);
    if (!o) return;
    const a = obj(o.attributes) ?? {};
    switch (o.type) {
      case "accountAttribute": {
        const p = accountInput(a);
        if (p) addEdge({ from: p, to: ctx.into, ...ctx.edge });
        return;
      }
      case "identityAttribute": {
        const name = str(a.name);
        if (name) addEdge({ from: identityRow(name), to: ctx.into, ...ctx.edge });
        return;
      }
      case "getReferenceIdentityAttribute": {
        const name = str(a.attributeName);
        if (name) addEdge({ from: identityRow(name), to: ctx.into, ...ctx.edge });
        return;
      }
      case "reference": {
        const ref = str(a.id);
        if (!ref) return;
        // Entrée implicite d'une référence (attributs sourceName / attributeName).
        if (str(a.attributeName)) {
          const p = accountInput(a);
          if (p) addEdge({ from: p, to: ctx.into, ...ctx.edge });
        }
        if (a.input !== undefined) walk(a.input, ctx);
        const t = transforms.get(ref);
        if (!t) {
          addCheck("UNRESOLVED_TRANSFORM", [ctx.into], { transform: ref });
          return;
        }
        ctx.nested.add(str(t.name) ?? ref);
        if (ctx.seen.has(ref)) return; // référence circulaire
        ctx.seen.add(ref);
        walk(t.attributes, ctx);
        return;
      }
      case "rule": {
        const name = str(a.name);
        if (!name) return;
        const rid = `${ctx.lane === "identityLogic" ? "rule" : "rulep"}:${name}`;
        logicNode(rid, "rule", ctx.lane, name, o, false);
        addEdge({ from: port(rid), to: ctx.into, ...ctx.edge });
        return;
      }
      case undefined:
        // Objet sans type (bloc `attributes`, table…) : on parcourt ses valeurs.
        for (const val of Object.values(o)) walk(val, ctx);
        return;
      default:
        for (const val of Object.values(a)) walk(val, ctx);
    }
  }

  /**
   * Nœud de logique pour une définition. Un transform nommé donne UN NŒUD PAR USAGE (`@usage` :
   * l'attribut d'identité ou le champ cible qu'il produit) : un transform générique (« Lower
   * case ») réutilisé pour plusieurs attributs, avec des entrées implicites différentes, ne doit
   * pas mêler leurs lignages.
   */
  function logicFor(
    def: Row,
    lane: "identityLogic" | "provisioningLogic",
    usage: string,
    inlineTitle: string,
    edge: Omit<ModelEdge, "from" | "to">,
    implicitInput?: string
  ): Port | null {
    const inlineId = `${lane === "identityLogic" ? "inl" : "inlp"}:${usage}`;
    const a = obj(def.attributes) ?? {};
    const prefix = lane === "identityLogic" ? "tr" : "trp";
    if (def.type === "rule") {
      const name = str(a.name);
      if (!name) return null;
      const rid = `${lane === "identityLogic" ? "rule" : "rulep"}:${name}`;
      logicNode(rid, "rule", lane, name, def, false);
      return port(rid);
    }
    let n: ModelNode;
    const ctxNested = new Set<string>();
    if (def.type === "reference") {
      const ref = str(a.id) ?? "?";
      const t = transforms.get(ref);
      const tid = `${prefix}:${str(t?.id) ?? ref}@${usage}`;
      n = logicNode(tid, "transform", lane, str(t?.name) ?? ref, t ?? def, Boolean(t), implicitInput);
      if (!t) addCheck("UNRESOLVED_TRANSFORM", [port(tid)], { transform: ref });
      const ctx: Ctx = { lane, edge, into: port(tid), nested: ctxNested, seen: new Set([ref, str(t?.id) ?? ref]) };
      if (str(a.attributeName)) {
        const p = accountInput(a);
        if (p) addEdge({ from: p, to: ctx.into, ...edge });
      }
      if (a.input !== undefined) walk(a.input, ctx);
      if (t) walk(t.attributes, ctx);
    } else {
      n = logicNode(inlineId, "transform", lane, inlineTitle, def, false, implicitInput);
      walk(a, { lane, edge, into: port(inlineId), nested: ctxNested, seen: new Set() });
    }
    n.logic!.nested = [...new Set([...n.logic!.nested, ...ctxNested])];
    return port(n.id);
  }

  /* 1. Profils d'identité */
  const profiles: IdentityModel["profiles"] = [];
  for (const r of input.identityProfiles) {
    const raw = rawOf(r);
    const pid = str(r.id) ?? str(raw.id);
    if (!pid) continue;
    const auth = obj(raw.authoritativeSource) ?? {};
    profiles.push({
      id: pid,
      name: str(r.name) ?? str(raw.name) ?? pid,
      priority: typeof raw.priority === "number" ? raw.priority : null,
      authoritativeSourceId: str(auth.id) ?? null,
      authoritativeSourceName: str(auth.name) ?? null,
    });
    const mappings = (obj(raw.identityAttributeConfig)?.attributeTransforms ?? []) as Row[];
    for (const m of Array.isArray(mappings) ? mappings : []) {
      const attr = str(m.identityAttributeName);
      const td = obj(m.transformDefinition);
      if (!attr || !td) continue;
      const target = identityRow(attr);
      const edge = { profileIds: [pid] };
      const a = obj(td.attributes) ?? {};
      if (td.type === "accountAttribute") {
        const p = accountInput(a);
        if (p) addEdge({ from: p, to: target, ...edge });
        continue;
      }
      const implicit = str(a.attributeName) ? shortLabel({ type: "accountAttribute", attributes: a }) : undefined;
      const lp = logicFor(td, "identityLogic", td.type === "reference" ? attr : `${pid}:${attr}`, attr, edge, implicit);
      if (lp) addEdge({ from: lp, to: target, ...edge });
    }
  }

  /* 2. Politiques de provisioning (tous les usages) */
  for (const [sourceId, policies] of Object.entries(input.provisioningPoliciesBySource)) {
    const s = sources.get(sourceId);
    if (!s) continue;
    for (const pr of policies ?? []) {
      const pol = rawOf(pr);
      const usage = String(str(pr.usageType) ?? str(pol.usageType) ?? "UNKNOWN").toUpperCase();
      const mech: Mechanism = USAGE_MECHANISM[usage] ?? "O";
      const fields = Array.isArray(pol.fields) ? (pol.fields as Row[]) : [];
      for (const fld of fields) {
        const fname = str(fld.name);
        if (!fname) continue;
        const tn = rowNode(targetNodeId(s), "target", "targets", s);
        const row = ensureRow(tn, fname);
        row.mechanisms = MECHANISM_ORDER.filter((m) => row.mechanisms?.includes(m) || m === mech);
        row.usageTypes = [...new Set([...(row.usageTypes ?? []), usage])];
        if (str(fld.type)) row.type = str(fld.type);
        const to = port(tn.id, fname);
        const edge = { mechanisms: [mech], usageTypes: [usage] };
        const tr = obj(fld.transform);
        const fattrs = obj(fld.attributes) ?? {};
        if (!tr) {
          // Pas de transform : valeur éventuelle en attributs (rare) — rien à relier.
          continue;
        }
        const ta = obj(tr.attributes) ?? {};
        if (tr.type === "identityAttribute" && str(ta.name)) {
          addEdge({ from: identityRow(str(ta.name)!), to, ...edge });
          continue;
        }
        if (tr.type === "static") {
          const secret = fld.type === "secret" || SECRET_NAME.test(fname);
          row.staticValue = secret ? "••••••" : String(ta.value ?? "");
          continue;
        }
        const lp = logicFor(tr, "provisioningLogic", tr.type === "reference" ? `${s.id}:${fname}` : `${s.id}:${usage}:${fname}`, fname, edge);
        if (!lp) continue;
        addEdge({ from: lp, to, ...edge });
        // Générateur (« Create Unique LDAP Attribute »…) : identités citées dans le modèle `$(x)` / `$x`.
        const template = str(fattrs.template) ?? str(ta.template);
        if (template) {
          for (const m of template.matchAll(/\$\(?([A-Za-z_][A-Za-z0-9_]*)\)?/g)) {
            if (/^uniqueCounter$/i.test(m[1])) continue;
            addEdge({ from: identityRow(m[1]), to: lp, ...edge, inferred: true });
          }
        }
      }
    }
  }

  /* 3. Synchronisation d'attributs */
  for (const [sourceId, cfg] of Object.entries(input.attributeSyncBySource)) {
    const s = sources.get(sourceId);
    if (!s || !cfg) continue;
    const raw = rawOf(cfg);
    const attrs = (Array.isArray(cfg.attributes) ? cfg.attributes : raw.attributes) as Row[] | undefined;
    for (const at of attrs ?? []) {
      const ia = str(at.name);
      const target = str(at.target);
      if (!ia || !target) continue;
      const tn = rowNode(targetNodeId(s), "target", "targets", s);
      const row = ensureRow(tn, target);
      if (at.enabled === false) {
        if (!row.mechanisms?.length) row.syncDisabled = true;
        continue;
      }
      row.syncDisabled = undefined;
      row.mechanisms = MECHANISM_ORDER.filter((m) => row.mechanisms?.includes(m) || m === "S");
      addEdge({ from: identityRow(ia), to: port(tn.id, target), mechanisms: ["S"] });
    }
  }

  /* 3b. Règles : code source et entrées lues dans le code */
  const rulesByName = new Map((input.rules ?? []).map((r) => [r.name, r]));
  const authoritativeOf = new Map(profiles.map((p) => [p.id, p.authoritativeSourceId]));
  for (const n of [...nodes.values()]) {
    if (n.kind !== "rule" || !n.logic) continue;
    const rule = rulesByName.get(n.title);
    const script = rule?.script ?? null;
    n.logic.ruleSource = script;
    n.logic.ruleType = rule?.type;
    n.logic.ruleOrigin = rule && script ? rule.origin : input.cloudRulesExported ? "unavailable" : "notLoaded";
    if (!script) {
      if (input.cloudRulesExported) addCheck("RULE_SOURCE_UNAVAILABLE", [port(n.id)], { rule: n.title });
      continue;
    }
    const analysis = analyzeRuleSource(script);
    const out = [...edges.values()].filter((e) => e.from === n.id);
    const profileIds = [...new Set(out.flatMap((e) => e.profileIds ?? []))];
    const mechanisms = MECHANISM_ORDER.filter((m) => out.some((e) => e.mechanisms?.includes(m)));
    const usageTypes = [...new Set(out.flatMap((e) => e.usageTypes ?? []))];
    const tag = n.lane === "identityLogic" ? { profileIds } : { mechanisms, usageTypes };
    const ruleInputs: { call: string; port: Port | null; span: [number, number] }[] = [];
    for (const inp of analysis.inputs) {
      if (inp.kind === "identity") {
        const p = identityRow(inp.attribute);
        addEdge({ from: p, to: n.id, ...tag, inferred: true });
        ruleInputs.push({ call: inp.call, span: inp.span, port: p });
      } else if (inp.source) {
        const p = accountInput({ sourceName: inp.source, attributeName: inp.attribute });
        if (p) addEdge({ from: p, to: n.id, ...tag, inferred: true });
        ruleInputs.push({ call: inp.call, span: inp.span, port: p });
      } else if (n.lane === "identityLogic") {
        // `link` = le compte de la source autoritaire du profil qui appelle la règle.
        let first: Port | null = null;
        for (const pid of profileIds) {
          const sid = authoritativeOf.get(pid);
          if (!sid) continue;
          const p = accountInput({ sourceId: sid, attributeName: inp.attribute });
          if (p) addEdge({ from: p, to: n.id, profileIds: [pid], inferred: true });
          first = first ?? p;
        }
        ruleInputs.push({ call: inp.call, span: inp.span, port: first });
      } else {
        ruleInputs.push({ call: inp.call, span: inp.span, port: null });
      }
    }
    n.logic.ruleInputs = ruleInputs;
    n.logic.ruleDynamicCalls = analysis.dynamicCalls;
    n.logic.ruleReturnedValues = analysis.returnedValues;
    if (analysis.dynamicCalls.length) addCheck("RULE_DYNAMIC_INPUTS", [port(n.id)], { rule: n.title, count: String(analysis.dynamicCalls.length) });
  }

  /* 4. Nœud des attributs d'identité : catalogue non système + tout ce qui est utilisé */
  const allEdges = [...edges.values()];
  const used = new Set(allEdges.flatMap((e) => [e.from, e.to]));
  const idRows = [...identityRows.values()].filter((r) => !r.system || used.has(port(IDENTITY_NODE, r.name)));
  idRows.sort((x, y) => x.name.localeCompare(y.name));
  nodes.set(IDENTITY_NODE, {
    id: IDENTITY_NODE,
    kind: "identity",
    lane: "identity",
    // Titre et sous-titre rendus par le client (langue de l'utilisateur).
    title: "identity",
    rows: idRows,
  });

  /* 5. Contrôles */
  const mapped = new Set(allEdges.filter((e) => e.profileIds?.length).map((e) => e.to));
  const provisioned = new Set(allEdges.filter((e) => e.mechanisms?.length).map((e) => e.from));
  for (const r of idRows) {
    const p = port(IDENTITY_NODE, r.name);
    if (r.unknown) addCheck("UNKNOWN_IDENTITY_ATTRIBUTE", [p], { attribute: r.name });
    if (!r.system && !mapped.has(p)) addCheck("UNMAPPED_ATTRIBUTE", [p], { attribute: r.name });
    else if (mapped.has(p) && !provisioned.has(p) && !reachesTarget(p, allEdges)) addCheck("NEVER_PROVISIONED", [p], { attribute: r.name });
  }
  for (const n of nodes.values()) {
    if (n.kind !== "target") continue;
    const src = nodes.get(`src:${n.sourceId}`);
    if (!src) continue;
    for (const r of n.rows!) {
      const sr = src.rows!.find((x) => x.name === r.name);
      if (!sr) continue;
      r.roundTrip = port(src.id, sr.name);
      sr.roundTrip = port(n.id, r.name);
      addCheck("ROUND_TRIP", [port(n.id, r.name), port(src.id, sr.name)], { source: n.title, attribute: r.name });
    }
  }

  /* Ordre stable : sources autoritaires d'abord, puis par nom ; lignes par nom */
  const ordered = [...nodes.values()].sort((x, y) => {
    const lanes: Lane[] = ["sources", "identityLogic", "identity", "provisioningLogic", "targets"];
    const dl = lanes.indexOf(x.lane) - lanes.indexOf(y.lane);
    if (dl) return dl;
    const ax = x.kind === "source" && sources.get(x.sourceId ?? "")?.authoritative ? 0 : 1;
    const ay = y.kind === "source" && sources.get(y.sourceId ?? "")?.authoritative ? 0 : 1;
    return ax - ay || x.title.localeCompare(y.title);
  });
  for (const n of ordered) if (n.kind !== "identity") n.rows?.sort((x, y) => x.name.localeCompare(y.name));

  const logic = ordered.filter((n) => n.logic);
  return {
    nodes: ordered,
    edges: allEdges,
    profiles: profiles.sort((x, y) => (y.priority ?? 0) - (x.priority ?? 0) || x.name.localeCompare(y.name)),
    checks,
    stats: {
      sources: ordered.filter((n) => n.kind === "source").length,
      targets: ordered.filter((n) => n.kind === "target").length,
      identityAttributes: idRows.length,
      profiles: profiles.length,
      // Définitions distinctes : un transform nommé a un nœud par usage, il ne compte qu'une fois.
      transforms: new Set(logic.filter((n) => n.kind === "transform").map((n) => (n.logic!.named ? `named:${n.title}` : n.id))).size,
      rules: new Set(logic.filter((n) => n.kind === "rule").map((n) => n.title)).size,
      edges: allEdges.length,
    },
  };
}

/** Un attribut d'identité atteint-il une cible, directement ou via un nœud de logique ? */
function reachesTarget(p: Port, edges: ModelEdge[]): boolean {
  const seen = new Set([p]);
  const stack = [p];
  while (stack.length) {
    const x = stack.pop()!;
    for (const e of edges) {
      if (e.from !== x || seen.has(e.to)) continue;
      if (e.mechanisms?.length) return true;
      if (e.to.startsWith(`${IDENTITY_NODE}|`)) continue; // ne traverse pas vers un autre attribut d'identité
      seen.add(e.to);
      stack.push(e.to);
    }
  }
  return false;
}

/* ───────────────────────────── Lignage (partagé avec le client) ───────────────────────────── */

/** Ports amont et aval d'un port, en suivant les liens (filtrables). */
export function lineage(model: Pick<IdentityModel, "edges">, from: Port, keep: (e: ModelEdge) => boolean = () => true) {
  const edges = model.edges.filter(keep);
  const walk = (dir: "up" | "down") => {
    const seen = new Set<Port>([from]);
    const stack = [from];
    while (stack.length) {
      const x = stack.pop()!;
      for (const e of edges) {
        const [a, b] = dir === "up" ? [e.to, e.from] : [e.from, e.to];
        if (a === x && !seen.has(b)) {
          seen.add(b);
          stack.push(b);
        }
      }
    }
    return seen;
  };
  return { up: walk("up"), down: walk("down") };
}
