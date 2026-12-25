import { ISC_COMPARATOR_PACK, type CatalogEntry } from "../comparator/packs";
import { f, paged, req } from "../visualizers/isc/starterPack";

export const SPECIFICATIONS_FOLDER = "Specifications";
export const MANAGED_CLIENTS_KEY = "isc.managedClients.list";

/** Lus pour les événements de cycle de vie, avec la même définition que le comparateur. */
export const LIFECYCLE_KEYS = { states: "isc.lifecycleStates.list", roles: "isc.roles.list", workflows: "isc.workflows.list" } as const;

/**
 * Seul appel propre aux spécifications : les appliances virtuelles. Les autres sont partagés avec
 * le comparateur ; le reste (sources, profils, transforms) vient du chargement du modèle d'identité.
 *
 * Jamais de champ `raw` ici : chaque appliance porte un `secret` dans la réponse d'ISC. Les noms
 * de clusters viennent des sources : la liste des clusters refuse les jetons d'API client.
 */
export const SPECIFICATIONS_PACK: CatalogEntry[] = [
  {
    capability: {
      key: MANAGED_CLIENTS_KEY,
      label: "ISC — Virtual appliances",
      description: "Virtual appliances of the tenant: name, address and cluster. Never their secret.",
      kind: "collection",
      contract: { fields: [f("name"), f("clusterId"), f("ipAddress"), f("type")] },
    },
    request: req("ISC - List virtual appliances", "Virtual appliances of the tenant (paginated). Needs the idn:remote-client:read scope and an ORG_ADMIN owner.", "GET", "/managed-clients/v1", {
      pagination: paged,
      mapping: { name: "name", clusterId: "clusterId", ipAddress: "ipAddress", type: "type" },
    }),
  },
  ...ISC_COMPARATOR_PACK.catalog.filter((e) => (Object.values(LIFECYCLE_KEYS) as string[]).includes(e.capability.key)),
];
