import { Prisma, PrismaClient } from "@prisma/client";
import { AuthDefinition } from "../../schemas/authDefinition.schema";
import type { ApiRequestDefinition } from "../../schemas/apiCatalog.schema";
import type { Widget } from "../../schemas/dashboard.schema";

/** Client Prisma ou transaction — les opérations d'import s'exécutent dans l'un ou l'autre indifféremment. */
export type Db = PrismaClient | Prisma.TransactionClient;

export type ExportedAuthMethod = {
  ref: string;
  nom: string;
  definition: AuthDefinition;
};

export type ExportedSolution = {
  ref: string;
  nom: string;
  logo: string | null;
  formatUrlTenant: string;
  formatUrlApi: string;
  authMethodRef: string;
};

export type ExportedClient = {
  ref: string;
  nom: string;
  logo: string | null;
  description: string | null;
  // Présent dans les packages antérieurs à la suppression de clients.actif — ignoré à l'import
  actif?: boolean;
};

// Intentionnellement sans champ credentials/valeurs : les secrets ne quittent jamais la base
// via l'export. L'environnement importé arrive "vide", à compléter par la personne qui importe.
export type ExportedEnvironnement = {
  ref: string;
  clientRef: string;
  solutionRef: string;
  classification: string;
  nomTenant: string;
  actif: boolean;
  // Absent des packages antérieurs à la version 8 — traité comme `false`.
  demoTenant?: boolean;
};

// Catalogue d'appels API — secret-free par construction : une requête ne porte que des
// templates, et le contexte de résolution n'expose jamais les credentials.
export type ExportedApiCapability = {
  ref: string;
  cle: string;
  label: string;
  description: string | null;
  kind: string;
  contract: unknown;
};

export type ExportedApiRequestFolder = {
  ref: string;
  solutionRef: string;
  nom: string;
  ordre: number;
};

export type ExportedApiRequest = {
  ref: string;
  solutionRef: string;
  folderRef: string | null;
  capabilityRef: string | null;
  nom: string;
  description: string | null;
  ordre: number;
  method: ApiRequestDefinition["method"];
  pathTemplate: string;
  headers: ApiRequestDefinition["headers"];
  queryParams: ApiRequestDefinition["queryParams"];
  bodyType: ApiRequestDefinition["bodyType"];
  bodyTemplate: string | null;
  params: ApiRequestDefinition["params"];
  pagination: ApiRequestDefinition["pagination"];
  extraction: ApiRequestDefinition["extraction"];
  // Tri-état : `null` = suivre la config globale des méthodes à confirmer.
  requiresConfirmation: boolean | null;
  expectedStatus: number | null;
};

// Séquence : compose des requêtes du catalogue. Secret-free (aucun template propre : elle ne
// porte que des références à des requêtes + des liaisons de champs).
export type ExportedApiSequence = {
  ref: string;
  solutionRef: string;
  capabilityRef: string | null;
  nom: string;
  description: string | null;
  ordre: number;
  // Étapes : chaque `requestRef` désigne une requête du package (= son id source).
  steps: { role: "source" | "iterate"; requestRef: string; inputBindings: { param: string; fromPath: string }[] }[];
};

// Tableau de bord : ne référence que sa Solution et, dans ses widgets, des CLÉS de
// capability — stables d'une base à l'autre, donc jamais remappées. Secret-free.
export type ExportedDashboard = {
  ref: string;
  solutionRef: string;
  nom: string;
  description: string | null;
  widgets: Widget[];
};

// Procédure opératoire en Markdown. Secret-free : du texte rédigé à la main.
export type ExportedProcedure = {
  ref: string;
  solutionRef: string;
  nom: string;
  contenu: string;
  tags: string[];
};

// Modèle de matrice de flux : objet AUTONOME du package — il ne dépend ni d'un client ni
// d'une solution, puisque son contenu ne référence que des noms internes à lui-même. C'est
// aussi le seul objet de matrice qui voyage : les matrices des clients, elles, décrivent une
// installation réelle et restent chez elles.
export type ExportedFlowMatrixTemplate = {
  ref: string;
  nom: string;
  description: string | null;
  contenu: {
    zones: { nom: string; couleur: string }[];
    systemes: { nom: string; description: string | null; ip: string | null; domaine: string | null; zone: string | null }[];
    connexions: { source: string; destination: string; protocole: string; port: string }[];
  };
};

export const PACKAGE_FORMAT = "identityhub-package" as const;
// Version 2 : ajout du catalogue d'appels API (capabilities, dossiers, requêtes).
// Version 3 : `mutating` (booléen dérivé) devient `requiresConfirmation` (tri-état).
// Version 4 : ajout des séquences (chaînage / itération).
// Version 5 : ajout des tableaux de bord.
// Version 6 : ajout des procédures (Markdown).
// Version 7 : ajout des modèles de matrice de flux.
// Version 8 : `demoTenant` sur les environnements (marqueur {demo} des URL de Solution).
// Version 9 : `compliance` sur les widgets (niveau de conformité dérivé de leur valeur).
// Version 10 : critères de widget sur une liste (`kind: "list"`) et chemins `liste[].champ`.
//   Montée OBLIGATOIRE et non cosmétique : un exe antérieur supprimerait silencieusement le
//   groupe inconnu à la validation, et afficherait un résultat plus large, donc faux, au lieu
//   de refuser le package.
export const PACKAGE_FORMAT_VERSION = 10 as const;
/** Versions de package encore acceptées à l'import (les champs absents sont traités comme vides). */
export const SUPPORTED_PACKAGE_VERSIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export type ExportPackage = {
  format: typeof PACKAGE_FORMAT;
  formatVersion: number;
  exportedAt: string;
  authMethods: ExportedAuthMethod[];
  solutions: ExportedSolution[];
  clients: ExportedClient[];
  environnements: ExportedEnvironnement[];
  // Absents des packages en version 1.
  apiCapabilities?: ExportedApiCapability[];
  apiRequestFolders?: ExportedApiRequestFolder[];
  apiRequests?: ExportedApiRequest[];
  // Absentes des packages antérieurs à la version 4.
  apiSequences?: ExportedApiSequence[];
  // Absents des packages antérieurs à la version 5.
  dashboards?: ExportedDashboard[];
  // Absentes des packages antérieurs à la version 6.
  procedures?: ExportedProcedure[];
  // Absents des packages antérieurs à la version 7.
  flowMatrixTemplates?: ExportedFlowMatrixTemplate[];
};

export type ImportItemType =
  | "authMethod"
  | "solution"
  | "client"
  | "environnement"
  | "apiCapability"
  | "apiRequest"
  | "apiSequence"
  | "dashboard"
  | "procedure"
  | "flowMatrixTemplate";

export type ImportPreviewItem = {
  type: ImportItemType;
  ref: string;
  nom: string;
  status: "new" | "conflict";
  existingId?: string;
};

export type ImportDecision = "skip" | "overwrite" | "duplicate";

/** Clé de décision : `${type}:${ref}`. Seuls les items en conflit ont besoin d'une décision. */
export type ImportDecisions = Record<string, ImportDecision>;

export type ImportApplyResult = {
  created: number;
  updated: number;
  skipped: number;
  duplicated: number;
};

export function emptyApplyResult(): ImportApplyResult {
  return { created: 0, updated: 0, skipped: 0, duplicated: 0 };
}

export function mergeApplyResults(a: ImportApplyResult, b: ImportApplyResult): ImportApplyResult {
  return {
    created: a.created + b.created,
    updated: a.updated + b.updated,
    skipped: a.skipped + b.skipped,
    duplicated: a.duplicated + b.duplicated,
  };
}
