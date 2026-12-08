import { apiLevelError, describeFailure } from "./failure";
import { prisma } from "../../lib/prisma";
import { HttpError, badRequest, notFound } from "../../lib/httpError";
import { msg } from "../../lib/i18nMessage";
import { resolveCapability, runCapability } from "../apiCatalog/capabilityResolver.service";
import { prepareApiRequest } from "../apiCatalog/executor.service";
import { requestToDefinition } from "../apiCatalog/serialization";
import { getConfirmMethods } from "../appSettings.service";
import { resolveRequiresConfirmation } from "../apiCatalog/validation";
import {
  AlignError,
  applyListDeltas,
  buildChangedFields,
  buildCreateBody,
  buildFullObject,
  buildJsonPatch,
  getAt,
  MASK,
  normalizeObject,
  secretPaths,
  topKey,
} from "./engine";
import { envPair, invalidate, listParents, loadEnvValues, rawPair, underParent } from "./compare.service";
import { compareConfig, getType, MATCH_KEY, PARENT_KEY, type ComparatorTypeDto } from "./types.service";
import { isReference, missingMessage, referencePath, remapPatch, remapReferences } from "./references";
import { resolveTokens, translate, type EnvValues } from "./envValues";

/**
 * Alignement : copier vers l'autre environnement des champs choisis (mise à jour) ou un objet
 * absent (création), ou y supprimer un objet que la source n'a pas (suppression), par les appels
 * d'écriture du catalogue.
 *
 * Garde-fous :
 *   - seulement les types dont l'écriture est ACTIVÉE (présélectionnée à l'installation quand le
 *     type a un appel de mise à jour, coupable type par type) ;
 *   - aperçu de la requête exacte avant l'envoi ; confirmation exigée pour un environnement de
 *     production ou une requête soumise à confirmation ;
 *   - jamais de secret écrit ni montré ; champs protégés par l'API refusés ;
 *   - une suppression demande TOUJOURS une confirmation ;
 *   - l'objet cible est sauvegardé AVANT l'écriture, pour pouvoir annuler : une mise à jour se
 *     défait par la même écriture, une suppression en recréant l'objet, une création en supprimant
 *     l'objet créé (quand le type a les appels pour le faire).
 */

type Json = unknown;
type Row = Record<string, unknown>;

export type AlignInput = {
  leftId: string;
  rightId: string;
  typeId: string;
  /** Sens de la copie : de gauche vers droite, ou l'inverse. Suppression : `toRight` supprime à droite. */
  direction: "toRight" | "toLeft";
  action: "update" | "create" | "delete";
  left: string | null;
  right: string | null;
  /** Champs à copier (mise à jour) : chemins du diff. */
  paths: string[];
};

export type AlignPlan = {
  target: { environnementId: string; label: string; production: boolean };
  objectName: string;
  objectId: string | null;
  method: string;
  url: string;
  body: Json;
  requiresConfirmation: boolean;
  /** Création : secrets à saisir sur la cible après coup. */
  missingSecrets: string[];
};

const isProduction = (classification: string) => /^prod/i.test(classification);

/** Champs qui ne peuvent jamais être copiés : secrets, références à un autre objet par son nom. */
function assertCopyable(paths: string[], t: ComparatorTypeDto, source: Json) {
  const secrets = new Set(secretPaths(source, compareConfig(t)));
  for (const p of paths) {
    if (secrets.has(p) || getAt(normalizeObject(source, compareConfig(t)), p) === MASK) {
      throw new AlignError(`Un secret n'est jamais copié : ${p}`);
    }
    // Une référence que le type sait retrouver par son nom sur la cible se copie (rebranchée ensuite).
    if (t.referenceLookup && isReference(getAt(source, referencePath(source, p, t.referenceLookup)), t.referenceLookup)) continue;
    const ref = t.resolve.find((r) => !r.name.startsWith("**.") && (p === r.name || p.startsWith(`${r.name.split(".")[0]}.`)));
    if (ref) throw new AlignError(`${p} désigne un autre objet par son nom : alignez cet objet d'abord, puis sa référence à la main.`);
  }
}

/**
 * `{{nom}}` des champs ajoutés à toute écriture (writeExtras) : valeur de l'environnement écrit.
 * Une valeur manquante arrête l'écriture plutôt que d'envoyer le texte `{{nom}}` au tenant.
 */
function withExtras(t: ComparatorTypeDto, values: EnvValues): ComparatorTypeDto {
  const { value, missing } = resolveTokens(t.writeExtras, values);
  if (missing.length) throw new AlignError(`Environment value not set on the target: ${missing.map((m) => `{{${m}}}`).join(", ")} (comparator, Environment values tab)`);
  return { ...t, writeExtras: value };
}

/** Champs ajoutés passés aussi en paramètres d'appel (une suppression Saviynt demande `username`). */
const extraInputs = (t: ComparatorTypeDto): Row => Object.fromEntries(Object.entries(t.writeExtras).filter(([, v]) => typeof v === "string"));

type ParentRef = { id: string; name: string };
const parentOf = (o: Json): ParentRef | null => {
  const p = getAt(o, PARENT_KEY) as ParentRef | undefined;
  return p && typeof p === "object" && p.id ? { id: String(p.id), name: String(p.name ?? "") } : null;
};

async function plan(input: AlignInput): Promise<{ plan: AlignPlan; t: ComparatorTypeDto; capability: string; inputs: Row; before: Json | null; parent: ParentRef | null; paths: string[] }> {
  const pair = await envPair(input.leftId, input.rightId);
  let t = await getType(input.typeId);
  if (t.writeStatus === "unsupported" || !t.writeEnabled) {
    throw new HttpError(409, "Alignement désactivé pour ce type", msg("comparator.errors.alignDisabled", { type: t.label }));
  }
  const toRight = input.direction === "toRight";
  const targetEnv = toRight ? pair.right : pair.left;
  const sourceEnvId = toRight ? input.leftId : input.rightId;
  const [fromValues, toValues] = await Promise.all([loadEnvValues(sourceEnvId), loadEnvValues(targetEnv.id)]);
  const { lo, ro } = await rawPair(input.leftId, input.rightId, t, input.left, input.right);
  const source = toRight ? lo : ro;
  const target = toRight ? ro : lo;
  if (input.action !== "delete" && source === undefined) throw badRequest("Objet source introuvable", msg("comparator.errors.sourceMissing"));
  const cfg = compareConfig(t);
  // Un champ d'une référence (`owner.name`) : la référence entière part, puis est rebranchée sur la cible.
  if (t.referenceLookup && source !== undefined) {
    const spec = t.referenceLookup;
    const expanded = [...new Set(input.paths.map((p) => referencePath(source, p, spec)))];
    input = { ...input, paths: expanded.filter((p) => !expanded.some((q) => q !== p && (p.startsWith(`${q}.`) || p.startsWith(`${q}[`)))) };
  }
  // Nom affiché (« parent › nom » sous un parent) ; les appels reçoivent le nom propre de l'objet.
  const name = String(getAt(source ?? target, cfg.matchPath) ?? "");
  const ownName = String(getAt(source ?? target, t.matchPath) ?? "");
  // Sous un parent : l'id du parent CÔTÉ CIBLE, celui de l'objet cible, ou pour une création le parent de même nom.
  let parent: ParentRef | null = null;
  if (t.parent) {
    parent = target !== undefined ? parentOf(target) : null;
    if (!parent && input.action === "create") {
      const wanted = parentOf(source)?.name ?? "";
      parent = (await listParents(targetEnv.id, t.parent)).find((p) => p.name === wanted) ?? null;
      if (!parent) throw badRequest(`${t.parent.label} absent de la cible : ${wanted}`, msg("comparator.errors.alignRefused", { reason: `${t.parent.label} “${wanted}” does not exist on the target: create it first` }));
    }
  }
  const parentInputs: Row = t.parent && parent ? { [t.parent.param]: parent.id } : {};

  let capability: string;
  let inputs: Row;
  let body: Json;
  let missingSecrets: string[] = [];
  // Listes en ajouts / retraits : comparées sur les valeurs de la source DÉJÀ traduites en celles de la
  // cible, pour qu'un élément qui ne diffère que par une valeur d'environnement ne parte pas.
  const deltaSource = source !== undefined && t.listDeltas.length && Object.keys(fromValues).length ? translate(source, fromValues, toValues) : source;
  try {
    t = withExtras(t, toValues);
    if (input.action === "delete") {
      // Objet présent sur la cible seulement : on le retire pour que la cible ressemble à la source.
      if (!t.deleteCapability) throw new AlignError(`Pas d'appel de suppression pour ${t.label}`);
      if (target === undefined) throw new AlignError(`Objet introuvable sur la cible`);
      if (source !== undefined) throw new AlignError(`${name} existe des deux côtés : utilisez une mise à jour`);
      body = null;
      capability = t.deleteCapability;
      inputs = { ...extraInputs(t), id: String(getAt(target, t.idPath) ?? ""), name: ownName, ...parentInputs };
    } else if (input.action === "create") {
      if (!t.createCapability) throw new AlignError(`Pas d'appel de création pour ${t.label}`);
      if (target !== undefined) throw new AlignError(`${name} existe déjà sur la cible : utilisez une mise à jour`);
      const c = buildCreateBody(source, cfg);
      // Champs lus mais refusés à l'écriture (dates, compteurs, libellés calculés) : seuls les champs
      // déclarés modifiables partent, quand le type les déclare (Saviynt : spécification officielle).
      const created = t.writableFields ? Object.fromEntries(Object.entries(c.body).filter(([k]) => t.writableFields!.includes(k) || t.alwaysInclude.includes(k))) : c.body;
      body = { ...applyListDeltas(created, deltaSource, null, t.listDeltas), ...t.writeExtras };
      missingSecrets = c.missingSecrets;
      capability = t.createCapability;
      inputs = { body, name: ownName, ...parentInputs };
    } else {
      if (!t.updateCapability) throw new AlignError(`Pas d'appel de mise à jour pour ${t.label}`);
      if (target === undefined) throw new AlignError(`${name} n'existe pas sur la cible : utilisez une création`);
      if (!input.paths.length) throw new AlignError("Choisissez au moins un champ à copier");
      assertCopyable(input.paths, t, source);
      if (t.updateMode === "jsonPatch") body = buildJsonPatch(source, target, input.paths, t.protectedPaths);
      else if (t.updateMode === "fullObject") {
        const protectedHit = input.paths.find((p) => t.protectedPaths.includes(topKey(p)));
        if (protectedHit) throw new AlignError(`Champ non modifiable par l'API : ${protectedHit}`);
        body = { ...buildFullObject(source, target, input.paths, t.writableFields, cfg), ...t.writeExtras };
      } else {
        const b = buildChangedFields(source, target, input.paths, cfg);
        if (t.writableFields) {
          const key = topKey(t.matchPath);
          const refused = Object.keys(b).filter((k) => k !== key && !t.writableFields!.includes(k));
          if (refused.length) throw new AlignError(`Champ non modifiable par l'API : ${refused.join(", ")}`);
        }
        for (const k of t.alwaysInclude) if (b[k] === undefined) b[k] = getAt(target, k) ?? getAt(source, k);
        body = { ...applyListDeltas(b, deltaSource, target, t.listDeltas), ...t.writeExtras };
      }
      capability = t.updateCapability;
      inputs = { id: String(getAt(target, t.idPath) ?? ""), name: String(getAt(target, t.matchPath) ?? ownName), body, ...parentInputs };
    }
  } catch (err) {
    if (err instanceof AlignError) throw badRequest(err.message, msg("comparator.errors.alignRefused", { reason: err.message }));
    throw err;
  }
  // Références (propriétaire, source, entitlements…) : ids de la source remplacés par ceux des objets
  // de même nom sur la cible ; une référence absente de la cible arrête l'écriture.
  if (t.referenceLookup && input.action !== "delete" && body) {
    try {
      let r: { body: Json; missing: string[] };
      if (Array.isArray(body)) r = await remapPatch(body as { op: string; path: string; value?: Json }[], t.referenceLookup, sourceEnvId, targetEnv.id);
      else if (input.action === "update") {
        // Objet complet : seuls les champs copiés viennent de la source ; le reste est déjà celui de la cible.
        const out = { ...(body as Row) };
        const missing: string[] = [];
        for (const k of new Set(input.paths.map(topKey))) {
          if (out[k] === undefined) continue;
          const m = await remapReferences(out[k], t.referenceLookup, sourceEnvId, targetEnv.id, k);
          out[k] = m.body;
          missing.push(...m.missing);
        }
        r = { body: out, missing };
      } else r = await remapReferences(body, t.referenceLookup, sourceEnvId, targetEnv.id);
      if (r.missing.length) throw new AlignError(missingMessage(r.missing));
      body = r.body;
      if (inputs && "body" in inputs) inputs.body = body;
    } catch (err) {
      if (err instanceof AlignError) throw badRequest(err.message, msg("comparator.errors.alignRefused", { reason: err.message }));
      throw err;
    }
  }
  // Valeurs propres à l'environnement (hôte d'API de DEV → de PROD…) : traduites dans ce qui vient de la
  // source ; ni les champs ajoutés (writeExtras), ni le reste d'un objet complet, qui sont déjà ceux de la cible.
  if (body && input.action !== "delete" && Object.keys(fromValues).length) {
    const tr = (v: Json) => translate(v, fromValues, toValues);
    if (Array.isArray(body)) body = (body as { value?: Json }[]).map((op) => (op.value === undefined ? op : { ...op, value: tr(op.value) }));
    else {
      const b = { ...(body as Row) };
      // Listes en ajouts / retraits : déjà traduites (voir deltaSource).
      const done = new Set([...Object.keys(t.writeExtras), ...t.listDeltas.map((d) => d.writeKey ?? d.path)]);
      const keys = input.action === "update" && t.updateMode === "fullObject" ? [...new Set(input.paths.map(topKey))] : Object.keys(b).filter((k) => !done.has(k));
      for (const k of keys) if (b[k] !== undefined) b[k] = tr(b[k]);
      body = b;
    }
    if (inputs && "body" in inputs) inputs.body = body;
  }
  // Marques internes (`__parent`, `__match`) : jamais envoyées au tenant.
  if (body && typeof body === "object" && !Array.isArray(body)) for (const k of [PARENT_KEY, MATCH_KEY]) delete (body as Row)[k];

  const request = await resolveCapability(pair.solutionId, capability);
  if (!request) throw new HttpError(409, `Capability ${capability} non implémentée`, msg("comparator.errors.missingCall", { key: capability }));
  const confirmMethods = await getConfirmMethods();
  const prepared = await prepareApiRequest({
    environnementId: targetEnv.id,
    request: { ...requestToDefinition(request), requiresConfirmation: resolveRequiresConfirmation(request.method, request.requiresConfirmation, confirmMethods) },
    inputs,
  });
  const production = isProduction(targetEnv.classification);
  return {
    t,
    capability,
    inputs,
    before: target ?? null,
    parent,
    paths: input.paths,
    plan: {
      target: { environnementId: targetEnv.id, label: toRight ? pair.labels.right : pair.labels.left, production },
      objectName: name,
      objectId: input.action === "create" ? null : String(inputs.id),
      method: prepared.method,
      url: prepared.url,
      body,
      requiresConfirmation: input.action === "delete" || production || prepared.requiresConfirmation,
      missingSecrets,
    },
  };
}

export async function previewAlign(input: AlignInput): Promise<AlignPlan> {
  return (await plan(input)).plan;
}

/** Retire les secrets d'un objet avant de le garder en base. */
const withoutSecrets = (o: Json, t: ComparatorTypeDto): Json => normalizeObject(o, { ...compareConfig(t), ignore: [], resolve: [], idPath: "__none__" });

export async function applyAlign(input: AlignInput & { confirmed: boolean }) {
  const { plan: p, t, capability, inputs, before, parent, paths } = await plan(input);
  if (p.requiresConfirmation && !input.confirmed) {
    throw new HttpError(428, "Confirmation requise", msg("comparator.errors.confirmRequired", { target: p.target.label }));
  }
  const snapshot = await prisma.comparatorSnapshot.create({
    data: {
      environnementId: p.target.environnementId,
      typeId: t.id,
      typeLabel: t.label,
      objectId: p.objectId,
      objectName: p.objectName,
      action: input.action,
      before: before === null ? null : JSON.stringify(withoutSecrets(before, t)),
      applied: JSON.stringify({ paths, direction: input.direction, body: p.body, ...(parent ? { parent } : {}) }),
    },
  });
  const outcome = await runCapability(p.target.environnementId, capability, inputs, undefined, { confirmed: true });
  if (!outcome.covered) throw new HttpError(409, `Capability ${capability} non implémentée`, msg("comparator.errors.missingCall", { key: capability }));
  if (outcome.confirmationRequired) throw new HttpError(428, "Confirmation requise");
  const r = outcome.result;
  invalidate(input.leftId, input.rightId, t.id);
  // Pas de réponse (délai dépassé, coupure) : le tenant a pu appliquer l'écriture. L'instantané
  // est GARDÉ, pour que la modification reste dans l'historique et puisse être annulée.
  if (r.status === "unreachable") {
    throw new HttpError(504, "Pas de réponse du tenant : l'écriture a peut-être été appliquée", msg("comparator.errors.writeUnknown", { target: p.target.label }));
  }
  // Erreur HTTP, ou refus métier renvoyé en 200 (Saviynt errorCode ≠ "0") : rien n'a été écrit.
  if (r.status !== "ok" || apiLevelError(r.rawBody)) {
    await prisma.comparatorSnapshot.delete({ where: { id: snapshot.id } });
    const { status, detail } = describeFailure(r);
    throw new HttpError(502, `L'écriture a échoué (${status}${detail ? ` — ${detail}` : ""})`, msg("comparator.errors.writeFailed", { status, detail: detail ? ` — ${detail}` : "" }));
  }
  return { nom: p.objectName, snapshotId: snapshot.id, target: p.target, httpStatus: r.httpStatus ?? null, missingSecrets: p.missingSecrets };
}

/** L'objet tel qu'il est maintenant sur l'environnement : par l'id quand il en a un, sinon par le nom (sous son parent, s'il en a un). */
async function currentObject(environnementId: string, t: ComparatorTypeDto, objectId: string | null, objectName: string, parent: ParentRef | null): Promise<Json | undefined> {
  const inputs = t.parent && parent ? { [t.parent.param]: parent.id } : {};
  const ctxList = await runCapability(environnementId, t.listCapability, inputs, undefined, { confirmed: true });
  const rows = ctxList.covered && !ctxList.confirmationRequired && ctxList.result.status === "ok" && Array.isArray(ctxList.result.extracted) ? (ctxList.result.extracted as Row[]) : [];
  const cfg = compareConfig(t);
  return rows
    .map((r) => (r.raw && typeof r.raw === "object" ? r.raw : r))
    .map((o) => (t.parent && parent ? underParent(o, t, parent) : o))
    .find((o) => (objectId ? String(getAt(o, t.idPath) ?? "") === objectId : String(getAt(o, cfg.matchPath) ?? "") === objectName));
}

/** Ce qui permet de défaire une écriture : la sauvegarde, et l'appel inverse sur le type. */
function undoable(s: { action: string; before: string | null; undoneAt: Date | null }, t: { updateCapability: string | null; createCapability: string | null; deleteCapability: string | null } | undefined): boolean {
  if (s.undoneAt || !t) return false;
  if (s.action === "update") return Boolean(s.before && t.updateCapability);
  if (s.action === "delete") return Boolean(s.before && t.createCapability);
  if (s.action === "create") return Boolean(t.deleteCapability);
  return false;
}

/**
 * Annule une écriture :
 *   - mise à jour : les champs écrits reprennent leur valeur d'avant, par le même appel ;
 *   - suppression : l'objet sauvegardé est recréé (sans ses secrets, à ressaisir) ;
 *   - création : l'objet créé est supprimé, quand le type a un appel de suppression.
 */
export async function undoAlign(snapshotId: string, confirmed: boolean) {
  const s = await prisma.comparatorSnapshot.findUnique({ where: { id: snapshotId } });
  if (!s) throw notFound("Sauvegarde");
  if (s.undoneAt) throw new HttpError(409, "Déjà annulé", msg("comparator.errors.alreadyUndone"));
  let t = await getType(s.typeId);
  if (!undoable(s, t)) throw new HttpError(409, "Cette écriture ne s'annule pas ici", msg("comparator.errors.cannotUndoCreate"));
  const env = await prisma.environnement.findUnique({ where: { id: s.environnementId } });
  if (!env) throw notFound("Environnement");
  // Défaire une création supprime un objet : confirmation exigée partout, comme une suppression.
  if ((isProduction(env.classification) || s.action === "create") && !confirmed) throw new HttpError(428, "Confirmation requise", msg("comparator.errors.confirmRequired", { target: env.nomTenant }));
  try {
    t = withExtras(t, await loadEnvValues(env.id));
  } catch (err) {
    if (err instanceof AlignError) throw badRequest(err.message, msg("comparator.errors.alignRefused", { reason: err.message }));
    throw err;
  }
  const cfg = compareConfig(t);
  let capability: string;
  let inputs: Row;
  // Sous un parent : celui de l'objet écrit, gardé avec l'écriture.
  const parent = (JSON.parse(s.applied) as { parent?: ParentRef }).parent ?? null;
  if (t.parent && !parent) throw new HttpError(409, "Parent inconnu", msg("comparator.errors.cannotUndoCreate"));
  const parentInputs: Row = t.parent && parent ? { [t.parent.param]: parent.id } : {};
  const ownName = (o: Json | undefined) => String((o !== undefined ? getAt(o, t.matchPath) : undefined) ?? s.objectName);

  if (s.action === "delete") {
    const before = JSON.parse(s.before!) as Json;
    if ((await currentObject(env.id, t, null, s.objectName, parent)) !== undefined) throw new HttpError(409, "L'objet existe de nouveau", msg("comparator.errors.alignRefused", { reason: `${s.objectName} exists again on the target` }));
    const c = buildCreateBody(before, cfg);
    const created = t.writableFields ? Object.fromEntries(Object.entries(c.body).filter(([k]) => t.writableFields!.includes(k) || t.alwaysInclude.includes(k))) : c.body;
    capability = t.createCapability!;
    inputs = { body: { ...applyListDeltas(created, before, null, t.listDeltas), ...t.writeExtras }, name: ownName(before), ...parentInputs };
  } else if (s.action === "create") {
    // L'objet créé n'a pas d'id connu au moment de l'écriture : on le retrouve par son nom.
    const current = await currentObject(env.id, t, null, s.objectName, parent);
    if (current === undefined) throw new HttpError(409, "Objet introuvable sur la cible", msg("comparator.errors.objectNotFound", { name: s.objectName }));
    capability = t.deleteCapability!;
    inputs = { ...extraInputs(t), id: String(getAt(current, t.idPath) ?? ""), name: ownName(current), ...parentInputs };
  } else {
    const applied = JSON.parse(s.applied) as { paths: string[] };
    const before = JSON.parse(s.before!) as Json;
    // L'objet tel qu'il est maintenant sur la cible, relu pour construire l'écriture inverse.
    const current = await currentObject(env.id, t, s.objectId, s.objectName, parent);
    if (current === undefined) throw new HttpError(409, "Objet introuvable sur la cible", msg("comparator.errors.objectNotFound", { name: s.objectName }));
    let body: Json;
    if (t.updateMode === "jsonPatch") body = buildJsonPatch(before, current, applied.paths, []);
    else if (t.updateMode === "fullObject") body = { ...buildFullObject(before, current, applied.paths, t.writableFields, cfg), ...t.writeExtras };
    else {
      const b = buildChangedFields(before, current, applied.paths, cfg);
      for (const k of t.alwaysInclude) if (b[k] === undefined) b[k] = getAt(current, k) ?? getAt(before, k);
      body = { ...applyListDeltas(b, before, current, t.listDeltas), ...t.writeExtras };
    }
    if (body && typeof body === "object" && !Array.isArray(body)) for (const k of [PARENT_KEY, MATCH_KEY]) delete (body as Row)[k];
    capability = t.updateCapability!;
    inputs = { id: s.objectId ?? "", name: ownName(current), body, ...parentInputs };
  }

  const outcome = await runCapability(env.id, capability, inputs, undefined, { confirmed: true });
  if (!outcome.covered || outcome.confirmationRequired || outcome.result.status !== "ok" || apiLevelError(outcome.result.rawBody)) {
    const f = outcome.covered && !outcome.confirmationRequired ? describeFailure(outcome.result) : { status: "—", detail: "" };
    throw new HttpError(502, `L'annulation a échoué (${f.status}${f.detail ? ` — ${f.detail}` : ""})`, msg("comparator.errors.writeFailed", { status: f.status, detail: f.detail ? ` — ${f.detail}` : "" }));
  }
  await prisma.comparatorSnapshot.update({ where: { id: s.id }, data: { undoneAt: new Date() } });
  return { nom: s.objectName, undone: true, action: s.action };
}

export async function listSnapshots(environnementIds: string[]) {
  const rows = await prisma.comparatorSnapshot.findMany({ where: { environnementId: { in: environnementIds } }, orderBy: { createdAt: "desc" }, take: 50 });
  const types = await prisma.comparatorType.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.typeId))] } }, select: { id: true, updateCapability: true, createCapability: true, deleteCapability: true } });
  const byId = new Map(types.map((t) => [t.id, t]));
  return rows.map((r) => ({
    id: r.id,
    environnementId: r.environnementId,
    typeLabel: r.typeLabel,
    objectName: r.objectName,
    action: r.action,
    paths: (JSON.parse(r.applied) as { paths: string[] }).paths,
    createdAt: r.createdAt,
    undoneAt: r.undoneAt,
    canUndo: undoable(r, byId.get(r.typeId)),
  }));
}
