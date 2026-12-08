import path from "node:path";
import crypto from "node:crypto";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { env } from "../config/env";
import { badRequest } from "../lib/httpError";
import { msg } from "../lib/i18nMessage";

export const uploadsRouter = Router();

const ALLOWED_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".svg", ".webp"]);
const MAX_SIZE_BYTES = 2 * 1024 * 1024;

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, env.UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(badRequest(`Extension non autorisée : ${ext}`, msg("uploads.errors.extension", { ext: ext || "—" })));
      return;
    }
    cb(null, true);
  },
});

/** Erreurs de multer (fichier trop gros…) : 400 lisible plutôt que 500 « Erreur interne ». */
const recevoirLogo: RequestHandler = (req, res, next) =>
  upload.single("file")(req, res, (err: unknown) => {
    if (!(err instanceof multer.MulterError)) return next(err);
    if (err.code === "LIMIT_FILE_SIZE") {
      return next(badRequest("Fichier trop volumineux", msg("uploads.errors.tooLarge", { max: MAX_SIZE_BYTES / 1024 / 1024 })));
    }
    next(badRequest(err.message));
  });

uploadsRouter.post("/logo", recevoirLogo, (req, res) => {
  if (!req.file) throw badRequest("Fichier manquant", msg("uploads.errors.missing"));
  res.status(201).json({ path: `/uploads/${req.file.filename}` });
});
