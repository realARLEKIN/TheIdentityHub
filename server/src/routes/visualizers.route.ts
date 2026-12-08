import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import { installStarterPack, readiness } from "../services/visualizers/isc/catalog.service";
import { lastLoad, loadIscModel, type IscRawModel } from "../services/visualizers/isc/load.service";
import { visualizerAvailability } from "../services/visualizers/registry";
import { installSchedulePack, lastScheduleLoad, loadSchedules, scheduleEnvironments, scheduleReadiness, scheduleWeek, type ScheduleLoad } from "../services/visualizers/schedules/load.service";
import { analyzeOne, exportDrifts, scanProfile, searchIdentities, SCAN_MAX, withTrace } from "../services/visualizers/isc/identityData.service";

/**
 * Visualiseurs — premier d'entre eux : le modèle d'identité SailPoint ISC.
 *
 * Lecture seule vis-à-vis du tenant. Les seules écritures sont celles du catalogue de
 * l'application, à la demande explicite de l'utilisateur (installation du starter pack).
 */
export const visualizersRouter = Router();

const solutionSchema = z.object({ solutionId: z.string().trim().min(1) });
const envSchema = z.object({ environnementId: z.string().trim().min(1) });

/**
 * Pour chaque Solution rattachée à un visualiseur : ses appels obligatoires sont-ils prêts ?
 * Alimente les raccourcis des fiches et cartes clients.
 */
visualizersRouter.get(
  "/availability",
  asyncHandler(async (_req, res) => {
    res.json(await visualizerAvailability());
  })
);

/**
 * Environnements actifs dont la Solution est rattachée au visualiseur ISC, avec l'état de
 * préparation de leur Solution (combien d'appels du pack).
 */
visualizersRouter.get(
  "/isc/environments",
  asyncHandler(async (_req, res) => {
    const envs = await prisma.environnement.findMany({
      where: { actif: true, solution: { visualizer: "isc-identity" } },
      include: { client: { select: { nom: true } }, solution: { select: { id: true, nom: true } } },
      orderBy: [{ client: { nom: "asc" } }, { classification: "asc" }],
    });
    const parSolution = new Map<string, { ready: number; required: number; requiredReady: number; total: number }>();
    for (const solutionId of new Set(envs.map((e) => e.solutionId))) {
      const r = await readiness(solutionId);
      parSolution.set(solutionId, {
        ready: r.items.filter((i) => i.status === "ready").length,
        required: r.items.filter((i) => i.required).length,
        requiredReady: r.items.filter((i) => i.required && i.status === "ready").length,
        total: r.items.length,
      });
    }
    res.json(
      envs.map((e) => ({
        id: e.id,
        clientNom: e.client.nom,
        classification: e.classification,
        nomTenant: e.nomTenant,
        solutionId: e.solution.id,
        solutionNom: e.solution.nom,
        readiness: parSolution.get(e.solutionId),
      }))
    );
  })
);

visualizersRouter.get(
  "/isc/readiness",
  asyncHandler(async (req, res) => {
    const { solutionId } = solutionSchema.parse(req.query);
    res.json(await readiness(solutionId));
  })
);

/** Ajoute au catalogue de la Solution les appels du pack qui lui manquent. */
visualizersRouter.post(
  "/isc/install",
  asyncHandler(async (req, res) => {
    const { solutionId } = solutionSchema.parse(req.body);
    const result = await installStarterPack(solutionId);
    res.json({ ...result, readiness: await readiness(solutionId) });
  })
);

/** Un chargement : statuts par capability et graphe de lignage. Les données brutes restent côté serveur. */
const resume = (m: IscRawModel) => ({
  environnement: m.environnement,
  fetchedAt: m.fetchedAt,
  durationMs: m.durationMs,
  statuses: m.statuses,
  model: m.model,
  modelError: m.modelError,
});

visualizersRouter.post(
  "/isc/load",
  asyncHandler(async (req, res) => {
    const { environnementId } = envSchema.parse(req.body);
    res.json(resume(await loadIscModel(environnementId)));
  })
);

visualizersRouter.get(
  "/isc/load",
  asyncHandler(async (req, res) => {
    const { environnementId } = envSchema.parse(req.query);
    const m = lastLoad(environnementId);
    res.json(m ? resume(m) : null);
  })
);

// ─── Onglet « Identités » : données réelles, à la demande, jamais stockées ──────────────────

const searchSchema = envSchema.extend({
  profileId: z.string().trim().min(1),
  q: z.string().max(200).default(""),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(250).default(25),
});

visualizersRouter.get(
  "/isc/identities",
  asyncHandler(async (req, res) => {
    const { environnementId, profileId, q, offset, limit } = searchSchema.parse(req.query);
    // `trace` : appels faits au tenant, journalisés dans la console du client (issue #3).
    const { value, trace } = await withTrace(() => searchIdentities(environnementId, profileId, q, offset, limit));
    res.json({ ...value, trace });
  })
);

visualizersRouter.get(
  "/isc/identities/:id",
  asyncHandler(async (req, res) => {
    const { environnementId, profileId } = envSchema.extend({ profileId: z.string().trim().min(1).optional() }).parse(req.query);
    const { value, trace } = await withTrace(() => analyzeOne(environnementId, req.params.id, profileId));
    res.json({ ...value, trace });
  })
);

/**
 * Export des écarts (issue #2) : `identityId` pour une identité, sinon le balayage du profil
 * (`sample`), éventuellement limité à une cellule. Les valeurs sont relues pour le fichier.
 */
visualizersRouter.post(
  "/isc/identities/export",
  asyncHandler(async (req, res) => {
    const body = envSchema
      .extend({
        profileId: z.string().trim().min(1).optional(),
        identityId: z.string().trim().min(1).optional(),
        sample: z.coerce.number().int().min(1).max(SCAN_MAX).default(200),
        scope: z.enum(["drifts", "all"]).default("drifts"),
        includeValues: z.boolean().default(true),
        includeIdentity: z.boolean().default(true),
        sources: z.array(z.string().trim().min(1)).max(500).nullable().default(null),
        cell: z.object({ attr: z.string().min(1), column: z.string().min(1) }).nullable().default(null),
      })
      .refine((b) => b.identityId || b.profileId, { message: "profileId ou identityId requis" })
      .parse(req.body);
    const filter = { scope: body.scope, includeValues: body.includeValues, includeIdentity: body.includeIdentity, sources: body.sources, cell: body.cell };
    const target = body.identityId ? { identityId: body.identityId, profileId: body.profileId } : { profileId: body.profileId!, sample: body.sample };
    const { value, trace } = await withTrace(() => exportDrifts(body.environnementId, target, filter));
    res.json({ ...value, trace });
  })
);

visualizersRouter.post(
  "/isc/identities/scan",
  asyncHandler(async (req, res) => {
    const { environnementId, profileId, sample } = envSchema
      .extend({ profileId: z.string().trim().min(1), sample: z.coerce.number().int().min(1).max(SCAN_MAX).default(200) })
      .parse(req.body);
    const { value, trace } = await withTrace(() => scanProfile(environnementId, profileId, sample));
    res.json({ ...value, trace });
  })
);

// ─── Agenda des planifications de fond (ISC, Saviynt) ─────────────────────────────────────────

const weekSchema = envSchema.extend({ weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
const loadSummary = (l: ScheduleLoad) => ({
  environnement: l.environnement,
  platform: l.platform,
  displayTimeZone: l.displayTimeZone,
  timeZoneSource: l.timeZoneSource,
  fetchedAt: l.fetchedAt,
  durationMs: l.durationMs,
  statuses: l.statuses,
  count: l.items.length,
});

visualizersRouter.get(
  "/schedules/environments",
  asyncHandler(async (_req, res) => {
    res.json(await scheduleEnvironments());
  })
);

/** Appels du catalogue attendus pour la plateforme de la Solution ; pour Saviynt, le contrôle SQL à créer. */
visualizersRouter.get(
  "/schedules/readiness",
  asyncHandler(async (req, res) => {
    const { solutionId } = solutionSchema.parse(req.query);
    res.json(await scheduleReadiness(solutionId));
  })
);

visualizersRouter.post(
  "/schedules/install",
  asyncHandler(async (req, res) => {
    const { solutionId } = solutionSchema.parse(req.body);
    res.json(await installSchedulePack(solutionId));
  })
);

/** Lit les planifications du tenant (gardées en mémoire) ; les semaines se calculent ensuite à la demande. */
visualizersRouter.post(
  "/schedules/load",
  asyncHandler(async (req, res) => {
    const { environnementId } = envSchema.parse(req.body);
    res.json(loadSummary(await loadSchedules(environnementId)));
  })
);

visualizersRouter.get(
  "/schedules/load",
  asyncHandler(async (req, res) => {
    const { environnementId } = envSchema.parse(req.query);
    const l = lastScheduleLoad(environnementId);
    res.json(l ? loadSummary(l) : null);
  })
);

visualizersRouter.get(
  "/schedules/week",
  asyncHandler(async (req, res) => {
    const { environnementId, weekStart } = weekSchema.parse(req.query);
    res.json(scheduleWeek(environnementId, weekStart));
  })
);
