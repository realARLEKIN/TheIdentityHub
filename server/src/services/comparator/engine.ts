/**
 * Moteur du comparateur d'environnements — fonctions PURES (aucun réseau, aucune base).
 *
 * Un « type d'objet » (sources, transforms, connexions…) dit comment lire ses objets et comment
 * les comparer. Le moteur :
 *   1. normalise un objet : champs ignorés retirés, ids remplacés par les noms qu'ils désignent,
 *      secrets masqués ; l'ordre des clés ne compte jamais ;
 *   2. l'aplatit en chemins (`connectorAttributes.pageSize`, `schedules[0].cron`, ou
 *      `values[name=foo].x` quand l'ordre des listes est ignoré) ;
 *   3. compare deux objets champ par champ ; un texte multiligne (un script) est comparé ligne à
 *      ligne, sans tenir compte de l'indentation ni des espaces de fin ;
 *   4. apparie deux listes d'objets : même nom, puis nom approché, puis suggestion « renommé ? » ;
 *   5. construit le corps d'une écriture : opérations JSON Patch, objet complet ou champs modifiés.
 */

type Json = unknown;
type Row = Record<string, unknown>;

export type CompareConfig = {
  /** Chemin du nom servant à apparier (souvent `name`). */
  matchPath: string;
  /** Chemin de l'identifiant technique (propre à chaque tenant). */
  idPath: string;
  /** Champs ignorés : chemins depuis la racine ; `**.clé` = cette clé à toute profondeur. */
  ignore: string[];
  /** Ids remplacés par le nom voisin : l'id est ignoré dès que le nom est présent. */
  resolve: { id: string; name: string }[];
  /** Secrets : jamais montrés ni copiés (en plus des clés reconnues : password, secret, token…). */
  secrets: string[];
  /** Champ qui identifie un élément de liste quand l'ordre des listes est ignoré. */
  listKey: string;
};

export type CompareOptions = { ignoreFormatting: boolean; ignoreListOrder: boolean };
export const DEFAULT_OPTIONS: CompareOptions = { ignoreFormatting: true, ignoreListOrder: false };

const SECRET_KEY = /pass(word)?$|passwd|secret|token|private_?key|credential/i;
export const MASK = "••••••";

const isObj = (v: unknown): v is Row => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/* ─── Chemins ─── */

export type Segment = { key: string } | { index: number } | { match: string; value: string };

export function parsePath(path: string): Segment[] {
  const segs: Segment[] = [];
  for (const m of path.matchAll(/([^.[\]]+)|\[(\d+)\]|\[([^=\]]+)=([^\]]*)\]/g)) {
    if (m[1] !== undefined) segs.push({ key: m[1] });
    else if (m[2] !== undefined) segs.push({ index: Number(m[2]) });
    else segs.push({ match: m[3], value: m[4] });
  }
  return segs;
}

export function getAt(obj: Json, path: string): Json {
  let cur: Json = obj;
  for (const s of parsePath(path)) {
    if (cur === null || cur === undefined) return undefined;
    if ("key" in s) cur = isObj(cur) ? cur[s.key] : undefined;
    else if ("index" in s) cur = Array.isArray(cur) ? cur[s.index] : undefined;
    else cur = Array.isArray(cur) ? cur.find((it) => isObj(it) && String(it[s.match]) === s.value) : undefined;
  }
  return cur;
}

function deleteAt(obj: Json, segs: Segment[]): void {
  if (!segs.length) return;
  let cur: Json = obj;
  for (const s of segs.slice(0, -1)) {
    if ("key" in s) cur = isObj(cur) ? cur[s.key] : undefined;
    else if ("index" in s) cur = Array.isArray(cur) ? cur[s.index] : undefined;
    else cur = Array.isArray(cur) ? cur.find((it) => isObj(it) && String(it[s.match]) === s.value) : undefined;
    if (cur === undefined || cur === null) return;
  }
  const last = segs[segs.length - 1];
  if ("key" in last && isObj(cur)) delete cur[last.key];
}

function setAt(obj: Json, path: string, value: Json): void {
  const segs = parsePath(path);
  const last = segs[segs.length - 1];
  const parent = segs.length > 1 ? getAt(obj, path.slice(0, path.length - ("key" in last ? last.key.length + 1 : 0))) : obj;
  if ("key" in last && isObj(parent)) parent[last.key] = value;
}

/**
 * Retire un chemin ignoré : `**.clé` à toute profondeur, `liste[].clé` dans chaque élément d'une
 * liste (ex. `entitlements[].description`), sinon le chemin exact.
 */
function deleteIgnored(obj: Json, p: string): void {
  if (p.startsWith("**.")) return deleteEverywhere(obj, p.slice(3));
  const each = p.indexOf("[]");
  if (each < 0) return deleteAt(obj, parsePath(p));
  const list = getAt(obj, p.slice(0, each));
  const rest = p.slice(each + 2).replace(/^\./, "");
  if (Array.isArray(list) && rest) for (const item of list) deleteIgnored(item, rest);
}

/** Supprime une clé à toute profondeur (`**.clé`). */
function deleteEverywhere(obj: Json, key: string): void {
  if (Array.isArray(obj)) obj.forEach((x) => deleteEverywhere(x, key));
  else if (isObj(obj)) {
    delete obj[key];
    Object.values(obj).forEach((x) => deleteEverywhere(x, key));
  }
}

/** `**.sourceId` → `**.sourceName` : à toute profondeur, l'id disparaît quand son nom voisin est là. */
function resolveEverywhere(obj: Json, idKey: string, nameKey: string): void {
  if (Array.isArray(obj)) obj.forEach((x) => resolveEverywhere(x, idKey, nameKey));
  else if (isObj(obj)) {
    if (obj[nameKey] !== undefined) delete obj[idKey];
    Object.values(obj).forEach((x) => resolveEverywhere(x, idKey, nameKey));
  }
}

function maskSecrets(obj: Json, extra: Set<string>, prefix = ""): Json {
  if (Array.isArray(obj)) return obj.map((x, i) => maskSecrets(x, extra, `${prefix}[${i}]`));
  if (!isObj(obj)) return obj;
  const out: Row = {};
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${k}` : k;
    out[k] = (SECRET_KEY.test(k) || extra.has(p)) && v !== null && v !== "" && typeof v !== "object" ? MASK : maskSecrets(v, extra, p);
  }
  return out;
}

/** Chemins de secrets d'un objet (pour ne jamais les écrire). */
export function secretPaths(obj: Json, cfg: CompareConfig): string[] {
  const out: string[] = [];
  const walk = (v: Json, prefix: string) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${prefix}[${i}]`));
    else if (isObj(v))
      for (const [k, x] of Object.entries(v)) {
        const p = prefix ? `${prefix}.${k}` : k;
        if (SECRET_KEY.test(k) || cfg.secrets.includes(p)) out.push(p);
        else walk(x, p);
      }
  };
  walk(obj, "");
  return out;
}

/* ─── Normalisation ─── */

/** Objet tel qu'il est comparé : sans champs ignorés, ids remplacés par les noms, secrets masqués. */
export function normalizeObject(obj: Json, cfg: CompareConfig): Json {
  const copy = JSON.parse(JSON.stringify(obj ?? null)) as Json;
  for (const r of cfg.resolve) {
    if (r.id.startsWith("**.")) resolveEverywhere(copy, r.id.slice(3), r.name.replace(/^\*\*\./, ""));
    else if (getAt(copy, r.name) !== undefined) deleteAt(copy, parsePath(r.id));
  }
  for (const p of [cfg.idPath, ...cfg.ignore]) deleteIgnored(copy, p);
  return maskSecrets(copy, new Set(cfg.secrets));
}

/**
 * Texte comparable, façon `git diff -b` : indentation, espaces de fin et suites d'espaces ou de
 * tabulations ne comptent pas, pas plus que les lignes vides répétées. Un texte qui est un JSON
 * (objet ou tableau, ex. ConnectionJSON Saviynt) est comparé en JSON canonique : la mise en forme
 * et l'ordre des clés n'y comptent pas.
 */
export function normalizeText(s: string, ignoreFormatting: boolean): string {
  if (!ignoreFormatting) return s;
  const t = s.trim();
  if ((t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"))) {
    try {
      return canonicalJson(JSON.parse(t) as Json);
    } catch {
      /* pas du JSON : comparé comme texte */
    }
  }
  if (!/\r?\n/.test(s)) return t.replace(/[ \t]+/g, " ");
  return s
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim().replace(/[ \t]+/g, " "))
    .filter((l, i, a) => l !== "" || (i > 0 && a[i - 1] !== ""))
    .join("\n")
    .trim();
}

/** JSON trié par clé, pour un affichage côte à côte stable. */
export function canonicalJson(v: Json): string {
  const sort = (x: Json): Json => (Array.isArray(x) ? x.map(sort) : isObj(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sort(x[k])])) : x);
  return JSON.stringify(sort(v), null, 2);
}

/** Aplatit en chemins → valeur (feuilles). */
export function flatten(obj: Json, opts: CompareOptions, listKey: string, prefix = "", out = new Map<string, Json>()): Map<string, Json> {
  if (Array.isArray(obj)) {
    const keyed = opts.ignoreListOrder && obj.length > 0 && obj.every((x) => isObj(x) && x[listKey] !== undefined);
    if (opts.ignoreListOrder && !keyed && obj.every((x) => !isObj(x) && !Array.isArray(x))) {
      // Liste de valeurs simples, ordre ignoré : comparée comme un ensemble.
      out.set(prefix, [...obj].map((x) => JSON.stringify(x)).sort().join(","));
      return out;
    }
    if (!obj.length) out.set(prefix, "[]");
    obj.forEach((x, i) => flatten(x, opts, listKey, keyed ? `${prefix}[${listKey}=${String((x as Row)[listKey])}]` : `${prefix}[${i}]`, out));
    return out;
  }
  if (isObj(obj)) {
    const keys = Object.keys(obj);
    if (!keys.length && prefix) out.set(prefix, "{}");
    for (const k of keys) flatten(obj[k], opts, listKey, prefix ? `${prefix}.${k}` : k, out);
    return out;
  }
  out.set(prefix, obj);
  return out;
}

const same = (a: Json, b: Json, opts: CompareOptions) => {
  if (typeof a === "string" && typeof b === "string") return normalizeText(a, opts.ignoreFormatting) === normalizeText(b, opts.ignoreFormatting);
  return JSON.stringify(a) === JSON.stringify(b);
};

export type FieldDiff = { path: string; left: Json; right: Json; kind: "changed" | "onlyLeft" | "onlyRight" };

/** Différences champ par champ de deux objets DÉJÀ normalisés. */
export function diffObjects(left: Json, right: Json, opts: CompareOptions, listKey: string): FieldDiff[] {
  const l = flatten(left, opts, listKey);
  const r = flatten(right, opts, listKey);
  const out: FieldDiff[] = [];
  for (const [p, v] of l) {
    if (!r.has(p)) out.push({ path: p, left: v, right: undefined, kind: "onlyLeft" });
    else if (!same(v, r.get(p), opts)) out.push({ path: p, left: v, right: r.get(p), kind: "changed" });
  }
  for (const [p, v] of r) if (!l.has(p)) out.push({ path: p, left: undefined, right: v, kind: "onlyRight" });
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/* ─── Appariement ─── */

export const looseName = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[\s_\-.]+/g, " ")
    .trim();

function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  if (!m || !n) return 0;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}

export type InventoryStatus = "same" | "diff" | "onlyLeft" | "onlyRight";
export type InventoryRow = {
  status: InventoryStatus;
  left: { id: string; name: string } | null;
  right: { id: string; name: string } | null;
  /** Comment la paire a été faite. */
  match?: "exact" | "loose" | "manual";
  /** Chemins qui diffèrent (paire). */
  changes?: string[];
  /** Objet seul : nom approchant de l'autre côté (« renommé ? »). */
  suggestion?: string;
};

const nameOf = (o: Json, cfg: CompareConfig) => String(getAt(o, cfg.matchPath) ?? getAt(o, cfg.idPath) ?? "");
const idOf = (o: Json, cfg: CompareConfig) => String(getAt(o, cfg.idPath) ?? nameOf(o, cfg));

/** Apparie et compare deux listes d'objets bruts. `pairs` : appariements faits à la main (nom gauche → nom droite). */
export function inventory(leftObjs: Json[], rightObjs: Json[], cfg: CompareConfig, opts: CompareOptions, pairs: Record<string, string> = {}): InventoryRow[] {
  const rightByName = new Map(rightObjs.map((o) => [nameOf(o, cfg), o]));
  const rightByLoose = new Map(rightObjs.map((o) => [looseName(nameOf(o, cfg)), o]));
  const usedRight = new Set<Json>();
  const rows: InventoryRow[] = [];
  const ref = (o: Json) => ({ id: idOf(o, cfg), name: nameOf(o, cfg) });

  const unpairedLeft: Json[] = [];
  for (const l of leftObjs) {
    const n = nameOf(l, cfg);
    let r: Json | undefined;
    let how: InventoryRow["match"];
    if (pairs[n] !== undefined && rightByName.has(pairs[n])) {
      r = rightByName.get(pairs[n]);
      how = "manual";
    } else if (rightByName.has(n) && !usedRight.has(rightByName.get(n))) {
      r = rightByName.get(n);
      how = "exact";
    } else if (rightByLoose.has(looseName(n)) && !usedRight.has(rightByLoose.get(looseName(n)))) {
      r = rightByLoose.get(looseName(n));
      how = "loose";
    }
    if (r === undefined) {
      unpairedLeft.push(l);
      continue;
    }
    usedRight.add(r);
    // Le nom est déjà affiché des deux côtés : une paire « nom approché » ou faite à la main ne
    // compte pas comme différente pour son seul nom.
    const changes = diffObjects(normalizeObject(l, cfg), normalizeObject(r, cfg), opts, cfg.listKey)
      .map((d) => d.path)
      .filter((p) => p !== cfg.matchPath);
    rows.push({ status: changes.length ? "diff" : "same", left: ref(l), right: ref(r), match: how, changes });
  }
  const unpairedRight = rightObjs.filter((r) => !usedRight.has(r));
  const suggest = (name: string, pool: Json[]) => {
    let best: string | undefined;
    let score = 0.72;
    for (const o of pool) {
      const s = similarity(looseName(name), looseName(nameOf(o, cfg)));
      if (s > score) {
        score = s;
        best = nameOf(o, cfg);
      }
    }
    return best;
  };
  for (const l of unpairedLeft) rows.push({ status: "onlyLeft", left: ref(l), right: null, suggestion: suggest(nameOf(l, cfg), unpairedRight) });
  for (const r of unpairedRight) rows.push({ status: "onlyRight", left: null, right: ref(r), suggestion: suggest(nameOf(r, cfg), unpairedLeft) });
  const order: Record<InventoryStatus, number> = { diff: 0, onlyLeft: 1, onlyRight: 2, same: 3 };
  return rows.sort((a, b) => order[a.status] - order[b.status] || (a.left?.name ?? a.right!.name).localeCompare(b.left?.name ?? b.right!.name));
}

/* ─── Écriture ─── */

export type JsonPatchOp = { op: "add" | "replace" | "remove"; path: string; value?: Json };

const pointerEscape = (k: string) => k.replace(/~/g, "~0").replace(/\//g, "~1");

/** Pointeur JSON d'un chemin, dans l'objet CIBLE (un élément `[name=x]` y est cherché par sa clé). */
function pointerIn(target: Json, path: string): string | null {
  let cur: Json = target;
  const parts: string[] = [];
  for (const s of parsePath(path)) {
    if ("key" in s) {
      parts.push(pointerEscape(s.key));
      cur = isObj(cur) ? cur[s.key] : undefined;
    } else if ("index" in s) {
      parts.push(String(s.index));
      cur = Array.isArray(cur) ? cur[s.index] : undefined;
    } else {
      if (!Array.isArray(cur)) return null;
      const i = cur.findIndex((it) => isObj(it) && String(it[s.match]) === s.value);
      if (i < 0) return null;
      parts.push(String(i));
      cur = cur[i];
    }
  }
  return "/" + parts.join("/");
}

/** Premier niveau d'un chemin (`connectorAttributes` pour `connectorAttributes.pageSize`). */
export const topKey = (path: string) => {
  const s = parsePath(path)[0];
  return s && "key" in s ? s.key : path;
};

export class AlignError extends Error {}

/**
 * Opérations JSON Patch qui donnent à la cible les valeurs de la source pour ces chemins.
 * Un élément de liste absent de la cible, ou un chemin protégé, est refusé (pas de devinette).
 */
export function buildJsonPatch(source: Json, target: Json, paths: string[], protectedPaths: string[]): JsonPatchOp[] {
  const ops: JsonPatchOp[] = [];
  for (const p of paths) {
    if (protectedPaths.some((x) => p === x || p.startsWith(`${x}.`) || p.startsWith(`${x}[`))) throw new AlignError(`Champ protégé, non modifiable par l'API : ${p}`);
    const ptr = pointerIn(target, p);
    // Élément de liste apparié par clé mais absent de la cible : on remplace la liste entière.
    if (ptr === null) {
      const listPath = p.slice(0, p.indexOf("["));
      const lp = pointerIn(target, listPath);
      if (!lp) throw new AlignError(`Chemin introuvable sur la cible : ${p}`);
      if (!ops.some((o) => o.path === lp)) ops.push({ op: "replace", path: lp, value: getAt(source, listPath) });
      continue;
    }
    const value = getAt(source, p);
    const exists = getAt(target, p) !== undefined;
    if (value === undefined) {
      if (exists) ops.push({ op: "remove", path: ptr });
    } else ops.push({ op: exists ? "replace" : "add", path: ptr, value });
  }
  return ops;
}

/** Objet complet pour un PUT : la cible, avec les valeurs de la source pour ces chemins (champs autorisés seulement). */
export function buildFullObject(source: Json, target: Json, paths: string[], writable: string[] | null, cfg: Pick<CompareConfig, "secrets"> = { secrets: [] }): Row {
  const out = JSON.parse(JSON.stringify(target ?? {})) as Row;
  for (const p of paths) {
    const k = topKey(p);
    if (writable && !writable.includes(k)) throw new AlignError(`Champ non modifiable par l'API : ${k}`);
    out[k] = JSON.parse(JSON.stringify((source as Row)?.[k] ?? null));
  }
  if (writable) for (const k of Object.keys(out)) if (!writable.includes(k)) delete out[k];
  return keepTargetSecrets(out, target, cfg, "keep");
}

/** Champs modifiés seulement (API « clé + champs », ex. Saviynt) : le nom pour désigner l'objet, puis chaque champ de premier niveau. */
export function buildChangedFields(source: Json, target: Json, paths: string[], cfg: CompareConfig): Row {
  const out: Row = { [topKey(cfg.matchPath)]: getAt(target, cfg.matchPath) ?? getAt(source, cfg.matchPath) };
  for (const p of paths) out[topKey(p)] = JSON.parse(JSON.stringify((source as Row)?.[topKey(p)] ?? null));
  return keepTargetSecrets(out, target, cfg, "drop");
}

/**
 * Un champ de premier niveau copié en entier (ex. connectionattributes) peut contenir des secrets :
 * ceux de la source (souvent renvoyés masqués « ******** ») ne doivent jamais partir vers la cible.
 * `keep` (PUT d'objet complet) remet la valeur actuelle de la cible, `drop` (mise à jour partielle)
 * retire le champ pour que la cible garde le sien.
 */
function keepTargetSecrets(out: Row, target: Json, cfg: Pick<CompareConfig, "secrets">, mode: "keep" | "drop"): Row {
  for (const p of secretPaths(out, { secrets: cfg.secrets } as CompareConfig)) {
    const current = getAt(target, p);
    if (mode === "keep" && current !== undefined) setAt(out, p, current);
    else deleteAt(out, parsePath(p));
  }
  return out;
}

/** Objet à créer sur la cible : la source sans id, champs ignorés ni secrets. */
export function buildCreateBody(source: Json, cfg: CompareConfig): { body: Row; missingSecrets: string[] } {
  const missingSecrets = secretPaths(source, cfg);
  const copy = JSON.parse(JSON.stringify(source ?? {})) as Row;
  // L'id technique est propre au tenant source ; quand le NOM sert d'id (Saviynt : systemname,
  // organizationname…), il reste : c'est lui qui désigne l'objet à créer.
  for (const p of [...(cfg.idPath === cfg.matchPath ? [] : [cfg.idPath]), ...cfg.ignore]) deleteIgnored(copy, p);
  for (const p of missingSecrets) deleteAt(copy, parsePath(p));
  return { body: copy, missingSecrets };
}

/**
 * Liste écrite par ajouts et retraits (Saviynt : endpoints, rôles, entitlements, propriétaires d'une
 * organisation, chacun avec `updatetype: add | remove`). `path` : clé de premier niveau lue ;
 * `writeKey` : clé écrite (par défaut la même) ; `match` : champs lus qui identifient un élément ;
 * `fields` : champ lu → champ écrit (seuls ceux-là partent ; tous, tels quels, sans cette table) ;
 * `opKey`, `add`, `remove` : la marque d'opération (par défaut `updatetype`, `add`, `remove`).
 */
export type ListDelta = {
  path: string;
  writeKey?: string;
  match: string[];
  fields?: Record<string, string>;
  opKey?: string;
  add?: string;
  remove?: string;
};

const deltaItem = (item: Json, d: ListDelta): Row => {
  if (!isObj(item)) return { [d.fields?.[d.match[0]] ?? d.match[0]]: item };
  if (!d.fields) return { ...item };
  const out: Row = {};
  for (const [from, to] of Object.entries(d.fields)) if (item[from] !== undefined && item[from] !== null) out[to] = item[from];
  return out;
};
const deltaKey = (item: Json, d: ListDelta) => (isObj(item) ? d.match.map((k) => String(item[k] ?? "")).join("\u0000") : String(item));

/**
 * Corps d'écriture dont les listes déclarées partent en ajouts et retraits. `target` null (création) :
 * toute la liste de la source, sans marque d'opération. Mise à jour : les éléments de la source absents
 * de la cible (ou différents) en ajout, ceux de la cible absents de la source en retrait ; une liste
 * déjà identique ne part pas.
 */
export function applyListDeltas(body: Row, source: Json, target: Json | null, deltas: ListDelta[]): Row {
  const out = { ...body };
  for (const d of deltas) {
    if (!(d.path in out)) continue;
    const writeKey = d.writeKey ?? d.path;
    const from = Array.isArray(getAt(source, d.path)) ? (getAt(source, d.path) as Json[]) : [];
    delete out[d.path];
    if (target === null) {
      if (from.length) out[writeKey] = from.map((x) => deltaItem(x, d));
      continue;
    }
    const opKey = d.opKey ?? "updatetype";
    const to = Array.isArray(getAt(target, d.path)) ? (getAt(target, d.path) as Json[]) : [];
    const targetByKey = new Map(to.map((x) => [deltaKey(x, d), x]));
    const sourceKeys = new Set(from.map((x) => deltaKey(x, d)));
    const ops: Row[] = [];
    for (const x of from) {
      const there = targetByKey.get(deltaKey(x, d));
      if (there === undefined || canonicalJson(deltaItem(there, d)) !== canonicalJson(deltaItem(x, d))) ops.push({ ...deltaItem(x, d), [opKey]: d.add ?? "add" });
    }
    for (const x of to) if (!sourceKeys.has(deltaKey(x, d))) ops.push({ ...deltaItem(x, d), [opKey]: d.remove ?? "remove" });
    if (ops.length) out[writeKey] = ops;
  }
  return out;
}
