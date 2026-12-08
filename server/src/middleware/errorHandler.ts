import { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { HttpError } from "../lib/httpError";

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: "Validation invalide", details: err.flatten() });
  }

  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, ...(err.i18n ? { i18n: err.i18n } : {}) });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Ressource introuvable" });
    }
    if (err.code === "P2003") {
      return res.status(409).json({ error: "Référence invalide (clé étrangère)" });
    }
    // Table ou colonne absente : base pas encore migrée (ex. serveur lancé avant un pull).
    if (err.code === "P2021" || err.code === "P2022") {
      console.error(err);
      return res.status(503).json({
        error: "Base de données pas à jour : redémarrez le serveur pour appliquer les migrations",
        i18n: { key: "common.dbOutdated" },
      });
    }
    if (err.code === "P2002") {
      return res.status(409).json({ error: "Un enregistrement identique existe déjà (contrainte d'unicité)" });
    }
  }

  console.error(err);
  return res.status(500).json({ error: "Erreur interne", i18n: { key: "common.internalError" } });
}
