import { Router } from "express";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { HttpError, notFound } from "../lib/httpError";
import { detectPlatform, getType, installPack, listTypes, uninstallPack } from "../services/comparator/types.service";
import { getEnvValues, objectDiff, objectNames, runInventory, saveEnvValues } from "../services/comparator/compare.service";
import { applyAlign, listSnapshots, previewAlign, undoAlign } from "../services/comparator/align.service";

/**
 * Comparateur d'environnements. Lecture seule vis-à-vis des tenants, sauf l'alignement (create /
 * update), toujours explicite, prévisualisé, confirmé et sauvegardé avant écriture.
 */
export const comparatorRouter = Router();

const options = z.object({ ignoreFormatting: z.boolean().default(true), ignoreListOrder: z.boolean().default(false) }).default({ ignoreFormatting: true, ignoreListOrder: false });
const pair = z.object({ leftId: z.string().trim().min(1), rightId: z.string().trim().min(1) });
const strList = z.array(z.string().trim().min(1)).max(200);

/* ─── Types d'objets ─── */

comparatorRouter.get(
  "/types",
  asyncHandler(async (req, res) => {
    const { solutionId } = z.object({ solutionId: z.string().trim().min(1) }).parse(req.query);
    res.json(await listTypes(solutionId));
  })
);

comparatorRouter.get(
  "/platform",
  asyncHandler(async (req, res) => {
    const { solutionId } = z.object({ solutionId: z.string().trim().min(1) }).parse(req.query);
    res.json({ platform: await detectPlatform(solutionId) });
  })
);

comparatorRouter.post(
  "/types/uninstall",
  asyncHandler(async (req, res) => {
    const { solutionId, pack } = z.object({ solutionId: z.string().trim().min(1), pack: z.enum(["isc", "saviynt"]) }).parse(req.body);
    const removed = await uninstallPack(solutionId, pack);
    res.json({ removed, list: await listTypes(solutionId) });
  })
);

comparatorRouter.post(
  "/types/install",
  asyncHandler(async (req, res) => {
    const { solutionId, pack, refresh } = z
      .object({ solutionId: z.string().trim().min(1), pack: z.enum(["isc", "saviynt"]), refresh: z.boolean().default(false) })
      .parse(req.body);
    const result = await installPack(solutionId, pack, refresh);
    res.json({ ...result, types: result.types, list: await listTypes(solutionId) });
  })
);

const typeFields = {
  label: z.string().trim().min(1).max(120),
  listCapability: z.string().trim().min(1),
  detailCapability: z.string().trim().min(1).nullable(),
  matchPath: z.string().trim().min(1),
  idPath: z.string().trim().min(1),
  listKey: z.string().trim().min(1),
  ignore: strList,
  resolve: z.array(z.object({ id: z.string().trim().min(1), name: z.string().trim().min(1) })).max(100),
  secrets: strList,
  protectedPaths: strList,
  updateCapability: z.string().trim().min(1).nullable(),
  updateMode: z.enum(["jsonPatch", "fullObject", "changedFields"]),
  writableFields: strList.nullable(),
  createCapability: z.string().trim().min(1).nullable(),
  deleteCapability: z.string().trim().min(1).nullable(),
  parent: z
    .object({ listCapability: z.string().trim().min(1), param: z.string().trim().min(1), matchPath: z.string().trim().min(1), idPath: z.string().trim().min(1), label: z.string().trim().min(1).max(120) })
    .nullable(),
  referenceLookup: z
    .object({
      kinds: z.record(z.string(), z.object({ label: z.string().trim().min(1), list: z.string().trim().min(1).optional(), find: z.string().trim().min(1).optional(), get: z.string().trim().min(1).optional() })),
      keys: z.array(z.object({ key: z.string().trim().min(1), kind: z.string().trim().min(1), nameKey: z.string().trim().min(1).optional() })).max(50),
    })
    .nullable(),
  listDeltas: z
    .array(
      z.object({
        path: z.string().trim().min(1),
        writeKey: z.string().trim().min(1).optional(),
        match: z.array(z.string().trim().min(1)).min(1).max(10),
        fields: z.record(z.string(), z.string().trim().min(1)).optional(),
        opKey: z.string().trim().min(1).optional(),
        add: z.string().trim().min(1).optional(),
        remove: z.string().trim().min(1).optional(),
      })
    )
    .max(30)
    .nullable(),
  writeExtras: z.record(z.string(), z.unknown()),
  alwaysInclude: strList,
  writeStatus: z.enum(["supported", "toVerify", "unsupported"]),
  writeEnabled: z.boolean(),
  note: z.string().max(2000).nullable(),
  position: z.number().int(),
};
const updateTypeSchema = z.object(typeFields).partial();
const createTypeSchema = z.object({ solutionId: z.string().trim().min(1), key: z.string().trim().min(1).max(60), ...typeFields }).partial().required({ solutionId: true, key: true, label: true, listCapability: true });

const toRow = (d: z.infer<typeof updateTypeSchema>): Prisma.ComparatorTypeUncheckedUpdateInput => {
  const json = (v: unknown) => (v === undefined ? undefined : v === null ? null : JSON.stringify(v));
  const { ignore, resolve, secrets, protectedPaths, writableFields, writeExtras, alwaysInclude, parent, referenceLookup, listDeltas, ...rest } = d;
  return {
    ...rest,
    parent: json(parent),
    referenceLookup: json(referenceLookup),
    listDeltas: listDeltas === undefined ? undefined : listDeltas?.length ? JSON.stringify(listDeltas) : null,
    ignore: json(ignore) ?? undefined,
    resolve: json(resolve) ?? undefined,
    secrets: json(secrets) ?? undefined,
    protectedPaths: json(protectedPaths) ?? undefined,
    writableFields: json(writableFields),
    writeExtras: json(writeExtras) ?? undefined,
    alwaysInclude: json(alwaysInclude) ?? undefined,
  };
};

comparatorRouter.post(
  "/types",
  asyncHandler(async (req, res) => {
    const { solutionId, key, ...rest } = createTypeSchema.parse(req.body);
    const data = { ...toRow(rest), solutionId, key, label: rest.label, listCapability: rest.listCapability } as Prisma.ComparatorTypeUncheckedCreateInput;
    const created = await prisma.comparatorType.create({ data });
    res.status(201).json(await getType(created.id));
  })
);

comparatorRouter.put(
  "/types/:id",
  asyncHandler(async (req, res) => {
    const data = updateTypeSchema.parse(req.body);
    const existing = await prisma.comparatorType.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound("Type d'objet");
    // Un type sans API d'écriture connue ne peut pas être aligné.
    const status = data.writeStatus ?? existing.writeStatus;
    const row = toRow(data);
    if (status === "unsupported") row.writeEnabled = false;
    await prisma.comparatorType.update({ where: { id: existing.id }, data: row });
    res.json(await getType(existing.id));
  })
);

comparatorRouter.delete(
  "/types/:id",
  asyncHandler(async (req, res) => {
    const existing = await prisma.comparatorType.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound("Type d'objet");
    await prisma.comparatorType.delete({ where: { id: existing.id } });
    res.status(204).send();
  })
);

/* ─── Comparaison en direct ─── */

comparatorRouter.post(
  "/inventory",
  asyncHandler(async (req, res) => {
    const body = pair
      .extend({
        options,
        typeIds: z.array(z.string()).optional(),
        // Appariements faits à la main : par type, nom à gauche → nom à droite.
        pairs: z.record(z.string(), z.record(z.string(), z.string())).default({}),
        useCache: z.boolean().default(false),
        // NDJSON : `start` (types annoncés), un `type` par type prêt, puis `done` ou `error`.
        stream: z.boolean().default(false),
      })
      .parse(req.body);
    if (!body.stream) {
      res.json(await runInventory(body.leftId, body.rightId, body.options, body.pairs, body.typeIds, body.useCache));
      return;
    }
    res.status(200);
    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("X-Accel-Buffering", "no");
    // Onglet fermé en cours de route : la lecture va à son terme et remplit le cache, rien n'est écrit.
    const ecrire = (evt: unknown) => {
      if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(evt)}\n`);
    };
    try {
      const r = await runInventory(body.leftId, body.rightId, body.options, body.pairs, body.typeIds, body.useCache, {
        start: (environments, types) => ecrire({ type: "start", environments, types }),
        type: (data) => ecrire({ type: "type", data }),
      });
      ecrire({ type: "done", calls: r.calls, durationMs: r.durationMs, comparedAt: r.comparedAt });
    } catch (err) {
      ecrire({ type: "error", error: err instanceof Error ? err.message : String(err), i18n: err instanceof HttpError ? err.i18n : undefined });
    }
    res.end();
  })
);

comparatorRouter.post(
  "/objects",
  asyncHandler(async (req, res) => {
    const body = pair.extend({ typeId: z.string().trim().min(1) }).parse(req.body);
    res.json(await objectNames(body.leftId, body.rightId, body.typeId));
  })
);

comparatorRouter.post(
  "/diff",
  asyncHandler(async (req, res) => {
    const body = pair
      .extend({
        typeId: z.string().trim().min(1),
        left: z.string().nullable(),
        right: z.string().nullable(),
        options: z.object({ ignoreFormatting: z.boolean().default(true), ignoreListOrder: z.boolean().default(false), showIgnored: z.boolean().default(false) }).default({ ignoreFormatting: true, ignoreListOrder: false, showIgnored: false }),
        refresh: z.boolean().default(false),
      })
      .parse(req.body);
    res.json(await objectDiff(body.leftId, body.rightId, body.typeId, body.left, body.right, body.options, body.refresh));
  })
);

/* ─── Alignement ─── */

const alignSchema = pair.extend({
  typeId: z.string().trim().min(1),
  direction: z.enum(["toRight", "toLeft"]),
  action: z.enum(["update", "create", "delete"]),
  left: z.string().nullable(),
  right: z.string().nullable(),
  paths: z.array(z.string()).max(500).default([]),
});

comparatorRouter.post(
  "/align/preview",
  asyncHandler(async (req, res) => {
    res.json(await previewAlign(alignSchema.parse(req.body)));
  })
);

comparatorRouter.post(
  "/align",
  asyncHandler(async (req, res) => {
    res.json(await applyAlign(alignSchema.extend({ confirmed: z.boolean().default(false) }).parse(req.body)));
  })
);

comparatorRouter.get(
  "/snapshots",
  asyncHandler(async (req, res) => {
    const { environmentIds } = z.object({ environmentIds: z.string().trim().min(1) }).parse(req.query);
    res.json(await listSnapshots(environmentIds.split(",")));
  })
);

comparatorRouter.post(
  "/snapshots/:id/undo",
  asyncHandler(async (req, res) => {
    const { confirmed } = z.object({ confirmed: z.boolean().default(false) }).parse(req.body ?? {});
    res.json(await undoAlign(req.params.id, confirmed));
  })
);

/* ─── Valeurs propres à chaque environnement ─── */

comparatorRouter.get(
  "/values",
  asyncHandler(async (req, res) => {
    const { environmentIds } = z.object({ environmentIds: z.string().trim().min(1) }).parse(req.query);
    res.json(await getEnvValues(environmentIds.split(",").slice(0, 10)));
  })
);

comparatorRouter.put(
  "/values/:id",
  asyncHandler(async (req, res) => {
    const { values } = z.object({ values: z.record(z.string(), z.string().max(500)) }).parse(req.body);
    res.json(await saveEnvValues(req.params.id, values));
  })
);
