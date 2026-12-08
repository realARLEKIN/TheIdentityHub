import { prisma } from "../../lib/prisma";
import { badRequest, notFound } from "../../lib/httpError";
import { msg } from "../../lib/i18nMessage";
import { fetchWithTimeout } from "../httpClient";
import { packIndexSchema, packSchema, sha256, type Pack, type PackIndexEntry, type PackManifest } from "../../schemas/pack.schema";

/**
 * Registre de packs : un index.json (et les fichiers des packs) publiés dans un dépôt git public.
 * Le serveur seul les télécharge (https), vérifie l'empreinte de chaque pack et le valide avec les
 * mêmes schémas que l'import ; le navigateur ne reçoit que du contenu vérifié.
 */

const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 15_000;

async function registryUrl(): Promise<string | null> {
  const s = await prisma.appSettings.findUnique({ where: { id: "default" }, select: { packRegistryUrl: true } });
  return s?.packRegistryUrl ?? null;
}

async function fetchText(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetchWithTimeout(url, { headers: { accept: "application/json" } }, TIMEOUT_MS);
  } catch {
    throw badRequest("Registre injoignable", msg("packs.errors.unreachable", { url }));
  }
  if (!res.ok) throw badRequest(`Registre : HTTP ${res.status}`, msg("packs.errors.http", { url, status: res.status }));
  if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw badRequest("Fichier trop volumineux", msg("packs.errors.tooLarge"));
  const text = await res.text();
  if (text.length > MAX_BYTES) throw badRequest("Fichier trop volumineux", msg("packs.errors.tooLarge"));
  return text;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw badRequest("JSON invalide", msg("packs.errors.invalid"));
  }
}

async function readIndex(url: string): Promise<PackIndexEntry[]> {
  const index = packIndexSchema.safeParse(parseJson(await fetchText(url)));
  if (!index.success) throw badRequest("Index de registre invalide", msg("packs.errors.invalid"));
  return index.data.packs;
}

/** Packs du registre, avec la version installée de chacun. */
export async function listRegistry() {
  const url = await registryUrl();
  const installed = await prisma.installedPack.findMany();
  if (!url) return { url: null, packs: [], installed };
  return { url, packs: await readIndex(url), installed };
}

/** Un pack du registre, vérifié (empreinte de l'index, schéma, clé et version annoncées). */
export async function getRegistryPack(key: string): Promise<Pack> {
  const url = await registryUrl();
  if (!url) throw badRequest("Aucun registre", msg("packs.errors.noRegistry"));
  const entry = (await readIndex(url)).find((p) => p.key === key);
  if (!entry) throw notFound("Pack");
  // Chemin validé par le schéma (relatif, sans « .. ») : le pack reste sous le dossier de l'index.
  const text = await fetchText(new URL(entry.path, url).href);
  if (sha256(text) !== entry.sha256) throw badRequest("Empreinte du pack différente de l'index", msg("packs.errors.checksum", { name: entry.name }));
  const pack = packSchema.safeParse(parseJson(text));
  if (!pack.success) throw badRequest("Pack invalide", msg("packs.errors.invalid"));
  if (pack.data.manifest.key !== entry.key || pack.data.manifest.version !== entry.version) {
    throw badRequest("Pack différent de l'index", msg("packs.errors.checksum", { name: entry.name }));
  }
  return pack.data;
}

/** Version installée d'un pack, notée après son import. */
export async function recordInstalled(m: Pick<PackManifest, "key" | "name" | "version">) {
  await prisma.installedPack.upsert({
    where: { key: m.key },
    create: { key: m.key, name: m.name, version: m.version },
    update: { name: m.name, version: m.version, installedAt: new Date() },
  });
}
