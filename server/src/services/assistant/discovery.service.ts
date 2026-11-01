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
  environnementId: z.string().trim().min(1),
  /** Requête ou séquence à échantillonner ; à défaut, la première qui implémente la capability sur la solution de l'environnement. */
  implementerId: z.string().trim().min(1).optional(),
  /** Paramètres de la requête échantillonnée, s'il en faut. */
  inputs: z.record(z.string(), z.unknown()).default({}),
});

export type Implementeur = {
  id: string;
  nom: string;
  type: "request" | "sequence";
  /** `GET /v3/sources` pour une requête, null pour une séquence. */
  appel: string | null;
  confirmation: boolean;
};

export type CibleDecouverte = {
  capability: { id: string; cle: string; label: string; fields: ChampContrat[] };
  implementeur: Implementeur;
  environnement: { id: string; label: string };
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
): Promise<{ erreurs: string[]; cible?: CibleDecouverte }> {
  const erreurs: string[] = [];
  const parse = discoverDataSchema.safeParse(brut);
  if (!parse.success) return { erreurs: parse.error.issues.map((i) => `${i.path.join(".") || "(racine)"} : ${i.message}`) };
  const data = parse.data;
  if (!capabilityId) return { erreurs: ["une découverte doit désigner une capability existante par son « id »"] };

  const capability = await prisma.apiCapability.findUnique({
    where: { id: capabilityId },
    include: { requests: { orderBy: [{ ordre: "asc" }, { nom: "asc" }] }, sequences: { orderBy: [{ ordre: "asc" }, { nom: "asc" }] } },
  });
  if (!capability) return { erreurs: [`aucune capability d'id ${capabilityId}`] };

  const environnement = await prisma.environnement.findUnique({ where: { id: data.environnementId }, include: { client: true } });
  if (!environnement) return { erreurs: [`aucun environnement d'id ${data.environnementId}`] };
  if (!environnement.actif) erreurs.push("l'environnement est désactivé");

  const confirmMethods = await getConfirmMethods();
  const depuisRequete = (r: { id: string; nom: string; method: string; pathTemplate: string; requiresConfirmation: boolean | null }): Implementeur => ({
    id: r.id,
    nom: r.nom,
    type: "request",
    appel: `${r.method} ${r.pathTemplate}`,
    confirmation: resolveRequiresConfirmation(r.method, r.requiresConfirmation, confirmMethods),
  });

  let implementeur: Implementeur | undefined;
  let solutionId: string | undefined;
  if (data.implementerId) {
    // Pas besoin du lien à la capability pour échantillonner (même règle que l'écran Capabilities).
    const r = await prisma.apiRequest.findUnique({ where: { id: data.implementerId } });
    const s = r ? null : await prisma.apiSequence.findUnique({ where: { id: data.implementerId } });
    if (r) {
      implementeur = depuisRequete(r);
      solutionId = r.solutionId;
    } else if (s) {
      implementeur = { id: s.id, nom: s.nom, type: "sequence", appel: null, confirmation: false };
      solutionId = s.solutionId;
    } else erreurs.push(`aucune requête ni séquence d'id ${data.implementerId}`);
  } else {
    const r = capability.requests.find((x) => x.solutionId === environnement.solutionId);
    const s = r ? undefined : capability.sequences.find((x) => x.solutionId === environnement.solutionId);
    if (r) implementeur = depuisRequete(r);
    else if (s) implementeur = { id: s.id, nom: s.nom, type: "sequence", appel: null, confirmation: false };
    else erreurs.push(`aucune requête ni séquence n'implémente « ${capability.cle} » pour la solution de cet environnement`);
    solutionId = environnement.solutionId;
  }
  if (implementeur && solutionId !== environnement.solutionId) {
    erreurs.push(`« ${implementeur.nom} » n'appartient pas à la solution de l'environnement ciblé`);
  }
  if (!implementeur) return { erreurs };

  return {
    erreurs,
    cible: {
      capability: { id: capability.id, cle: capability.cle, label: capability.label, fields: lireContrat(capability.contract) },
      implementeur,
      environnement: { id: environnement.id, label: `${environnement.client.nom} · ${environnement.classification} (${environnement.nomTenant})` },
    },
  };
}

/** Mapping d'extraction d'une requête (une séquence n'en a pas en propre). */
async function mappingDe(implementeur: Implementeur): Promise<Record<string, string>> {
  if (implementeur.type !== "request") return {};
  const r = await prisma.apiRequest.findUnique({ where: { id: implementeur.id }, select: { extraction: true } });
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

async function appel(base: string, methode: string, chemin: string, corps: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`${base}${chemin}`, { method: methode, headers: entetes(), body: JSON.stringify(corps) });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error([json.error, json.message].filter(Boolean).map(String).join(" — ") || res.statusText);
  return json;
}

/**
 * Lance l'échantillonnage. Le clic sur la carte, qui affiche l'appel et l'environnement, vaut
 * confirmation : c'est l'équivalent du « Confirmer » de l'outil manuel.
 */
export async function lancerDecouverte(base: string, cible: CibleDecouverte, inputs: Record<string, unknown>): Promise<ResultatDecouverte> {
  const source = cible.implementeur.type === "sequence" ? { sequenceId: cible.implementeur.id } : { requestId: cible.implementeur.id };
  const detection = (await appel(base, "POST", "/api/api-catalog/detect-fields", {
    ...source,
    environnementId: cible.environnement.id,
    inputs,
    confirmed: true,
  })) as { fields?: ChampDetecte[]; sampledItems?: number; rootPathUsed?: string };

  const { nouveaux, absents } = comparerChamps(cible.capability.fields, detection.fields ?? [], await mappingDe(cible.implementeur));
  return {
    implementeurId: cible.implementeur.id,
    implementeurType: cible.implementeur.type,
    implementeurNom: cible.implementeur.nom,
    environnement: cible.environnement.label,
    rootPathUsed: detection.rootPathUsed ?? "",
    sampledItems: detection.sampledItems ?? 0,
    nouveaux,
    // Sans élément échantillonné, « absent » ne veut rien dire.
    absents: (detection.sampledItems ?? 0) > 0 ? absents : [],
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
  decouverte: ResultatDecouverte,
  cles: string[]
): Promise<string[]> {
  const capability = await prisma.apiCapability.findUnique({ where: { id: capabilityId } });
  if (!capability) throw new Error(`aucune capability d'id ${capabilityId}`);
  const fields = lireContrat(capability.contract);
  const auContrat = new Set(fields.map((f) => f.cle.toLowerCase()));
  const choisis = decouverte.nouveaux.filter((f) => cles.includes(f.cle) && !auContrat.has(f.cle.toLowerCase()));
  if (!choisis.length) return [];

  await appel(base, "PUT", `/api/api-catalog/capabilities/${capabilityId}`, {
    contract: { fields: [...fields, ...choisis.map((f) => ({ cle: f.cle, label: f.cle, type: f.type, required: false }))] },
  });

  if (decouverte.implementeurType === "request") {
    const requete = await prisma.apiRequest.findUnique({ where: { id: decouverte.implementeurId } });
    if (requete) {
      let extraction: { rootPath?: string; mapping?: Record<string, string> } = {};
      try {
        extraction = JSON.parse(requete.extraction);
      } catch {
        /* extraction illisible : on repart d'un mapping vide */
      }
      const mapping = { ...(extraction.mapping ?? {}) };
      for (const f of choisis) if (!mapping[f.cle]?.trim()) mapping[f.cle] = f.cle;
      await appel(base, "PUT", `/api/api-catalog/requests/${requete.id}`, {
        extraction: { ...extraction, rootPath: decouverte.rootPathUsed, mapping },
      });
    }
  }
  return choisis.map((f) => f.cle);
}
