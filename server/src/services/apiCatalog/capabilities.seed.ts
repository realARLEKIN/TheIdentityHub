import { prisma } from "../../lib/prisma";
import { CAPABILITY_KINDS, type CapabilityContract } from "../../schemas/apiCatalog.schema";

/**
 * Capabilities proposées par défaut, semées UNIQUEMENT à la toute première
 * initialisation (référentiel vide).
 *
 * Une capability est un contrat de sortie : les features consomment une clé
 * (`sources.list`), jamais un id de requête. Le référentiel appartient à
 * l'utilisateur : toutes les entrées sont éditables et supprimables, et une
 * suppression est définitive — d'où le semis « si vide » et non un upsert à
 * chaque démarrage, qui ressusciterait ce que l'utilisateur a retiré.
 */

type DefaultCapability = {
  cle: string;
  label: string;
  description: string;
  kind: (typeof CAPABILITY_KINDS)[number];
  contract: CapabilityContract;
};

export const DEFAULT_CAPABILITIES: DefaultCapability[] = [
  {
    cle: "health.probe",
    label: "Sonde de santé",
    description: "Appel de test confirmant qu'un appel API réel aboutit après authentification.",
    kind: "scalar",
    contract: { fields: [{ cle: "ok", label: "Disponible", type: "boolean", required: true }] },
  },
  {
    cle: "sources.list",
    label: "Liste des sources",
    description: "Énumère les sources / connecteurs configurés sur le tenant.",
    kind: "collection",
    contract: {
      fields: [
        { cle: "id", label: "Identifiant", type: "string", required: true },
        { cle: "name", label: "Nom", type: "string", required: true },
        { cle: "status", label: "Statut", type: "string", required: false },
        { cle: "type", label: "Type", type: "string", required: false },
      ],
    },
  },
  {
    cle: "sources.get",
    label: "Détail d'une source",
    description: "Retourne le détail d'une source identifiée par son id.",
    kind: "item",
    contract: {
      fields: [
        { cle: "id", label: "Identifiant", type: "string", required: true },
        { cle: "name", label: "Nom", type: "string", required: true },
        { cle: "status", label: "Statut", type: "string", required: false },
        { cle: "type", label: "Type", type: "string", required: false },
        { cle: "raw", label: "Objet brut", type: "object", required: false },
      ],
    },
  },
];

/**
 * Sème les capabilities par défaut si et seulement si le référentiel est vide.
 *
 * Volontairement PAS un upsert par clé : l'utilisateur choisit son référentiel, et une
 * capability qu'il a supprimée ne doit jamais réapparaître au redémarrage suivant.
 * Ne fait jamais échouer le démarrage : une base momentanément indisponible ne
 * doit pas empêcher l'application de se lancer.
 */
export async function seedDefaultCapabilities(): Promise<void> {
  const existing = await prisma.apiCapability.count();
  if (existing > 0) return;

  await prisma.apiCapability.createMany({
    data: DEFAULT_CAPABILITIES.map((capability) => ({
      cle: capability.cle,
      label: capability.label,
      description: capability.description,
      kind: capability.kind,
      contract: JSON.stringify(capability.contract),
    })),
  });
}

/** Enveloppe non bloquante utilisée au démarrage de l'application. */
export function seedDefaultCapabilitiesSafe(): void {
  seedDefaultCapabilities().catch((err) => {
    console.error("Seed des capabilities par défaut impossible :", err);
  });
}
