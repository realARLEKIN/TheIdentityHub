import { prisma } from "../../lib/prisma";
import { HttpError, badRequest } from "../../lib/httpError";
import { mapBounded } from "../../lib/concurrency";
import { msg } from "../../lib/i18nMessage";
import { runCapability } from "../apiCatalog/capabilityResolver.service";
import { loadEnvironnementExecutionContext, type EnvironnementExecutionContext } from "../apiCatalog/executor.service";
import { getSupervisionConcurrency } from "../appSettings.service";
import { canonicalJson, diffObjects, getAt, inventory, normalizeObject, type CompareOptions, type FieldDiff, type InventoryRow } from "./engine";
import { compareConfig, detectPlatform, getType, listTypes, MATCH_KEY, PARENT_KEY, type ComparatorTypeDto, type ParentSpec } from "./types.service";
import { COMPARATOR_PACKS } from "./packs";
import { apiLevelError, describeFailure, truncatedTotal } from "./failure";
import { Directory, namedView, needsNames } from "./references";
import { parseValues, tokenize, validateValues, type EnvValues } from "./envValues";

/**
 * Comparaison EN DIRECT de deux environnements d'une même Solution. Les objets lus (configuration,
 * pas de données personnelles) sont gardés en mémoire 30 minutes par paire d'environnements, pour
 * ouvrir une paire ou un diff sans relancer les appels ; rien n'est écrit en base.
 */

type Json = unknown;
type Row = Record<string, unknown>;
const TTL_MS = 30 * 60 * 1000;

type Warning = { message: string; i18n?: unknown };
/** `objects` : objets bruts (écriture) ; `compared` : même ordre, références nommées (comparaison). */
type SideObjects = { objects: Json[]; compared?: Json[]; calls: number; warnings: Warning[] };
const comparedOf = (s: SideObjects) => s.compared ?? s.objects;
/** Objets lus par type, chacun avec l'heure de SA lecture (un type se relit seul). */
type TypeRead = { left: SideObjects; right: SideObjects; at: number };
type Cached = { at: number; types: Map<string, TypeRead> };
const cache = new Map<string, Cached>();
const pairKey = (l: string, r: string) => `${l}|${r}`;

export class CompareCallError extends HttpError {}

async function envPair(leftId: string, rightId: string) {
  if (leftId === rightId) throw badRequest("Choisissez deux environnements différents", msg("comparator.errors.sameEnvironment"));
  const [l, r] = await Promise.all([
    prisma.environment.findUnique({ where: { id: leftId }, include: { client: true, solution: true } }),
    prisma.environment.findUnique({ where: { id: rightId }, include: { client: true, solution: true } }),
  ]);
  if (!l || !r) throw badRequest("Environnement inconnu");
  if (l.solutionId !== r.solutionId) throw badRequest("Les deux environnements doivent appartenir à la même solution", msg("comparator.errors.differentSolutions"));
  const label = (e: typeof l) => `${e.client.name} · ${e.classification} (${e.tenantName})`;
  return { left: l, right: r, solutionId: l.solutionId, labels: { left: label(l), right: label(r) } };
}

const asRows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : v && typeof v === "object" ? [v as Row] : []);
const rawOf = (r: Row): Json => (r.raw && typeof r.raw === "object" ? r.raw : r);

async function runOrThrow(envId: string, key: string, inputs: Row, ctx: EnvironnementExecutionContext) {
  const outcome = await runCapability(envId, key, inputs, ctx);
  if (!outcome.covered) throw new CompareCallError(409, `Capability ${key} non implémentée`, msg("comparator.errors.missingCall", { key: key }));
  if (outcome.confirmationRequired) throw new CompareCallError(409, `Confirmation requise pour ${key}`, msg("comparator.errors.confirmation", { key: key }));
  const r = outcome.result;
  // Échec HTTP, ou erreur métier renvoyée en 200 (Saviynt : errorCode ≠ "0") : jamais lue comme une liste vide.
  if (r.status !== "ok" || apiLevelError(r.rawBody)) {
    const { status, detail } = describeFailure(r);
    throw new CompareCallError(502, `Échec de ${key} (${status}${detail ? ` — ${detail}` : ""})`, msg("comparator.errors.callFailed", { key: key, status, detail: detail ? ` — ${detail}` : "" }));
  }
  return { extracted: r.extracted, rawBody: r.rawBody };
}

/** Parents d'un type rangé sous un parent : { id, name } de chacun, sur l'environnement. */
export async function listParents(envId: string, p: ParentSpec, ctx?: EnvironnementExecutionContext): Promise<{ id: string; name: string }[]> {
  const c = ctx ?? (await loadEnvironnementExecutionContext(envId));
  return asRows((await runOrThrow(envId, p.listCapability, {}, c)).extracted)
    .map(rawOf)
    .map((o) => ({ id: String(getAt(o, p.idPath) ?? ""), name: String(getAt(o, p.matchPath) ?? getAt(o, p.idPath) ?? "") }))
    .filter((x) => x.id);
}

/** Marque un objet de son parent : `__parent` { id, name } et `__match` « parent › nom ». */
export const underParent = (o: Json, t: ComparatorTypeDto, parent: { id: string; name: string }): Json => ({
  ...(o as Row),
  [PARENT_KEY]: parent,
  [MATCH_KEY]: `${parent.name} › ${String(getAt(o, t.matchPath) ?? getAt(o, t.idPath) ?? "")}`,
});

/** Liste du type : d'un appel, ou parent par parent quand le type est rangé sous un parent. */
async function listRows(envId: string, t: ComparatorTypeDto, ctx: EnvironnementExecutionContext, concurrency: number) {
  if (!t.parent) {
    const listed = await runOrThrow(envId, t.listCapability, {}, ctx);
    const rows = asRows(listed.extracted);
    return { rows, list: rows.map(rawOf), calls: 1, truncated: truncatedTotal(listed.rawBody, rows.length) };
  }
  const p = t.parent;
  const parents = await listParents(envId, p, ctx);
  const rows: Row[] = [];
  const list: Json[] = [];
  await mapBounded(parents, concurrency, async (parent) => {
    const r = asRows((await runOrThrow(envId, t.listCapability, { [p.param]: parent.id }, ctx)).extracted);
    rows.push(...r);
    list.push(...r.map((x) => underParent(rawOf(x), t, parent)));
  });
  return { rows, list, calls: 1 + parents.length, truncated: null };
}

/** Objets lus, plus leur vue comparée quand le type a des références à nommer. */
async function fetchObjects(envId: string, t: ComparatorTypeDto, ctx: EnvironnementExecutionContext, concurrency: number): Promise<SideObjects> {
  const side = await fetchRawObjects(envId, t, ctx, concurrency);
  const spec = t.referenceLookup;
  let compared: Json[] | undefined;
  if (spec && side.objects.some((o) => needsNames(o, spec))) {
    // En parallèle comme la lecture des détails : le Directory partage les recherches en cours.
    const dir = new Directory(spec);
    const vues: Json[] = [...side.objects];
    await mapBounded(side.objects, concurrency, async (o, i) => {
      if (needsNames(o, spec)) vues[i] = await namedView(o, spec, envId, dir);
    });
    compared = vues;
  }
  // Valeurs propres à l'environnement (hôte d'API de DEV / de PROD…) : remplacées par `{{nom}}`.
  const values = await loadEnvValues(envId);
  if (Object.keys(values).length) compared = (compared ?? side.objects).map((o) => tokenize(o, values));
  return compared ? { ...side, compared } : side;
}

/* ─── Valeurs propres à chaque environnement ─── */

export async function loadEnvValues(envId: string): Promise<EnvValues> {
  const e = await prisma.environment.findUnique({ where: { id: envId }, select: { comparatorValues: true } });
  return parseValues(e?.comparatorValues);
}

export async function getEnvValues(ids: string[]): Promise<Record<string, EnvValues>> {
  const rows = await prisma.environment.findMany({ where: { id: { in: ids } }, select: { id: true, comparatorValues: true } });
  return Object.fromEntries(rows.map((r) => [r.id, parseValues(r.comparatorValues)]));
}

export async function saveEnvValues(envId: string, raw: Record<string, string>): Promise<EnvValues> {
  const values = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.trim(), v.trim()]).filter(([k, v]) => k && v));
  const error = validateValues(values);
  if (error) throw badRequest(error, msg("comparator.errors.invalidValues", { reason: error }));
  const e = await prisma.environment.findUnique({ where: { id: envId }, select: { id: true } });
  if (!e) throw badRequest("Environnement inconnu");
  await prisma.environment.update({ where: { id: envId }, data: { comparatorValues: JSON.stringify(values) } });
  // Les vues comparées de cet environnement ne valent plus : la prochaine lecture les refait.
  for (const k of [...cache.keys()]) if (k.split("|").includes(envId)) cache.delete(k);
  return values;
}

/** Objets complets d'un type sur un environnement (liste, puis détail objet par objet si le type en a un). */
async function fetchRawObjects(envId: string, t: ComparatorTypeDto, ctx: EnvironnementExecutionContext, concurrency: number): Promise<SideObjects> {
  const { rows, list, calls: listCalls, truncated: total } = await listRows(envId, t, ctx, concurrency);
  const warnings: Warning[] = [];
  if (total !== null) warnings.push({ message: `${rows.length}/${total}`, i18n: msg("comparator.warnings.truncated", { read: rows.length, total }) });
  let calls = listCalls;
  if (!t.detailCapability) return { objects: list, calls, warnings };
  const detailed: Json[] = new Array(list.length);
  const failures: unknown[] = [];
  await mapBounded(list, concurrency, async (o, i) => {
    // Le nom/l'id viennent de l'objet brut, ou à défaut du champ que la capability en a tiré
    // (la liste Saviynt dit CONNECTIONNAME là où le détail attend connectionname).
    const field = (p: string) => getAt(o, p) ?? rows[i][p.split(".")[0]];
    const id = field(t.idPath);
    const name = field(t.matchPath);
    try {
      const parentId = t.parent ? { [t.parent.param]: String(getAt(o, `${PARENT_KEY}.id`) ?? "") } : {};
      const d = asRows((await runOrThrow(envId, t.detailCapability!, { id: String(id ?? name ?? ""), name: String(name ?? id ?? ""), ...parentId }, ctx)).extracted)[0];
      detailed[i] = d ? { ...(o as Row), ...(rawOf(d) as Row) } : o;
    } catch (err) {
      failures.push(err);
      detailed[i] = o; // un détail illisible : l'objet reste comparable sur ce que la liste donne
    }
    calls++;
  });
  // Tous les détails en échec : c'est l'appel de détail qui est en cause, on le dit plutôt que de comparer des listes nues.
  if (list.length > 0 && failures.length === list.length) throw failures[0];
  if (failures.length) {
    const first = failures[0];
    warnings.push({
      message: `${failures.length}/${list.length}`,
      i18n: msg("comparator.warnings.detailFailed", { count: failures.length, total: list.length, reason: first instanceof Error ? first.message : String(first) }),
    });
  }
  return { objects: detailed, calls, warnings };
}

export type InventoryType = {
  typeId: string;
  key: string;
  label: string;
  writeStatus: string;
  writeEnabled: boolean;
  counts: { same: number; diff: number; onlyLeft: number; onlyRight: number };
  rows: InventoryRow[];
  /** Heure de lecture des objets de ce type (ISO). */
  readAt?: string;
  error?: { message: string; i18n?: unknown };
  /** Lecture partielle (liste tronquée, détails illisibles), côté gauche ou droit. */
  warnings?: { side: "left" | "right"; message: string; i18n?: unknown }[];
  /** Annoncé au départ d'un suivi au fil de l'eau, pas encore lu. */
  pending?: boolean;
};

export async function runInventory(
  leftId: string,
  rightId: string,
  opts: CompareOptions,
  pairs: Record<string, Record<string, string>> = {},
  typeIds?: string[],
  /** Réutiliser les objets déjà lus (appariement manuel, changement d'option) au lieu de rappeler les tenants. */
  useCache = false,
  /**
   * Suivi au fil de l'eau : la liste des types d'abord, puis chaque type dès qu'il est lu et
   * comparé — l'écran montre les premiers prêts sans attendre les plus longs.
   */
  progress?: { start?: (environments: { left: string; right: string }, types: InventoryType[]) => void; type?: (x: InventoryType) => void }
) {
  const started = Date.now();
  const pair = await envPair(leftId, rightId);
  const types = (await listTypes(pair.solutionId)).filter((t) => !typeIds?.length || typeIds.includes(t.id));
  if (!types.length) throw badRequest("Aucun type d'objet pour cette solution", msg("comparator.errors.noTypes"));
  // Type d'une autre plateforme (pack posé par erreur) : on n'appelle pas le tenant pour rien, on le dit.
  const platform = await detectPlatform(pair.solutionId);
  const foreign = (t: ComparatorTypeDto) => Boolean(platform && t.pack && t.pack !== platform);
  const [lctx, rctx] = await Promise.all([loadEnvironnementExecutionContext(leftId), loadEnvironnementExecutionContext(rightId)]);
  const concurrency = await getSupervisionConcurrency();
  const previous = cache.get(pairKey(leftId, rightId));
  const entry: Cached = { at: Date.now(), types: previous?.types ?? new Map() };
  // Réutilisable : un type lu il y a moins de 30 minutes (appariement manuel, changement d'option).
  const reusable = (id: string) => {
    const hit = useCache ? previous?.types.get(id) : undefined;
    return hit && Date.now() - hit.at < TTL_MS ? hit : undefined;
  };
  let calls = 0;

  const out: InventoryType[] = [];
  const counts0 = () => ({ same: 0, diff: 0, onlyLeft: 0, onlyRight: 0 });
  progress?.start?.(
    pair.labels,
    types.map((t) => ({ typeId: t.id, key: t.key, label: t.label, writeStatus: t.writeStatus, writeEnabled: t.writeEnabled, counts: counts0(), rows: [], pending: true }))
  );
  const ready = (x: InventoryType) => {
    out.push(x);
    progress?.type?.(x);
  };
  await mapBounded(types, Math.max(1, Math.min(3, concurrency)), async (t) => {
    const base = { typeId: t.id, key: t.key, label: t.label, writeStatus: t.writeStatus, writeEnabled: t.writeEnabled };
    if (foreign(t)) {
      ready({
        ...base,
        counts: { same: 0, diff: 0, onlyLeft: 0, onlyRight: 0 },
        rows: [],
        error: {
          message: `${t.label} : type du pack ${COMPARATOR_PACKS[t.pack!].label}, pas de cette plateforme`,
          i18n: msg("comparator.errors.foreignType", { type: t.label, pack: COMPARATOR_PACKS[t.pack!].label, platform: COMPARATOR_PACKS[platform!].label }),
        },
      });
      return;
    }
    try {
      const cached = reusable(t.id);
      const [left, right] = cached ? [cached.left, cached.right] : await Promise.all([fetchObjects(leftId, t, lctx, concurrency), fetchObjects(rightId, t, rctx, concurrency)]);
      if (!cached) calls += left.calls + right.calls;
      const at = cached?.at ?? Date.now();
      entry.types.set(t.id, { left, right, at });
      const rows = inventory(comparedOf(left), comparedOf(right), compareConfig(t), opts, pairs[t.id] ?? {});
      const counts = { same: 0, diff: 0, onlyLeft: 0, onlyRight: 0 };
      for (const r of rows) counts[r.status]++;
      const warnings = [...left.warnings.map((w) => ({ side: "left" as const, ...w })), ...right.warnings.map((w) => ({ side: "right" as const, ...w }))];
      ready({ ...base, counts, rows, readAt: new Date(at).toISOString(), ...(warnings.length ? { warnings } : {}) });
    } catch (err) {
      ready({
        ...base,
        counts: { same: 0, diff: 0, onlyLeft: 0, onlyRight: 0 },
        rows: [],
        error: { message: err instanceof Error ? err.message : String(err), i18n: err instanceof HttpError ? err.i18n : undefined },
      });
    }
  });
  cache.set(pairKey(leftId, rightId), entry);
  const order = new Map(types.map((t, i) => [t.id, i]));
  out.sort((a, b) => (order.get(a.typeId) ?? 0) - (order.get(b.typeId) ?? 0));
  // Heure affichée : la lecture la plus ancienne parmi les types montrés.
  const oldest = Math.min(...out.map((x) => (x.readAt ? Date.parse(x.readAt) : entry.at)), entry.at);
  return { environments: pair.labels, types: out, calls, durationMs: Date.now() - started, comparedAt: new Date(oldest).toISOString() };
}

/** Objets d'un type des deux côtés : depuis la dernière comparaison, sinon relus. */
async function typeObjects(leftId: string, rightId: string, t: ComparatorTypeDto, refresh = false) {
  const hit = cache.get(pairKey(leftId, rightId));
  const known = hit?.types.get(t.id);
  const fresh = known && Date.now() - known.at < TTL_MS ? known : undefined;
  if (fresh && !refresh) return fresh;
  const [lctx, rctx] = await Promise.all([loadEnvironnementExecutionContext(leftId), loadEnvironnementExecutionContext(rightId)]);
  const concurrency = await getSupervisionConcurrency();
  const [left, right] = await Promise.all([fetchObjects(leftId, t, lctx, concurrency), fetchObjects(rightId, t, rctx, concurrency)]);
  const entry = hit ?? { at: Date.now(), types: new Map() };
  entry.types.set(t.id, { left, right, at: Date.now() });
  cache.set(pairKey(leftId, rightId), entry);
  return { left, right };
}

/** Oublie un objet écrit : la prochaine lecture le relira. */
export function invalidate(leftId: string, rightId: string, typeId: string) {
  cache.get(pairKey(leftId, rightId))?.types.delete(typeId);
}

/** Nom affiché et apparié : « parent › nom » sous un parent, sinon le nom. */
const shownName = (o: Json, t: ComparatorTypeDto) => String(getAt(o, compareConfig(t).matchPath) ?? getAt(o, t.idPath) ?? "");
const findIndex = (objs: Json[], t: ComparatorTypeDto, ref: string) => {
  const i = objs.findIndex((o) => String(getAt(o, t.idPath) ?? "") === ref);
  return i >= 0 ? i : objs.findIndex((o) => shownName(o, t) === ref);
};
const find = (objs: Json[], t: ComparatorTypeDto, ref: string): Json | undefined => {
  const i = findIndex(objs, t, ref);
  return i >= 0 ? objs[i] : undefined;
};
/** Objet brut désigné comme dans la vue comparée (où un nom peut porter `{{valeur}}`). */
const findRaw = (side: SideObjects, t: ComparatorTypeDto, ref: string): Json | undefined => {
  const i = findIndex(comparedOf(side), t, ref);
  return i >= 0 ? side.objects[i] : find(side.objects, t, ref);
};

export async function objectNames(leftId: string, rightId: string, typeId: string) {
  await envPair(leftId, rightId);
  const t = await getType(typeId);
  const { left: l, right: r } = await typeObjects(leftId, rightId, t);
  const left = { objects: comparedOf(l) };
  const right = { objects: comparedOf(r) };
  const names = (objs: Json[]) =>
    objs.map((o) => ({ id: String(getAt(o, t.idPath) ?? getAt(o, t.matchPath) ?? ""), name: shownName(o, t) })).sort((a, b) => a.name.localeCompare(b.name));
  return { left: names(left.objects), right: names(right.objects) };
}

export type ObjectDiff = {
  type: { id: string; label: string; writeStatus: string; writeEnabled: boolean; updateMode: string; canCreate: boolean; canUpdate: boolean; canDelete: boolean; protectedPaths: string[]; note: string | null };
  left: { id: string; name: string } | null;
  right: { id: string; name: string } | null;
  fields: FieldDiff[];
  ignoredCount: number;
  leftText: string;
  rightText: string;
};

/** Deux objets (n'importe lesquels, même de noms différents) comparés champ par champ. */
export async function objectDiff(leftId: string, rightId: string, typeId: string, leftRef: string | null, rightRef: string | null, opts: CompareOptions & { showIgnored?: boolean }, refresh = false): Promise<ObjectDiff> {
  await envPair(leftId, rightId);
  const t = await getType(typeId);
  const { left, right } = await typeObjects(leftId, rightId, t, refresh);
  const lo = leftRef ? find(comparedOf(left), t, leftRef) : undefined;
  const ro = rightRef ? find(comparedOf(right), t, rightRef) : undefined;
  if (leftRef && !lo) throw badRequest("Objet introuvable à gauche", msg("comparator.errors.objectNotFound", { name: leftRef }));
  if (rightRef && !ro) throw badRequest("Objet introuvable à droite", msg("comparator.errors.objectNotFound", { name: rightRef }));
  const cfg = compareConfig(t);
  // « Montrer les champs ignorés » : même comparaison, sans liste d'ignorés ni résolution (les secrets restent masqués).
  const loose = { ...cfg, ignore: [], resolve: [], idPath: "__none__" };
  const nl = lo !== undefined ? normalizeObject(lo, opts.showIgnored ? loose : cfg) : {};
  const nr = ro !== undefined ? normalizeObject(ro, opts.showIgnored ? loose : cfg) : {};
  const fields = diffObjects(nl, nr, opts, cfg.listKey);
  const all = lo !== undefined && ro !== undefined ? diffObjects(normalizeObject(lo, loose), normalizeObject(ro, loose), opts, cfg.listKey).length : 0;
  const ref = (o: Json | undefined) => (o === undefined ? null : { id: String(getAt(o, t.idPath) ?? ""), name: shownName(o, t) });
  return {
    type: {
      id: t.id,
      label: t.label,
      writeStatus: t.writeStatus,
      writeEnabled: t.writeEnabled,
      updateMode: t.updateMode,
      canCreate: Boolean(t.createCapability),
      canUpdate: Boolean(t.updateCapability),
      canDelete: Boolean(t.deleteCapability),
      protectedPaths: t.protectedPaths,
      note: t.note,
    },
    left: ref(lo),
    right: ref(ro),
    fields,
    ignoredCount: opts.showIgnored ? 0 : Math.max(0, all - fields.length),
    leftText: lo !== undefined ? canonicalJson(nl) : "",
    rightText: ro !== undefined ? canonicalJson(nr) : "",
  };
}

/** Objets bruts (non normalisés) pour l'alignement. */
export async function rawPair(leftId: string, rightId: string, t: ComparatorTypeDto, leftRef: string | null, rightRef: string | null) {
  const { left, right } = await typeObjects(leftId, rightId, t);
  return { lo: leftRef ? findRaw(left, t, leftRef) : undefined, ro: rightRef ? findRaw(right, t, rightRef) : undefined };
}

export { envPair };
