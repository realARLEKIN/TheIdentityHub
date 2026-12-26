import type { AuthDefinition } from "../../schemas/authDefinition.schema";
import { ISC_PACK_FOLDER, ISC_STARTER_PACK } from "../visualizers/isc/starterPack";
import { COMPARATOR_PACKS, type CatalogEntry } from "../comparator/packs";
import { SAVIYNT_SPECIFICATIONS_PACK, SPECIFICATIONS_FOLDER, SPECIFICATIONS_PACK } from "../specifications/pack";
import { SCHEDULE_PACKS, SCHEDULES_FOLDER } from "../visualizers/schedules/pack";

/**
 * Kits de plateforme : tout ce qu'il faut pour démarrer sur une plateforme en une seule action —
 * méthode d'authentification, Solution, et les appels du catalogue de CHAQUE fonctionnalité qui
 * sait s'en servir (visualiseur, comparateur, agenda des planifications), avec leurs dossiers et types d'objets.
 *
 * Aucune donnée de client n'est créée : les environnements (tenant, identifiants) restent à saisir.
 */

/** Dossier des appels utilisés par plusieurs fonctionnalités : posés une fois, partagés. */
export const SHARED_FOLDER = "Shared calls";

export type KitKey = "isc" | "saviynt";

export type KitFeature = {
  key: "visualizer" | "comparator" | "schedules" | "specifications";
  /** Dossier du catalogue où la fonctionnalité range ses appels. */
  folder: string;
  catalog: CatalogEntry[];
};

export type Kit = {
  key: KitKey;
  label: string;
  solution: { name: string; formatUrlTenant: string; formatUrlApi: string; visualizer?: "isc-identity" };
  authMethod: { name: string; definition: AuthDefinition };
  features: KitFeature[];
};

const catalogOf = (entries: CatalogEntry[]): CatalogEntry[] => entries.map((e) => ({ capability: e.capability, request: e.request }));

const bearer = { header: "Authorization", value_template: "Bearer {access_token}" };

export const KITS: Record<KitKey, Kit> = {
  isc: {
    key: "isc",
    label: "SailPoint ISC",
    // {demo} : « -demo » pour un tenant de démonstration (identitynow-demo.com), vide sinon.
    solution: { name: "SailPoint ISC", formatUrlTenant: "https://{tenant}.identitynow{demo}.com", formatUrlApi: "https://{tenant}.api.identitynow{demo}.com", visualizer: "isc-identity" },
    authMethod: {
      name: "SailPoint ISC — OAuth client credentials",
      definition: {
        fields: [
          { key: "client_id", label: "Client ID", secret: false },
          { key: "client_secret", label: "Client secret", secret: true },
        ],
        mode: "token_request",
        token_request: { method: "POST", path: "/oauth/token", headers: [], body_type: "form_urlencoded", body_template: "grant_type=client_credentials&client_id={client_id}&client_secret={client_secret}" },
        token_extraction: { token_path: "access_token", expires_in_path: "expires_in", default_ttl_seconds: 600 },
        injection: bearer,
        health_check: { path: "/sources/v1?limit=1", method: "GET" },
      },
    },
    features: [
      { key: "visualizer", folder: ISC_PACK_FOLDER, catalog: ISC_STARTER_PACK.map((e) => ({ capability: e.capability, request: e.request })) },
      { key: "comparator", folder: COMPARATOR_PACKS.isc.folder, catalog: COMPARATOR_PACKS.isc.catalog },
      { key: "schedules", folder: SCHEDULES_FOLDER, catalog: catalogOf(SCHEDULE_PACKS.isc) },
      { key: "specifications", folder: SPECIFICATIONS_FOLDER, catalog: SPECIFICATIONS_PACK },
    ],
  },
  saviynt: {
    key: "saviynt",
    label: "Saviynt EIC",
    solution: { name: "Saviynt EIC", formatUrlTenant: "https://{tenant}.saviyntcloud.com", formatUrlApi: "https://{tenant}.saviyntcloud.com" },
    authMethod: {
      name: "Saviynt EIC — login (username / password)",
      definition: {
        fields: [
          { key: "username", label: "Username", secret: false },
          { key: "password", label: "Password", secret: true },
        ],
        mode: "token_request",
        token_request: { method: "POST", path: "/ECM/api/login", headers: [], body_type: "json", body_template: '{"username":"{username}","password":"{password}"}' },
        token_extraction: { token_path: "access_token", expires_in_path: "expires_in", default_ttl_seconds: 3600 },
        injection: bearer,
        health_check: { path: "/ECM/api/v5/getSecuritySystems?max=1", method: "GET" },
      },
    },
    features: [
      { key: "comparator", folder: COMPARATOR_PACKS.saviynt.folder, catalog: COMPARATOR_PACKS.saviynt.catalog },
      { key: "schedules", folder: SCHEDULES_FOLDER, catalog: catalogOf(SCHEDULE_PACKS.saviynt) },
      { key: "specifications", folder: SPECIFICATIONS_FOLDER, catalog: SAVIYNT_SPECIFICATIONS_PACK },
    ],
  },
};

/** Clés de capabilities utilisées par plusieurs fonctionnalités d'un kit (ex. ISC : liste des sources). */
export function sharedKeys(kit: Kit): string[] {
  const count = new Map<string, number>();
  for (const f of kit.features) for (const k of new Set(f.catalog.map((c) => c.capability.key))) count.set(k, (count.get(k) ?? 0) + 1);
  return [...count].filter(([, n]) => n > 1).map(([k]) => k);
}

/** Tous les dossiers que les packs d'un kit posent (où une requête « appartient » à un pack). */
export const packFolders = (kit: Kit) => [SHARED_FOLDER, ...kit.features.map((f) => f.folder)];

/** Capabilities qu'une AUTRE fonctionnalité que `feature` utilise aussi, toutes plateformes confondues. */
export function usedElsewhere(feature: KitFeature["key"]): Set<string> {
  const out = new Set<string>();
  for (const kit of Object.values(KITS)) for (const f of kit.features) if (f.key !== feature) f.catalog.forEach((c) => out.add(c.capability.key));
  return out;
}

/** Dossiers des AUTRES fonctionnalités que `feature`. */
export function otherFeatureFolders(feature: KitFeature["key"]): string[] {
  return [...new Set(Object.values(KITS).flatMap((k) => k.features.filter((f) => f.key !== feature).map((f) => f.folder)))];
}

/** Anciens chemins versionnés en tête de SailPoint ISC, remplacés par l'Identity Security API (`/sources/v1`…). */
export const LEGACY_ISC_PATH = /^\/?(v3|beta|v20\d\d)\//i;
