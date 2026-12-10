import type { NextFunction, Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { reglagesAssistant } from "../services/assistant/assistantSettings.service";

/**
 * Journal des activités de configuration — matière première de l'assistant.
 *
 * Chaque écriture RÉUSSIE sur l'API (création, modification, suppression, exécution) laisse une
 * ligne : méthode, route normalisée et nom de l'objet touché. C'est ce qui permet à l'assistant de
 * savoir « sur quoi » travaille le configurateur, et de proposer la suite logique.
 *
 * Ce qui n'est JAMAIS retenu : le corps de la requête (il porte des credentials à la création
 * d'un environnement, des valeurs de paramètres à l'exécution) et le corps de la réponse au-delà
 * de son seul champ de nom.
 */

const METHODES_ECRITURE = new Set(["POST", "PUT", "PATCH", "DELETE"]);
/** Routes exclues : celles de l'assistant lui-même (il ne doit pas se raconter ses propres messages). */
const EXCLUSIONS = [
  /^\/api\/assistant(\/|$)/,
  // Comparateur : lectures en POST (inventaire, objets, diff, aperçu) — seules les écritures comptent.
  /^\/api\/comparator\/(inventory|objects|diff|align\/preview)$/,
];
/** Rétention : le journal sert de mémoire récente, pas d'archive. */
const LIGNES_MAX = 2_000;

/** cuid (`c` + 24 caractères) ou UUID : identifiants remplacés par `:id`. */
const IDENTIFIANT = /^(c[a-z0-9]{20,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function normaliserRoute(chemin: string): string {
  return chemin
    .replace(/^\/api\/?/, "")
    .split("/")
    .filter(Boolean)
    .map((s) => (IDENTIFIANT.test(s) ? ":id" : s))
    .join("/");
}

/** Seul le NOM de l'objet est extrait de la réponse — jamais rien d'autre. */
export function libelleDe(corps: unknown): string | null {
  if (!corps || typeof corps !== "object" || Array.isArray(corps)) return null;
  const o = corps as Record<string, unknown>;
  for (const key of ["name", "title", "label", "key", "tenantName"]) {
    const v = o[key];
    if (typeof v === "string" && v.trim()) return v.trim().slice(0, 160);
  }
  return null;
}

let ecritures = 0;

export function activityLog(req: Request, res: Response, next: NextFunction) {
  if (!METHODES_ECRITURE.has(req.method) || !req.path.startsWith("/api/") || EXCLUSIONS.some((r) => r.test(req.path))) {
    return next();
  }

  let label: string | null = null;
  const json = res.json.bind(res);
  res.json = (corps: unknown) => {
    label = libelleDe(corps);
    return json(corps);
  };

  res.on("finish", () => {
    if (res.statusCode >= 400) return;
    void (async () => {
      const reglages = await reglagesAssistant();
      if (!reglages.active || !reglages.activityLogEnabled) return;
      await prisma.activityLog.create({
        data: { method: req.method, route: normaliserRoute(req.originalUrl.split("?")[0]), label, status: res.statusCode },
      });
      // Purge de temps en temps plutôt qu'à chaque écriture.
      if (++ecritures % 100 === 0) {
        const seuil = await prisma.activityLog.findMany({ orderBy: { createdAt: "desc" }, skip: LIGNES_MAX, take: 1, select: { createdAt: true } });
        if (seuil[0]) await prisma.activityLog.deleteMany({ where: { createdAt: { lte: seuil[0].createdAt } } });
      }
    })().catch((err) => console.error("Journal d'activité :", err));
  });

  next();
}
