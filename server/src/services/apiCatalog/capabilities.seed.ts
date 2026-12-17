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
  key: string;
  label: string;
  description: string;
  kind: (typeof CAPABILITY_KINDS)[number];
  contract: CapabilityContract;
};

export const DEFAULT_CAPABILITIES: DefaultCapability[] = [
  {
    key: "health.probe",
    label: "Health probe",
    description: "Test call confirming that a real API call succeeds after authentication.",
    kind: "scalar",
    contract: { fields: [{ key: "ok", label: "Available", type: "boolean", required: true }] },
  },
  {
    key: "sources.list",
    label: "Source list",
    description: "Lists the sources / connectors configured on the tenant.",
    kind: "collection",
    contract: {
      fields: [
        { key: "id", label: "Identifier", type: "string", required: true },
        { key: "name", label: "Name", type: "string", required: true },
        { key: "status", label: "Status", type: "string", required: false },
        { key: "type", label: "Type", type: "string", required: false },
      ],
    },
  },
  {
    key: "sources.get",
    label: "Source details",
    description: "Returns the details of a source identified by its id.",
    kind: "item",
    contract: {
      fields: [
        { key: "id", label: "Identifier", type: "string", required: true },
        { key: "name", label: "Name", type: "string", required: true },
        { key: "status", label: "Status", type: "string", required: false },
        { key: "type", label: "Type", type: "string", required: false },
        { key: "raw", label: "Raw object", type: "object", required: false },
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
      key: capability.key,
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
    console.error("Could not seed the default capabilities:", err);
  });
}
