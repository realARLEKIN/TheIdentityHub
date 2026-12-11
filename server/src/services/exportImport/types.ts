import type { CONDITION_OPERATORS } from "../../schemas/bulkScenario.schema";
import { Prisma, PrismaClient } from "@prisma/client";
import { AuthDefinition } from "../../schemas/authDefinition.schema";
import type { ApiRequestDefinition } from "../../schemas/apiCatalog.schema";
import type { Widget } from "../../schemas/dashboard.schema";

/** Client Prisma ou transaction — les opérations d'import s'exécutent dans l'un ou l'autre indifféremment. */
export type Db = PrismaClient | Prisma.TransactionClient;

export type ExportedAuthMethod = {
  ref: string;
  name: string;
  definition: AuthDefinition;
};

export type ExportedSolution = {
  ref: string;
  name: string;
  logo: string | null;
  formatUrlTenant: string;
  formatUrlApi: string;
  authMethodRef: string;
  /** Visualiseur rattaché (absent des packages antérieurs). */
  visualizer?: string | null;
};

export type ExportedClient = {
  ref: string;
  name: string;
  logo: string | null;
  description: string | null;
  // Présent dans les packages antérieurs à la suppression de clients.actif — ignoré à l'import
  active?: boolean;
};

// Intentionnellement sans champ credentials/valeurs : les secrets ne quittent jamais la base
// via l'export. L'environnement importé arrive "vide", à compléter par la personne qui importe.
export type ExportedEnvironnement = {
  ref: string;
  clientRef: string;
  solutionRef: string;
  classification: string;
  tenantName: string;
  active: boolean;
  // Absent des packages antérieurs à la version 8 — traité comme `false`.
  demoTenant?: boolean;
};

// Catalogue d'appels API — secret-free par construction : une requête ne porte que des
// templates, et le contexte de résolution n'expose jamais les credentials.
export type ExportedApiCapability = {
  ref: string;
  key: string;
  label: string;
  description: string | null;
  kind: string;
  contract: unknown;
};

export type ExportedApiRequestFolder = {
  ref: string;
  solutionRef: string;
  // Ref (locale au package) du dossier parent, `null` à la racine. Absent avant la v14.
  parentRef?: string | null;
  name: string;
  position: number;
};

export type ExportedApiRequest = {
  ref: string;
  solutionRef: string;
  folderRef: string | null;
  capabilityRef: string | null;
  name: string;
  description: string | null;
  position: number;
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
  name: string;
  description: string | null;
  position: number;
  // Étapes : chaque `requestRef` désigne une requête du package (= son id source).
  steps: { role: "source" | "iterate"; requestRef: string; inputBindings: { param: string; fromPath: string }[] }[];
};

// Tableau de bord : ne référence que sa Solution et, dans ses widgets, des CLÉS de
// capability — stables d'une base à l'autre, donc jamais remappées. Secret-free.
export type ExportedDashboard = {
  ref: string;
  solutionRef: string;
  name: string;
  description: string | null;
  widgets: Widget[];
};

// Procédure opératoire en Markdown. Secret-free : du texte rédigé à la main.
export type ExportedProcedure = {
  ref: string;
  solutionRef: string;
  name: string;
  content: string;
  tags: string[];
};

// Modèle de matrice de flux : objet AUTONOME du package — il ne dépend ni d'un client ni
// d'une solution, puisque son contenu ne référence que des noms internes à lui-même. C'est
// aussi le seul objet de matrice qui voyage : les matrices des clients, elles, décrivent une
// installation réelle et restent chez elles.
export type ExportedFlowMatrixTemplate = {
  ref: string;
  name: string;
  description: string | null;
  content: {
    zones: { name: string; color: string; parent?: string | null }[];
    systems: { name: string; description: string | null; ip: string | null; domain: string | null; zone: string | null }[];
    connections: { source: string; destination: string; protocol: string; port: string }[];
  };
};

/**
 * Scénario d'opérations en masse : une chaîne d'appels rejouée par ligne de fichier.
 * Secret-free — il ne porte que des références et des noms de colonnes.
 *
 * N'appartenant à AUCUNE solution (ses étapes en traversent potentiellement plusieurs), il se
 * sélectionne explicitement à l'export et entraîne les solutions dont ses étapes ont besoin.
 */
export type ExportedBulkStep = {
  name?: string;
  target:
    | { kind: "request"; requestRef: string }
    | { kind: "sequence"; sequenceRef: string }
    | { kind: "capability"; key: string; solutionRef: string | null }
    | { kind: "wait"; seconds: number }
    // Étapes de flux : voyagent telles quelles, leurs étapes imbriquées exportées de même.
    | {
        kind: "condition";
        left: string;
        operator: (typeof CONDITION_OPERATORS)[number];
        right: string;
        then: ExportedBulkStep[];
        else: ExportedBulkStep[];
      }
    | { kind: "forEach"; items: string; separator: string; as: string; steps: ExportedBulkStep[] }
    | { kind: "set"; as: string; value: string }
    | { kind: "stop"; outcome: "skipped" | "failed" };
  mappings: {
    param: string;
    source:
      | { kind: "column"; name: string }
      | { kind: "output"; alias: string }
      | { kind: "constant"; value: string };
  }[];
  outputs: { as: string; fromPath: string }[];
  onError: "stopRow" | "continue";
};

export type ExportedBulkScenario = {
  ref: string;
  name: string;
  description: string | null;
  position: number;
  steps: ExportedBulkStep[];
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
// Version 11 : ajout des flux CSV (exécution en masse depuis un fichier).
// Version 13 : zones imbriquées — une zone d'un modèle peut en désigner une autre comme
//   parente. Montée obligatoire et non cosmétique : un exe antérieur ignorerait le champ et
//   aplatirait la hiérarchie sans rien dire, au lieu de refuser le package.
// Version 12 : le flux devient un SCÉNARIO détaché de la Solution — ses étapes peuvent en
//   traverser plusieurs. Les packages v11 ne sont plus importables : leurs flux portaient une
//   solution unique et un rattachement qui n'existe plus, et les réécrire en silence
//   changerait le sens de ce qui a été exporté.
// Version 14 : dossiers imbriqués dans le catalogue d'API (`parentRef`), appariés à l'import
//   par CHEMIN complet. Montée obligatoire : un exe antérieur importerait le package en
//   aplatissant l'arbre sans le dire. Les packages v1 à v13 restent lus, leurs dossiers à la racine.
// Version 15 : type de corps `multipart` (form-data) dans le catalogue. Montée obligatoire : un
//   exe antérieur refuserait la requête à la validation avec une erreur obscure ; la version
//   donne un refus explicite (« version incompatible »).
// Version 16 : paramètre de type `file` (fichier fourni à l'exécution). Même raison de montée.
// Version 17 : noms anglais (`nom` -> `name`, `environnements` -> `environments`…). Les packages
//   antérieurs sont convertis à la lecture (`upgradeLegacyPackage`).
export const PACKAGE_FORMAT_VERSION = 17 as const;
/** Versions de package encore acceptées à l'import (les champs absents sont traités comme vides). */
export const SUPPORTED_PACKAGE_VERSIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17] as const;

export type ExportPackage = {
  format: typeof PACKAGE_FORMAT;
  formatVersion: number;
  exportedAt: string;
  authMethods: ExportedAuthMethod[];
  solutions: ExportedSolution[];
  clients: ExportedClient[];
  environments: ExportedEnvironnement[];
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
  // Absents des packages antérieurs à la version 12.
  bulkScenarios?: ExportedBulkScenario[];
};

export type ImportItemType =
  | "authMethod"
  | "solution"
  | "client"
  | "environment"
  | "apiCapability"
  | "apiRequest"
  | "apiSequence"
  | "dashboard"
  | "procedure"
  | "flowMatrixTemplate"
  | "bulkScenario";

export type ImportPreviewItem = {
  type: ImportItemType;
  ref: string;
  name: string;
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
