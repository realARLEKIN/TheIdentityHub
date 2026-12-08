import { apiLevelError, describeFailure } from "./failure";
import { AlignError, getAt } from "./engine";

/**
 * Références d'un objet à d'autres objets du tenant (propriétaire, source, entitlements, access
 * profiles, workflow d'un launcher…). Leurs ids sont propres à chaque tenant : avant d'écrire sur la
 * cible, chaque référence copiée depuis la source est rebranchée sur l'objet de MÊME NOM de la cible.
 *
 * Deux formes :
 *   - un objet référence `{ type, id, name? }` dont le `type` est une sorte connue (IDENTITY, SOURCE…),
 *     à toute profondeur ; sans nom, le nom est lu sur la source à partir de l'id ;
 *   - une clé portant un id ou une liste d'ids (`accessProfileIds`, `sourceIds`…), avec
 *     éventuellement une clé voisine qui donne le nom (`sourceId` / `sourceName`).
 *
 * Une référence introuvable sur la cible arrête l'écriture, avec la liste de ce qui manque.
 */

type Json = unknown;
type Row = Record<string, unknown>;

/**
 * Comment trouver les objets d'une sorte : `list` (liste complète, lignes { id, name }) ou, pour les
 * sortes trop nombreuses pour être listées (identités, entitlements), `find` (paramètre `name`) et
 * `get` (paramètre `id`). `sourceName` dans les lignes départage des homonymes (entitlements).
 */
export type RefKind = { label: string; list?: string; find?: string; get?: string };
export type ReferenceSpec = {
  kinds: Record<string, RefKind>;
  keys: { key: string; kind: string; nameKey?: string }[];
};

type Hit = { id: string; name: string; sourceName?: string };
type Env = { id: string; label: "source" | "target" };

const isObj = (v: unknown): v is Row => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** Un objet référence d'une sorte connue. */
export const isReference = (v: unknown, spec: ReferenceSpec): v is Row =>
  isObj(v) && typeof v.type === "string" && Boolean(spec.kinds[v.type]) && typeof v.id === "string";

async function rows(envId: string, capability: string, inputs: Row): Promise<Hit[]> {
  // Chargé à la demande : les fonctions pures de ce module restent testables sans configuration serveur.
  const { runCapability } = await import("../apiCatalog/capabilityResolver.service");
  const outcome = await runCapability(envId, capability, inputs, undefined, { confirmed: true });
  if (!outcome.covered) throw new AlignError(`Appel ${capability} absent du catalogue : il sert à retrouver les références par leur nom`);
  if (outcome.confirmationRequired) throw new AlignError(`L'appel ${capability} demande une confirmation`);
  const r = outcome.result;
  if (r.status !== "ok" || apiLevelError(r.rawBody)) {
    const { status, detail } = describeFailure(r);
    throw new AlignError(`Échec de ${capability} (${status}${detail ? ` — ${detail}` : ""})`);
  }
  const list = Array.isArray(r.extracted) ? (r.extracted as Row[]) : isObj(r.extracted) ? [r.extracted] : [];
  return list.map((x) => ({ id: String(x.id ?? ""), name: String(x.name ?? ""), sourceName: x.sourceName === undefined || x.sourceName === null ? undefined : String(x.sourceName) })).filter((x) => x.id);
}

/** Filtre SailPoint : guillemets et antislash échappés dans une valeur entre guillemets. */
const quoted = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

/** Recherche des objets d'une sorte, avec un cache par environnement le temps d'une écriture ou d'une lecture. */
export class Directory {
  private lists = new Map<string, Promise<Hit[]>>();
  private byId = new Map<string, Promise<Hit | undefined>>();
  private byName = new Map<string, Promise<Hit[]>>();
  constructor(private spec: ReferenceSpec) {}

  private list(env: Env, kind: string): Promise<Hit[]> {
    const k = `${env.id}|${kind}`;
    if (!this.lists.has(k)) this.lists.set(k, rows(env.id, this.spec.kinds[kind].list!, {}));
    return this.lists.get(k)!;
  }

  async get(env: Env, kind: string, id: string): Promise<Hit | undefined> {
    const k = this.spec.kinds[kind];
    if (k.list) return (await this.list(env, kind)).find((h) => h.id === id);
    if (!k.get) return undefined;
    const key = `${env.id}|${kind}|${id}`;
    if (!this.byId.has(key)) this.byId.set(key, rows(env.id, k.get, { id }).then((r) => r[0]));
    return this.byId.get(key)!;
  }

  async find(env: Env, kind: string, name: string): Promise<Hit[]> {
    const k = this.spec.kinds[kind];
    if (k.list) return (await this.list(env, kind)).filter((h) => h.name === name);
    if (!k.find) return [];
    const key = `${env.id}|${kind}|${name}`;
    if (!this.byName.has(key)) this.byName.set(key, rows(env.id, k.find, { name: quoted(name) }).then((r) => r.filter((h) => h.name === name)));
    return this.byName.get(key)!;
  }
}

/**
 * Vue comparée : les ids nus (`accessProfileIds`, `sourceIds`…) et les références sans nom (workflow
 * d'un launcher) reçoivent le nom de l'objet sur CET environnement, pour que deux tenants dont les ids
 * diffèrent se comparent par les noms. L'objet brut, lui, reste intact pour l'écriture.
 */
export async function namedView(value: Json, spec: ReferenceSpec, envId: string, dir: Directory): Promise<Json> {
  const env: Env = { id: envId, label: "source" };
  const nameOf = async (kind: string, id: string) => {
    try {
      return (await dir.get(env, kind, id))?.name || undefined;
    } catch {
      return undefined; // recherche impossible : l'id reste comparé tel quel
    }
  };
  const ruleOf = (key: string | undefined) => (key === undefined ? undefined : spec.keys.find((r) => r.key === key));
  async function walk(v: Json, key: string | undefined, parent: Row | undefined): Promise<Json> {
    const rule = ruleOf(key);
    if (rule && typeof v === "string") {
      const hint = rule.nameKey && parent ? parent[rule.nameKey] : undefined;
      return typeof hint === "string" && hint ? hint : ((await nameOf(rule.kind, v)) ?? v);
    }
    if (Array.isArray(v)) {
      const out: Json[] = [];
      for (const x of v) out.push(await walk(x, rule ? key : undefined, parent));
      return out;
    }
    if (!isObj(v)) return v;
    const out: Row = {};
    for (const [k, x] of Object.entries(v)) out[k] = await walk(x, k, v);
    if (isReference(v, spec) && !(typeof v.name === "string" && v.name)) {
      const name = await nameOf(v.type as string, v.id as string);
      if (name) out.name = name;
    }
    return out;
  }
  return walk(value, undefined, undefined);
}

/** La vue comparée a-t-elle quelque chose à nommer ? (évite des appels pour rien) */
export function needsNames(value: Json, spec: ReferenceSpec): boolean {
  const keys = new Set(spec.keys.map((k) => k.key));
  const visit = (v: Json): boolean =>
    Array.isArray(v) ? v.some(visit) : isObj(v) ? (isReference(v, spec) && !v.name) || Object.entries(v).some(([k, x]) => (keys.has(k) && (typeof x === "string" || (Array.isArray(x) && x.length > 0))) || visit(x)) : false;
  return visit(value);
}

export type RemapResult = { body: Json; missing: string[] };

/**
 * Corps d'écriture dont les références pointent sur les objets de la cible. `contextKey` : clé sous
 * laquelle se trouve la valeur (pour une opération JSON Patch, la dernière clé de son chemin).
 */
export async function remapReferences(value: Json, spec: ReferenceSpec, sourceEnvId: string, targetEnvId: string, contextKey?: string, dir = new Directory(spec)): Promise<RemapResult> {
  const source: Env = { id: sourceEnvId, label: "source" };
  const target: Env = { id: targetEnvId, label: "target" };
  const missing = new Set<string>();
  const ruleOf = (key: string | undefined) => (key === undefined ? undefined : spec.keys.find((r) => r.key === key));

  /** Id de la cible pour un objet de la source (nom connu, ou lu sur la source par son id). */
  async function targetId(kind: string, id: string, knownName?: string): Promise<string | undefined> {
    const k = spec.kinds[kind];
    let name = knownName;
    let sourceName: string | undefined;
    // Le nom manque, ou il faut la source d'un entitlement pour départager des homonymes.
    if (!name || k.get) {
      const hit = await dir.get(source, kind, id).catch(() => undefined);
      name = name || hit?.name;
      sourceName = hit?.sourceName;
    }
    if (!name) {
      // Introuvable même sur la source : déjà un id de la cible (objet aligné avant), on le garde s'il y existe.
      if (await dir.get(target, kind, id).catch(() => undefined)) return id;
      missing.add(`${k.label} ${id}`);
      return undefined;
    }
    let hits = await dir.find(target, kind, name);
    if (hits.length > 1 && sourceName !== undefined) hits = hits.filter((h) => h.sourceName === sourceName);
    if (hits.length === 1) return hits[0].id;
    missing.add(hits.length ? `${k.label} “${name}” (${hits.length} on the target)` : `${k.label} “${name}”`);
    return undefined;
  }

  async function walk(v: Json, key: string | undefined, parent: Row | undefined): Promise<Json> {
    const rule = ruleOf(key);
    if (rule && typeof v === "string") {
      const nameHint = rule.nameKey && parent ? parent[rule.nameKey] : undefined;
      return (await targetId(rule.kind, v, typeof nameHint === "string" ? nameHint : undefined)) ?? v;
    }
    if (Array.isArray(v)) {
      const out: Json[] = [];
      for (const x of v) out.push(await walk(x, rule ? key : undefined, parent));
      return out;
    }
    if (!isObj(v)) return v;
    const out: Row = {};
    for (const [k, x] of Object.entries(v)) out[k] = await walk(x, k, v);
    if (isReference(v, spec)) {
      const id = await targetId(v.type as string, v.id as string, typeof v.name === "string" && v.name ? v.name : undefined);
      if (id) out.id = id;
    }
    return out;
  }

  const body = await walk(value, contextKey, undefined);
  return { body, missing: [...missing] };
}

/** Écriture JSON Patch : chaque valeur est rebranchée, avec la clé de son chemin pour les listes d'ids. */
export async function remapPatch(ops: { op: string; path: string; value?: Json }[], spec: ReferenceSpec, sourceEnvId: string, targetEnvId: string): Promise<RemapResult> {
  const dir = new Directory(spec);
  const missing: string[] = [];
  const out = [];
  for (const op of ops) {
    if (op.value === undefined) {
      out.push(op);
      continue;
    }
    // Dernière clé non numérique du chemin : `/accessProfileIds/1` → accessProfileIds.
    const key = op.path.split("/").filter((s) => s && !/^\d+$/.test(s)).pop();
    const r = await remapReferences(op.value, spec, sourceEnvId, targetEnvId, key, dir);
    missing.push(...r.missing);
    out.push({ ...op, value: r.body });
  }
  return { body: out, missing: [...new Set(missing)] };
}

/** Message d'une écriture arrêtée faute de références sur la cible. */
export const missingMessage = (missing: string[]) =>
  `Not on the target, align or create them first: ${missing.slice(0, 8).join(", ")}${missing.length > 8 ? ` (+${missing.length - 8})` : ""}`;

/**
 * Chemin de diff étendu à la référence qui le contient : `owner.name` → `owner`,
 * `entitlements[0].name` → `entitlements[0]` ; la référence part entière, puis est rebranchée.
 */
export function referencePath(source: Json, path: string, spec: ReferenceSpec): string {
  const parts = path.match(/[^.[\]]+|\[[^\]]*\]/g) ?? [path];
  let prefix = "";
  let best: string | null = null;
  for (const seg of parts) {
    prefix = seg.startsWith("[") ? `${prefix}${seg}` : prefix ? `${prefix}.${seg}` : seg;
    if (isReference(getAt(source, prefix), spec)) best = prefix;
  }
  return best ?? path;
}
