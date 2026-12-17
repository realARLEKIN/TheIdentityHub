import { createHash } from "node:crypto";
import { z } from "zod";
import { packageSchema } from "./exportImport.schema";

/**
 * Pack du marché : un manifeste (nom, version, éditeur) autour d'un package d'export ordinaire,
 * installé par l'import (aperçu, décisions de conflit). Jamais de client ni d'environnement :
 * un pack porte de la configuration (méthodes d'authentification, Solutions, appels, tableaux de
 * bord, procédures…), pas les données d'un client.
 */
export const PACK_FORMAT = "identityhub-pack" as const;
export const PACK_INDEX_FORMAT = "identityhub-pack-index" as const;

export const packManifestSchema = z.object({
  key: z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}$/, "Key: lowercase letters, digits and hyphens"),
  name: z.string().trim().min(1).max(80),
  version: z.string().regex(/^\d+\.\d+\.\d+$/, "Version x.y.z"),
  publisher: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).default(""),
  platform: z.string().trim().min(1).max(40).optional(),
  tags: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
});
export type PackManifest = z.infer<typeof packManifestSchema>;

export const packSchema = z
  .object({ format: z.literal(PACK_FORMAT), manifest: packManifestSchema, package: packageSchema })
  .superRefine((p, ctx) => {
    if (p.package.clients.length || p.package.environments.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Un pack ne contient ni client ni environnement", path: ["package"] });
    }
  });
export type Pack = z.infer<typeof packSchema>;

/** Ce que contient un pack, montré sur sa carte sans le télécharger. */
const contentsSchema = z.object({
  solutions: z.number().int().min(0),
  requests: z.number().int().min(0),
  dashboards: z.number().int().min(0),
  procedures: z.number().int().min(0),
  bulkScenarios: z.number().int().min(0),
});

export const packIndexEntrySchema = packManifestSchema.extend({
  // Chemin relatif à l'index, sans remontée : le pack reste dans le dossier du registre.
  path: z
    .string()
    .regex(/^[\w-]+(\/[\w.-]+)*\.json$/)
    .refine((p) => !p.split("/").includes(".."), "Relative path without \"..\""),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  contents: contentsSchema,
});
export type PackIndexEntry = z.infer<typeof packIndexEntrySchema>;

export const packIndexSchema = z.object({
  format: z.literal(PACK_INDEX_FORMAT),
  packs: z.array(packIndexEntrySchema).max(500),
});

/** Compare deux versions x.y.z : négatif, nul ou positif. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

export const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

/** Index d'un registre à partir de ses fichiers de packs (chemin relatif, texte brut). */
export function buildPackIndex(files: { path: string; text: string }[]) {
  const packs = files.map(({ path, text }) => {
    const pack = packSchema.parse(JSON.parse(text));
    const p = pack.package;
    return packIndexEntrySchema.parse({
      ...pack.manifest,
      path,
      sha256: sha256(text),
      contents: {
        solutions: p.solutions.length,
        requests: p.apiRequests?.length ?? 0,
        dashboards: p.dashboards?.length ?? 0,
        procedures: p.procedures?.length ?? 0,
        bulkScenarios: p.bulkScenarios?.length ?? 0,
      },
    });
  });
  const keys = packs.map((p) => p.key);
  const dup = keys.find((k, i) => keys.indexOf(k) !== i);
  if (dup) throw new Error(`Duplicate pack key: ${dup}`);
  return { format: PACK_INDEX_FORMAT, packs: packs.sort((a, b) => a.name.localeCompare(b.name)) };
}
