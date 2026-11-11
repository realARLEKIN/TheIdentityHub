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
import { envPair, invalidate, rawPair } from "./compare.service";
import { compareConfig, getType, type ComparatorTypeDto } from "./types.service";

/**
 * Alignement : copier vers l'autre environnement des champs choisis (mise à jour) ou un objet
 * absent (création), par les appels d'écriture du catalogue.
 *
 * Garde-fous :
 *   - seulement les types dont l'écriture est ACTIVÉE (désactivée à l'installation) ;
 *   - aperçu de la requête exacte avant l'envoi ; confirmation exigée pour un environnement de
 *     production ou une requête soumise à confirmation ;
 *   - jamais de secret écrit ni montré ; champs protégés par l'API refusés ;
 *   - l'objet cible est sauvegardé AVANT l'écriture, pour pouvoir annuler une mise à jour.
 */

type Json = unknown;
type Row = Record<string, unknown>;

export type AlignInput = {
  leftId: string;
  rightId: string;
  typeId: string;
  /** Sens de la copie : de gauche vers droite, ou l'inverse. */
  direction: "toRight" | "toLeft";
  action: "update" | "create";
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
    const ref = t.resolve.find((r) => !r.name.startsWith("**.") && (p === r.name || p.startsWith(`${r.name.split(".")[0]}.`)));
    if (ref) throw new AlignError(`${p} désigne un autre objet par son nom : alignez cet objet d'abord, puis sa référence à la main.`);
  }
}

async function plan(input: AlignInput): Promise<{ plan: AlignPlan; t: ComparatorTypeDto; capability: string; inputs: Row; before: Json | null }> {
  const pair = await envPair(input.leftId, input.rightId);
  const t = await getType(input.typeId);
  if (t.writeStatus === "unsupported" || !t.writeEnabled) {
    throw new HttpError(409, "Alignement désactivé pour ce type", msg("comparator.errors.alignDisabled", { type: t.label }));
  }
  const toRight = input.direction === "toRight";
  const targetEnv = toRight ? pair.right : pair.left;
  const { lo, ro } = await rawPair(input.leftId, input.rightId, t, input.left, input.right);
  const source = toRight ? lo : ro;
  const target = toRight ? ro : lo;
  if (source === undefined) throw badRequest("Objet source introuvable", msg("comparator.errors.sourceMissing"));
  const cfg = compareConfig(t);
  const name = String(getAt(source, t.matchPath) ?? "");

  let capability: string;
  let inputs: Row;
  let body: Json;
  let missingSecrets: string[] = [];
  try {
    if (input.action === "create") {
      if (!t.createCapability) throw new AlignError(`Pas d'appel de création pour ${t.label}`);
      if (target !== undefined) throw new AlignError(`${name} existe déjà sur la cible : utilisez une mise à jour`);
      const c = buildCreateBody(source, cfg);
      // Champs lus mais refusés à l'écriture (dates, compteurs, libellés calculés) : seuls les champs
      // déclarés modifiables partent, quand le type les déclare (Saviynt : spécification officielle).
      const created = t.writableFields ? Object.fromEntries(Object.entries(c.body).filter(([k]) => t.writableFields!.includes(k) || t.alwaysInclude.includes(k))) : c.body;
      body = { ...created, ...t.writeExtras };
      missingSecrets = c.missingSecrets;
      capability = t.createCapability;
      inputs = { body, name };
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
        body = { ...b, ...t.writeExtras };
      }
      capability = t.updateCapability;
      inputs = { id: String(getAt(target, t.idPath) ?? ""), name: String(getAt(target, t.matchPath) ?? name), body };
    }
  } catch (err) {
    if (err instanceof AlignError) throw badRequest(err.message, msg("comparator.errors.alignRefused", { reason: err.message }));
    throw err;
  }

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
    plan: {
      target: { environnementId: targetEnv.id, label: toRight ? pair.labels.right : pair.labels.left, production },
      objectName: name,
      objectId: input.action === "update" ? String(inputs.id) : null,
      method: prepared.method,
      url: prepared.url,
      body,
      requiresConfirmation: production || prepared.requiresConfirmation,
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
  const { plan: p, t, capability, inputs, before } = await plan(input);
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
      applied: JSON.stringify({ paths: input.paths, direction: input.direction, body: p.body }),
    },
  });
  const outcome = await runCapability(p.target.environnementId, capability, inputs, undefined, { confirmed: true });
  if (!outcome.covered) throw new HttpError(409, `Capability ${capability} non implémentée`, msg("comparator.errors.missingCall", { key: capability }));
  if (outcome.confirmationRequired) throw new HttpError(428, "Confirmation requise");
  const r = outcome.result;
  invalidate(input.leftId, input.rightId, t.id);
  // Erreur HTTP, ou refus métier renvoyé en 200 (Saviynt errorCode ≠ "0") : rien n'a été écrit.
  if (r.status !== "ok" || apiLevelError(r.rawBody)) {
    await prisma.comparatorSnapshot.delete({ where: { id: snapshot.id } });
    const { status, detail } = describeFailure(r);
    throw new HttpError(502, `L'écriture a échoué (${status}${detail ? ` — ${detail}` : ""})`, msg("comparator.errors.writeFailed", { status, detail: detail ? ` — ${detail}` : "" }));
  }
  return { nom: p.objectName, snapshotId: snapshot.id, target: p.target, httpStatus: r.httpStatus ?? null, missingSecrets: p.missingSecrets };
}

/**
 * Annule une mise à jour : les champs écrits reprennent leur valeur d'avant, par le même appel.
 * Une création ne s'annule pas ici (aucun appel de suppression) : l'objet se retire dans la plateforme.
 */
export async function undoAlign(snapshotId: string, confirmed: boolean) {
  const s = await prisma.comparatorSnapshot.findUnique({ where: { id: snapshotId } });
  if (!s) throw notFound("Sauvegarde");
  if (s.undoneAt) throw new HttpError(409, "Déjà annulé", msg("comparator.errors.alreadyUndone"));
  if (s.action !== "update" || !s.before) throw new HttpError(409, "Une création ne s'annule pas ici", msg("comparator.errors.cannotUndoCreate"));
  const t = await getType(s.typeId);
  const env = await prisma.environnement.findUnique({ where: { id: s.environnementId } });
  if (!env) throw notFound("Environnement");
  if (isProduction(env.classification) && !confirmed) throw new HttpError(428, "Confirmation requise", msg("comparator.errors.confirmRequired", { target: env.nomTenant }));
  const applied = JSON.parse(s.applied) as { paths: string[] };
  const before = JSON.parse(s.before) as Json;
  if (!t.updateCapability) throw new HttpError(409, "Pas d'appel de mise à jour");

  // L'objet tel qu'il est maintenant sur la cible, relu pour construire l'écriture inverse.
  const ctxList = await runCapability(env.id, t.listCapability, {}, undefined, { confirmed: true });
  const rows = ctxList.covered && !ctxList.confirmationRequired && ctxList.result.status === "ok" && Array.isArray(ctxList.result.extracted) ? (ctxList.result.extracted as Row[]) : [];
  // Par l'id quand l'objet en a un, sinon par le nom (listes Saviynt sans clé technique).
  const current = rows
    .map((r) => (r.raw && typeof r.raw === "object" ? r.raw : r))
    .find((o) => (s.objectId ? String(getAt(o, t.idPath) ?? "") === s.objectId : String(getAt(o, t.matchPath) ?? "") === s.objectName));
  if (current === undefined) throw new HttpError(409, "Objet introuvable sur la cible", msg("comparator.errors.objectNotFound", { name: s.objectName }));
  const cfg = compareConfig(t);
  let body: Json;
  if (t.updateMode === "jsonPatch") body = buildJsonPatch(before, current, applied.paths, []);
  else if (t.updateMode === "fullObject") body = { ...buildFullObject(before, current, applied.paths, t.writableFields, cfg), ...t.writeExtras };
  else {
    const b = buildChangedFields(before, current, applied.paths, cfg);
    for (const k of t.alwaysInclude) if (b[k] === undefined) b[k] = getAt(current, k) ?? getAt(before, k);
    body = { ...b, ...t.writeExtras };
  }
  const outcome = await runCapability(env.id, t.updateCapability, { id: s.objectId ?? "", name: s.objectName, body }, undefined, { confirmed: true });
  if (!outcome.covered || outcome.confirmationRequired || outcome.result.status !== "ok" || apiLevelError(outcome.result.rawBody)) {
    const f = outcome.covered && !outcome.confirmationRequired ? describeFailure(outcome.result) : { status: "—", detail: "" };
    throw new HttpError(502, `L'annulation a échoué (${f.status}${f.detail ? ` — ${f.detail}` : ""})`, msg("comparator.errors.writeFailed", { status: f.status, detail: f.detail ? ` — ${f.detail}` : "" }));
  }
  await prisma.comparatorSnapshot.update({ where: { id: s.id }, data: { undoneAt: new Date() } });
  return { nom: s.objectName, undone: true };
}

export async function listSnapshots(environnementIds: string[]) {
  const rows = await prisma.comparatorSnapshot.findMany({ where: { environnementId: { in: environnementIds } }, orderBy: { createdAt: "desc" }, take: 50 });
  return rows.map((r) => ({
    id: r.id,
    environnementId: r.environnementId,
    typeLabel: r.typeLabel,
    objectName: r.objectName,
    action: r.action,
    paths: (JSON.parse(r.applied) as { paths: string[] }).paths,
    createdAt: r.createdAt,
    undoneAt: r.undoneAt,
    canUndo: r.action === "update" && Boolean(r.before) && !r.undoneAt,
  }));
}
