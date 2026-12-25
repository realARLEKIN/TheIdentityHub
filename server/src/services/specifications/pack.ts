import { ISC_COMPARATOR_PACK, type CatalogEntry } from "../comparator/packs";
import { f, paged, req } from "../visualizers/isc/starterPack";

export const SPECIFICATIONS_FOLDER = "Specifications";
export const MANAGED_CLIENTS_KEY = "isc.managedClients.list";
export const MANAGED_CLIENT_STATUS_KEY = "isc.managedClients.status";

/** Lus pour les événements de cycle de vie, avec la même définition que le comparateur. */
export const LIFECYCLE_KEYS = { states: "isc.lifecycleStates.list", roles: "isc.roles.list", workflows: "isc.workflows.list" } as const;

/**
 * Appels propres aux spécifications : les appliances virtuelles et leur état. Les autres sont partagés avec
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
      description: "Virtual appliances of the tenant: name, description, address and cluster. Never their secret.",
      kind: "collection",
      contract: { fields: [f("id"), f("name"), f("description"), f("clusterId"), f("ipAddress"), f("type")] },
    },
    request: req("ISC - List virtual appliances", "Virtual appliances of the tenant (paginated). Needs the idn:remote-client:read scope and an ORG_ADMIN owner.", "GET", "/managed-clients/v1", {
      pagination: paged,
      mapping: { id: "id", name: "name", description: "description", clusterId: "clusterId", ipAddress: "ipAddress", type: "type" },
    }),
  },
  {
    // `ipAddress` de la liste est l'adresse publique, souvent vide : l'adresse interne n'est que dans l'état.
    capability: {
      key: MANAGED_CLIENT_STATUS_KEY,
      label: "ISC — Virtual appliance address",
      description: "Internal address and host name a virtual appliance reports in its status.",
      kind: "item",
      contract: { fields: [f("internalIp"), f("hostname")] },
    },
    request: req("ISC - Virtual appliance status", "Internal IP address and host name of a virtual appliance. Needs the idn:managed-client-status:read scope.", "GET", "/managed-clients/v1/{id}/status", {
      queryParams: [{ key: "type", valueTemplate: "{type}" }],
      params: [
        { key: "id", label: "Virtual appliance ID", type: "string", required: true },
        { key: "type", label: "Type (VA, CCG…)", type: "string", required: true },
      ],
      mapping: { internalIp: "body.internal_ip", hostname: "body.hostname" },
    }),
  },
  ...ISC_COMPARATOR_PACK.catalog.filter((e) => (Object.values(LIFECYCLE_KEYS) as string[]).includes(e.capability.key)),
];
