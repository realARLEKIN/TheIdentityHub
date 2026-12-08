import path from "node:path";
import crypto from "node:crypto";
import { Router } from "express";
import multer from "multer";
import { env } from "../config/env";
import { badRequest } from "../lib/httpError";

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
      cb(badRequest(`Extension non autorisée : ${ext}`));
      return;
    }
    cb(null, true);
  },
});

uploadsRouter.post("/logo", upload.single("file"), (req, res) => {
  if (!req.file) throw badRequest("Fichier manquant");
  res.status(201).json({ path: `/uploads/${req.file.filename}` });
});
