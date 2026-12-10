import { z } from "zod";
import { env } from "../../config/env";
import { prisma } from "../../lib/prisma";
import { getConfirmMethods } from "../appSettings.service";
import { resolveRequiresConfirmation } from "../apiCatalog/validation";
import { comparerChamps, type ChampContrat, type ChampDetecte, type ResultatDecouverte } from "./discovery.logic";

export { comparerChamps, resumeDecouverte, type ResultatDecouverte } from "./discovery.logic";

/**
 * Découverte des champs d'une capability, proposée par l'assistant (`op: "discover"`).
 *
 * Même mécanique que l'outil « Détecter les champs » de l'écran Capabilities : on échantillonne
 * une requête (ou séquence) qui implémente la capability sur un environnement, via la route
 * `/api/api-catalog/detect-fields` de l'application (garde-fous, journal, confirmation). Seuls les
 * noms de champ et leur type reviennent, jamais les valeurs. Rien n'est écrit par la découverte :
 * l'ajout au contrat est un second clic, dans la carte.
 */

export const discoverDataSchema = z.object({
  environmentId: z.string().trim().min(1),
  /** Requête ou séquence à échantillonner ; à défaut, la première qui implémente la capability sur la solution de l'environnement. */
  implementerId: z.string().trim().min(1).optional(),
  /** Paramètres de la requête échantillonnée, s'il en faut. */
  inputs: z.record(z.string(), z.unknown()).default({}),
});

export type Implementeur = {
  id: string;
  name: string;
  type: "request" | "sequence";
  /** `GET /v3/sources` pour une requête, null pour une séquence. */
  call: string | null;
  confirmation: boolean;
};

export type CibleDecouverte = {
  capability: { id: string; key: string; label: string; fields: ChampContrat[] };
  implementer: Implementeur;
  environment: { id: string; label: string };
};

function lireContrat(raw: string): ChampContrat[] {
  try {
    const v = JSON.parse(raw) as { fields?: ChampContrat[] };
    return Array.isArray(v.fields) ? v.fields : [];
  } catch {
    return [];
  }
}

/** Résout la capability, l'implémenteur et l'environnement ; les erreurs bloquent la carte. */
export async function resoudreDecouverte(
  capabilityId: string | undefined,
  brut: Record<string, unknown>
): Promise<{ errors: string[]; cible?: CibleDecouverte }> {
  const errors: string[] = [];
  const parse = discoverDataSchema.safeParse(brut);
  if (!parse.success) return { errors: parse.error.issues.map((i) => `${i.path.join(".") || "(racine)"} : ${i.message}`) };
  const data = parse.data;
  if (!capabilityId) return { errors: ["une découverte doit désigner une capability existante par son « id »"] };

  const capability = await prisma.apiCapability.findUnique({
    where: { id: capabilityId },
    include: { requests: { orderBy: [{ position: "asc" }, { name: "asc" }] }, sequences: { orderBy: [{ position: "asc" }, { name: "asc" }] } },
  });
  if (!capability) return { errors: [`aucune capability d'id ${capabilityId}`] };

  const environment = await prisma.environment.findUnique({ where: { id: data.environmentId }, include: { client: true } });
  if (!environment) return { errors: [`aucun environnement d'id ${data.environmentId}`] };
  if (!environment.active) errors.push("l'environnement est désactivé");

  const confirmMethods = await getConfirmMethods();
  const depuisRequete = (r: { id: string; name: string; method: string; pathTemplate: string; requiresConfirmation: boolean | null }): Implementeur => ({
    id: r.id,
    name: r.name,
    type: "request",
    call: `${r.method} ${r.pathTemplate}`,
    confirmation: resolveRequiresConfirmation(r.method, r.requiresConfirmation, confirmMethods),
  });

  let implementer: Implementeur | undefined;
  let solutionId: string | undefined;
  if (data.implementerId) {
    // Pas besoin du lien à la capability pour échantillonner (même règle que l'écran Capabilities).
    const r = await prisma.apiRequest.findUnique({ where: { id: data.implementerId } });
    const s = r ? null : await prisma.apiSequence.findUnique({ where: { id: data.implementerId } });
    if (r) {
      implementer = depuisRequete(r);
      solutionId = r.solutionId;
    } else if (s) {
      implementer = { id: s.id, name: s.name, type: "sequence", call: null, confirmation: false };
      solutionId = s.solutionId;
    } else errors.push(`aucune requête ni séquence d'id ${data.implementerId}`);
  } else {
    const r = capability.requests.find((x) => x.solutionId === environment.solutionId);
    const s = r ? undefined : capability.sequences.find((x) => x.solutionId === environment.solutionId);
    if (r) implementer = depuisRequete(r);
    else if (s) implementer = { id: s.id, name: s.name, type: "sequence", call: null, confirmation: false };
    else errors.push(`aucune requête ni séquence n'implémente « ${capability.key} » pour la solution de cet environnement`);
    solutionId = environment.solutionId;
  }
  if (implementer && solutionId !== environment.solutionId) {
    errors.push(`« ${implementer.name} » n'appartient pas à la solution de l'environnement ciblé`);
  }
  if (!implementer) return { errors };

  return {
    errors,
    cible: {
      capability: { id: capability.id, key: capability.key, label: capability.label, fields: lireContrat(capability.contract) },
      implementer,
      environment: { id: environment.id, label: `${environment.client.name} · ${environment.classification} (${environment.tenantName})` },
    },
  };
}

/** Mapping d'extraction d'une requête (une séquence n'en a pas en propre). */
async function mappingDe(implementer: Implementeur): Promise<Record<string, string>> {
  if (implementer.type !== "request") return {};
  const r = await prisma.apiRequest.findUnique({ where: { id: implementer.id }, select: { extraction: true } });
  try {
    return (JSON.parse(r?.extraction ?? "{}") as { mapping?: Record<string, string> }).mapping ?? {};
  } catch {
    return {};
  }
}

const entetes = () => ({
  "Content-Type": "application/json",
  ...(env.ACCESS_TOKEN ? { Authorization: `Bearer ${env.ACCESS_TOKEN}` } : {}),
});

async function call(base: string, method: string, chemin: string, corps: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`${base}${chemin}`, { method: method, headers: entetes(), body: JSON.stringify(corps) });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error([json.error, json.message].filter(Boolean).map(String).join(" — ") || res.statusText);
  return json;
}

/**
 * Lance l'échantillonnage. Le clic sur la carte, qui affiche l'appel et l'environnement, vaut
 * confirmation : c'est l'équivalent du « Confirmer » de l'outil manuel.
 */
export async function lancerDecouverte(base: string, cible: CibleDecouverte, inputs: Record<string, unknown>): Promise<ResultatDecouverte> {
  const source = cible.implementer.type === "sequence" ? { sequenceId: cible.implementer.id } : { requestId: cible.implementer.id };
  const detection = (await call(base, "POST", "/api/api-catalog/detect-fields", {
    ...source,
    environmentId: cible.environment.id,
    inputs,
    confirmed: true,
  })) as { fields?: ChampDetecte[]; sampledItems?: number; rootPathUsed?: string };

  const { newFields, missingFields } = comparerChamps(cible.capability.fields, detection.fields ?? [], await mappingDe(cible.implementer));
  return {
    implementerId: cible.implementer.id,
    implementerType: cible.implementer.type,
    implementerName: cible.implementer.name,
    environment: cible.environment.label,
    rootPathUsed: detection.rootPathUsed ?? "",
    sampledItems: detection.sampledItems ?? 0,
    newFields,
    // Sans élément échantillonné, « absent » ne veut rien dire.
    missingFields: (detection.sampledItems ?? 0) > 0 ? missingFields : [],
  };
}

/**
 * Ajoute au contrat les champs découverts choisis, en facultatif (un champ obligatoire
 * casserait les autres implémentations, qui ne le mappent pas encore), et complète le mapping
 * d'extraction de la requête échantillonnée avec le chemin qui les a produits.
 */
export async function ajouterChampsDecouverts(
  base: string,
  capabilityId: string,
  discovery: ResultatDecouverte,
  cles: string[]
): Promise<string[]> {
  const capability = await prisma.apiCapability.findUnique({ where: { id: capabilityId } });
  if (!capability) throw new Error(`aucune capability d'id ${capabilityId}`);
  const fields = lireContrat(capability.contract);
  const auContrat = new Set(fields.map((f) => f.key.toLowerCase()));
  const choisis = discovery.newFields.filter((f) => cles.includes(f.key) && !auContrat.has(f.key.toLowerCase()));
  if (!choisis.length) return [];

  await call(base, "PUT", `/api/api-catalog/capabilities/${capabilityId}`, {
    contract: { fields: [...fields, ...choisis.map((f) => ({ key: f.key, label: f.key, type: f.type, required: false }))] },
  });

  if (discovery.implementerType === "request") {
    const requete = await prisma.apiRequest.findUnique({ where: { id: discovery.implementerId } });
    if (requete) {
      let extraction: { rootPath?: string; mapping?: Record<string, string> } = {};
      try {
        extraction = JSON.parse(requete.extraction);
      } catch {
        /* extraction illisible : on repart d'un mapping vide */
      }
      const mapping = { ...(extraction.mapping ?? {}) };
      for (const f of choisis) if (!mapping[f.key]?.trim()) mapping[f.key] = f.key;
      await call(base, "PUT", `/api/api-catalog/requests/${requete.id}`, {
        extraction: { ...extraction, rootPath: discovery.rootPathUsed, mapping },
      });
    }
  }
  return choisis.map((f) => f.key);
}
