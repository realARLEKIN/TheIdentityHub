import { clearAllCachedTokens } from "../tokenCache";
import { prisma } from "../../lib/prisma";
import { badRequest } from "../../lib/httpError";
import { applyAuthMethods, exportAuthMethods, previewAuthMethods } from "./authMethod.ie";
import { applySolutions, exportSolutions, previewSolutions } from "./solution.ie";
import { applyClients, exportClients, previewClients } from "./client.ie";
import { applyEnvironnements, exportEnvironnements, previewEnvironnements } from "./environnement.ie";
import {
  applyApiCapabilities,
  applyApiRequestFolders,
  applyApiRequests,
  applyApiSequences,
  exportApiCapabilities,
  exportApiRequestFolders,
  exportApiRequests,
  exportApiSequences,
  previewApiCapabilities,
  previewApiRequests,
  previewApiSequences,
} from "./apiCatalog.ie";
import { applyDashboards, capabilityKeysOfDashboards, exportDashboards, previewDashboards } from "./dashboard.ie";
import { applyProcedures, exportProcedures, previewProcedures } from "./procedure.ie";
import {
  applyFlowMatrixTemplates,
  exportFlowMatrixTemplates,
  previewFlowMatrixTemplates,
} from "./flowMatrixTemplate.ie";
import {
  applyBulkScenarios,
  exportBulkScenarios,
  previewBulkScenarios,
  solutionsDesScenarios,
} from "./bulkScenario.ie";
import {
  Db,
  ExportPackage,
  ImportApplyResult,
  ImportDecisions,
  ImportPreviewItem,
  mergeApplyResults,
  PACKAGE_FORMAT,
  PACKAGE_FORMAT_VERSION,
  SUPPORTED_PACKAGE_VERSIONS,
} from "./types";

export type ExportSelection = {
  authMethodIds: string[];
  solutionIds: string[];
  clientIds: string[];
  /**
   * Les tableaux de bord se sélectionnent **explicitement**, à la différence du catalogue
   * qu'une Solution entraîne automatiquement : c'est ce qui permet de diffuser un jeu de
   * tableaux de bord « à part », sans réexporter toute la définition de la solution.
   */
  dashboardIds: string[];
  /**
   * Les modèles de matrice se sélectionnent explicitement, comme les tableaux de bord :
   * ils n'appartiennent à aucun client ni à aucune solution, rien ne peut donc les entraîner.
   */
  flowMatrixTemplateIds: string[];
  /**
   * Les scénarios d'opérations en masse se sélectionnent explicitement : n'appartenant à
   * aucune solution, rien ne peut les entraîner. Ils entraînent en revanche LEURS solutions.
   */
  bulkScenarioIds: string[];
};

function validatePackage(pkg: ExportPackage) {
  // Les packages v1 (antérieurs au catalogue d'appels API) restent importables :
  // leurs sections catalogue sont simplement absentes.
  if (
    pkg.format !== PACKAGE_FORMAT ||
    !SUPPORTED_PACKAGE_VERSIONS.includes(pkg.formatVersion as (typeof SUPPORTED_PACKAGE_VERSIONS)[number])
  ) {
    throw badRequest("Format de package non reconnu ou version incompatible");
  }
}

export async function buildExportPackage(selection: ExportSelection): Promise<ExportPackage> {
  // Un Client sélectionné entraîne ses Environnements (sans credentials), qui entraînent
  // à leur tour leurs Solutions, qui entraînent enfin leurs AuthMethods — cascade en 3 niveaux.
  const clientEnvironnements = await prisma.environnement.findMany({
    where: { clientId: { in: selection.clientIds } },
  });
  const environnementIds = clientEnvironnements.map((e) => e.id);

  // Un tableau de bord entraîne sa Solution : sans elle, il serait inapplicable à l'import.
  const dashboards = await exportDashboards(prisma, selection.dashboardIds);

  /*
   * Un scénario entraîne les solutions de ses étapes, et le CATALOGUE de celles-ci : ses étapes
   * désignent des requêtes et des séquences précises, qui doivent voyager avec lui — sans quoi
   * l'import signalerait une dépendance manquante pour chaque étape.
   */
  const bulkScenarios = await exportBulkScenarios(prisma, selection.bulkScenarioIds);
  const solutionsDesLots = await solutionsDesScenarios(prisma, selection.bulkScenarioIds);

  // Le catalogue ne suit QUE les solutions retenues pour elles-mêmes (choisies, ou tirées par
  // un environnement). Une solution amenée par un tableau de bord n'est là que comme cible de
  // rattachement : y accrocher tout son catalogue viderait de son sens l'export « à part ».
  const catalogSolutionIds = Array.from(
    new Set([...selection.solutionIds, ...clientEnvironnements.map((e) => e.solutionId), ...solutionsDesLots])
  );
  const solutionIds = Array.from(new Set([...catalogSolutionIds, ...dashboards.map((d) => d.solutionRef)]));

  const solutionRows = await prisma.solution.findMany({
    where: { id: { in: solutionIds } },
    select: { authMethodId: true },
  });
  const authMethodIds = Array.from(new Set([...selection.authMethodIds, ...solutionRows.map((s) => s.authMethodId)]));

  // Catalogue : une Solution retenue entraîne ses dossiers, ses requêtes et ses séquences,
  // qui entraînent à leur tour les capabilities qu'elles implémentent.
  const [apiRequestFolders, apiRequests, apiSequences, procedures] = await Promise.all([
    exportApiRequestFolders(prisma, catalogSolutionIds),
    exportApiRequests(prisma, catalogSolutionIds),
    exportApiSequences(prisma, catalogSolutionIds),
    // Les procédures suivent la solution retenue pour elle-même, comme son catalogue :
    // un prépackage embarque ainsi sa documentation opératoire.
    exportProcedures(prisma, catalogSolutionIds),
  ]);

  // Les widgets citent des capabilities par CLÉ : on embarque leur définition pour que le
  // contrat voyage avec le tableau de bord, même sans le catalogue de la solution.
  const dashboardCapabilities = await prisma.apiCapability.findMany({
    where: { cle: { in: capabilityKeysOfDashboards(dashboards) } },
    select: { id: true },
  });

  const capabilityIds = Array.from(
    new Set(
      [
        ...apiRequests.map((r) => r.capabilityRef),
        ...apiSequences.map((s) => s.capabilityRef),
        ...dashboardCapabilities.map((c) => c.id),
      ].filter((id): id is string => !!id)
    )
  );

  const [authMethods, solutions, clients, environnements, apiCapabilities, flowMatrixTemplates] = await Promise.all([
    exportAuthMethods(prisma, authMethodIds),
    exportSolutions(prisma, solutionIds),
    exportClients(prisma, selection.clientIds),
    exportEnvironnements(prisma, environnementIds),
    exportApiCapabilities(prisma, capabilityIds),
    exportFlowMatrixTemplates(prisma, selection.flowMatrixTemplateIds),
  ]);

  return {
    format: PACKAGE_FORMAT,
    formatVersion: PACKAGE_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    authMethods,
    solutions,
    clients,
    environnements,
    apiCapabilities,
    apiRequestFolders,
    apiRequests,
    apiSequences,
    dashboards,
    procedures,
    flowMatrixTemplates,
    bulkScenarios,
  };
}

export async function previewImportPackage(pkg: ExportPackage): Promise<ImportPreviewItem[]> {
  validatePackage(pkg);
  const [
    authMethods,
    solutions,
    clients,
    environnements,
    apiCapabilities,
    apiRequests,
    apiSequences,
    dashboards,
    procedures,
    flowMatrixTemplates,
    bulkScenarios,
  ] = await Promise.all([
    previewAuthMethods(prisma, pkg.authMethods),
    previewSolutions(prisma, pkg.solutions),
    previewClients(prisma, pkg.clients),
    previewEnvironnements(prisma, pkg),
    previewApiCapabilities(prisma, pkg.apiCapabilities ?? []),
    previewApiRequests(prisma, pkg.apiRequests ?? [], pkg.solutions),
    previewApiSequences(prisma, pkg.apiSequences ?? [], pkg.solutions),
    previewDashboards(prisma, pkg.dashboards ?? [], pkg.solutions),
    previewProcedures(prisma, pkg.procedures ?? [], pkg.solutions),
    previewFlowMatrixTemplates(prisma, pkg.flowMatrixTemplates ?? []),
    previewBulkScenarios(prisma, pkg.bulkScenarios ?? []),
  ]);
  return [
    ...authMethods,
    ...solutions,
    ...clients,
    ...environnements,
    ...apiCapabilities,
    ...apiRequests,
    ...apiSequences,
    ...dashboards,
    ...procedures,
    ...flowMatrixTemplates,
    ...bulkScenarios,
  ];
}

export async function applyImportPackage(pkg: ExportPackage, decisions: ImportDecisions): Promise<ImportApplyResult> {
  validatePackage(pkg);

  const result = await prisma.$transaction(async (tx: Db) => {
    const authMethods = await applyAuthMethods(tx, pkg.authMethods, decisions);
    const solutions = await applySolutions(tx, pkg.solutions, decisions, authMethods.refMap);
    const clients = await applyClients(tx, pkg.clients, decisions);
    const environnements = await applyEnvironnements(tx, pkg.environnements, decisions, clients.refMap, solutions.refMap);

    // Catalogue : capabilities d'abord (référencées par les requêtes), puis les dossiers
    // (référencés par les requêtes), puis les requêtes.
    const apiCapabilities = await applyApiCapabilities(tx, pkg.apiCapabilities ?? [], decisions);
    const apiFolders = await applyApiRequestFolders(tx, pkg.apiRequestFolders ?? [], solutions.refMap);
    const apiRequests = await applyApiRequests(
      tx,
      pkg.apiRequests ?? [],
      decisions,
      solutions.refMap,
      apiFolders.refMap,
      apiCapabilities.refMap
    );
    // Séquences en dernier : elles remappent leurs étapes via la table ref->id des requêtes.
    const apiSequences = await applyApiSequences(
      tx,
      pkg.apiSequences ?? [],
      decisions,
      solutions.refMap,
      apiCapabilities.refMap,
      apiRequests.refMap
    );

    // Tableaux de bord en dernier : ils se rattachent aux solutions importées. Leurs widgets
    // désignent les capabilities par clé, il n'y a donc rien à remapper.
    const dashboards = await applyDashboards(tx, pkg.dashboards ?? [], decisions, solutions.refMap);
    const procedures = await applyProcedures(tx, pkg.procedures ?? [], decisions, solutions.refMap);

    // Scénarios après les séquences : leurs étapes se remappent via les tables ref->id des
    // requêtes ET des séquences ; une capability épinglée passe par celle des solutions.
    const bulkScenarios = await applyBulkScenarios(
      tx,
      pkg.bulkScenarios ?? [],
      decisions,
      apiRequests.refMap,
      apiSequences.refMap,
      solutions.refMap
    );

    // Modèles de matrice : sans dépendance, leur place dans l'ordre est indifférente.
    const flowMatrixTemplates = await applyFlowMatrixTemplates(tx, pkg.flowMatrixTemplates ?? [], decisions);

    return [
      solutions.result,
      clients.result,
      environnements,
      apiCapabilities.result,
      apiFolders.result,
      apiRequests.result,
      apiSequences.result,
      dashboards,
      procedures,
      flowMatrixTemplates,
      bulkScenarios,
    ].reduce(mergeApplyResults, authMethods.result);
  });
  // Méthodes, Solutions ou environnements (tenant de démo) ont pu être remplacés.
  clearAllCachedTokens();
  return result;
}
