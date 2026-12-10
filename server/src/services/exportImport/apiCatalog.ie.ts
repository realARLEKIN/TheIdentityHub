import { badRequest } from "../../lib/httpError";
import { assertTemplatesAreSafe } from "../apiCatalog/validation";
import { normalizeRequestBody } from "../apiCatalog/formUrlEncoded";
import { parseSequenceSteps, requestToDefinition } from "../apiCatalog/serialization";
import { makeUniqueName } from "./uniqueName";
import {
  Db,
  emptyApplyResult,
  ExportedApiCapability,
  ExportedApiRequest,
  ExportedApiRequestFolder,
  ExportedApiSequence,
  ImportApplyResult,
  ImportDecisions,
  ImportPreviewItem,
} from "./types";

/**
 * Import/export du catalogue d'appels API.
 *
 * Le catalogue est secret-free par construction : une requête ne contient que des
 * TEMPLATES, jamais de valeur de credential — le contexte de résolution n'expose que
 * `inputs` et `env`. À l'import, `assertTemplatesAreSafe` est réappliqué exactement comme
 * à la création : un package forgé contenant `{client_secret}` est rejeté, sans quoi
 * l'import serait un contournement du garde-fou.
 */

// ---------------------------------------------------------------------------
// Capabilities — appariées par `cle` (identifiant fonctionnel stable)
// ---------------------------------------------------------------------------

export async function exportApiCapabilities(db: Db, ids: string[]): Promise<ExportedApiCapability[]> {
  if (ids.length === 0) return [];
  const rows = await db.apiCapability.findMany({ where: { id: { in: ids } } });
  return rows.map((r) => ({
    ref: r.id,
    key: r.key,
    label: r.label,
    description: r.description,
    kind: r.kind,
    contract: JSON.parse(r.contract),
  }));
}

export async function previewApiCapabilities(db: Db, items: ExportedApiCapability[]): Promise<ImportPreviewItem[]> {
  const preview: ImportPreviewItem[] = [];
  for (const item of items) {
    const existing = await db.apiCapability.findUnique({ where: { key: item.key } });
    preview.push({
      type: "apiCapability",
      ref: item.ref,
      name: item.key,
      status: existing ? "conflict" : "new",
      existingId: existing?.id,
    });
  }
  return preview;
}

export async function applyApiCapabilities(
  db: Db,
  items: ExportedApiCapability[],
  decisions: ImportDecisions
): Promise<{ refMap: Map<string, string>; result: ImportApplyResult }> {
  const refMap = new Map<string, string>();
  const result = emptyApplyResult();

  for (const item of items) {
    const existing = await db.apiCapability.findUnique({ where: { key: item.key } });
    const data = {
      label: item.label,
      description: item.description,
      kind: item.kind,
      contract: JSON.stringify(item.contract),
    };

    if (!existing) {
      const created = await db.apiCapability.create({ data: { key: item.key, ...data } });
      refMap.set(item.ref, created.id);
      result.created++;
      continue;
    }

    const decision = decisions[`apiCapability:${item.ref}`] ?? "skip";
    if (decision === "skip") {
      refMap.set(item.ref, existing.id);
      result.skipped++;
    } else if (decision === "overwrite") {
      const updated = await db.apiCapability.update({ where: { id: existing.id }, data });
      refMap.set(item.ref, updated.id);
      result.updated++;
    } else {
      // La clé est l'identité fonctionnelle : dupliquer impose de la rendre unique.
      const key = await makeUniqueName(item.key, async (candidate) =>
        !!(await db.apiCapability.findUnique({ where: { key: candidate } }))
      );
      const created = await db.apiCapability.create({ data: { key, ...data } });
      refMap.set(item.ref, created.id);
      result.duplicated++;
    }
  }

  return { refMap, result };
}

// ---------------------------------------------------------------------------
// Dossiers — appariés par (solution, CHEMIN complet) : deux dossiers `Users` sous `v1` et
// `v2` ne sont pas le même dossier.
// ---------------------------------------------------------------------------

export async function exportApiRequestFolders(db: Db, solutionIds: string[]): Promise<ExportedApiRequestFolder[]> {
  if (solutionIds.length === 0) return [];
  const rows = await db.apiRequestFolder.findMany({ where: { solutionId: { in: solutionIds } } });
  return rows.map((r) => ({ ref: r.id, solutionRef: r.solutionId, parentRef: r.parentId, name: r.name, position: r.position }));
}

export async function applyApiRequestFolders(
  db: Db,
  items: ExportedApiRequestFolder[],
  solutionRefMap: Map<string, string>
): Promise<{ refMap: Map<string, string>; result: ImportApplyResult }> {
  const refMap = new Map<string, string>();
  const result = emptyApplyResult();
  const byRef = new Map(items.map((item) => [item.ref, item]));

  // Parents d'abord : un dossier ne se résout qu'une fois son parent résolu. Un parent absent
  // du package (ou une boucle dans un package forgé) ramène le dossier à la racine plutôt que
  // de faire échouer tout l'import — c'est exactement le sens des packages v1 à v13.
  const resolving = new Set<string>();
  async function resolve(item: ExportedApiRequestFolder): Promise<string> {
    const done = refMap.get(item.ref);
    if (done) return done;

    const solutionId = solutionRefMap.get(item.solutionRef);
    if (!solutionId) {
      throw badRequest(`Dépendance manquante : la solution du dossier "${item.name}" n'est pas incluse dans le package`);
    }

    resolving.add(item.ref);
    const parentItem = item.parentRef ? byRef.get(item.parentRef) : undefined;
    const parentId =
      parentItem && !resolving.has(parentItem.ref) && parentItem.solutionRef === item.solutionRef ? await resolve(parentItem) : null;
    resolving.delete(item.ref);

    // Un dossier est un simple rangement : pas de décision de conflit à demander à
    // l'utilisateur, on réutilise l'existant s'il occupe déjà ce chemin sur cette solution.
    const existing = await db.apiRequestFolder.findFirst({ where: { solutionId, parentId, name: item.name } });
    if (existing) {
      refMap.set(item.ref, existing.id);
      result.skipped++;
      return existing.id;
    }

    const created = await db.apiRequestFolder.create({ data: { solutionId, parentId, name: item.name, position: item.position } });
    refMap.set(item.ref, created.id);
    result.created++;
    return created.id;
  }

  for (const item of items) await resolve(item);

  return { refMap, result };
}

// ---------------------------------------------------------------------------
// Requêtes — appariées par (solution, nom)
// ---------------------------------------------------------------------------

export async function exportApiRequests(db: Db, solutionIds: string[]): Promise<ExportedApiRequest[]> {
  if (solutionIds.length === 0) return [];
  const rows = await db.apiRequest.findMany({ where: { solutionId: { in: solutionIds } } });
  return rows.map((r) => {
    const definition = requestToDefinition(r);
    return {
      ref: r.id,
      solutionRef: r.solutionId,
      folderRef: r.folderId,
      capabilityRef: r.capabilityId,
      name: r.name,
      description: r.description,
      position: r.position,
      method: definition.method,
      pathTemplate: definition.pathTemplate,
      headers: definition.headers,
      queryParams: definition.queryParams,
      bodyType: definition.bodyType,
      // Canonisé à l'export aussi : le package transporte un corps propre même si la
      // base locale porte encore un corps saisi avant la refonte de l'éditeur.
      bodyTemplate: normalizeRequestBody(definition.bodyType, definition.bodyTemplate),
      params: definition.params,
      pagination: definition.pagination,
      extraction: definition.extraction,
      requiresConfirmation: r.requiresConfirmation,
      expectedStatus: definition.expectedStatus ?? null,
    };
  });
}

export async function previewApiRequests(
  db: Db,
  items: ExportedApiRequest[],
  solutions: { ref: string; name: string }[]
): Promise<ImportPreviewItem[]> {
  const preview: ImportPreviewItem[] = [];
  const solutionNomByRef = new Map(solutions.map((s) => [s.ref, s.name]));

  for (const item of items) {
    // Le nom de solution du package suffit à retrouver la cible : c'est le même
    // appariement « par nom » que pour les solutions elles-mêmes.
    const solutionName = solutionNomByRef.get(item.solutionRef);
    const solution = solutionName ? await db.solution.findFirst({ where: { name: solutionName } }) : null;
    const existing = solution
      ? await db.apiRequest.findFirst({ where: { solutionId: solution.id, name: item.name } })
      : null;

    preview.push({
      type: "apiRequest",
      ref: item.ref,
      name: item.name,
      status: existing ? "conflict" : "new",
      existingId: existing?.id,
    });
  }
  return preview;
}

export async function applyApiRequests(
  db: Db,
  items: ExportedApiRequest[],
  decisions: ImportDecisions,
  solutionRefMap: Map<string, string>,
  folderRefMap: Map<string, string>,
  capabilityRefMap: Map<string, string>
): Promise<{ result: ImportApplyResult; refMap: Map<string, string> }> {
  const result = emptyApplyResult();
  // ref (id source de la requête) -> id résolu dans la base cible, pour que les séquences
  // puissent remapper leurs étapes vers les bonnes requêtes.
  const refMap = new Map<string, string>();

  for (const item of items) {
    const solutionId = solutionRefMap.get(item.solutionRef);
    if (!solutionId) {
      throw badRequest(`Dépendance manquante : la solution de la requête "${item.name}" n'est pas incluse dans le package`);
    }

    // Garde-fou de sécurité réappliqué à l'import, à l'identique de la création :
    // un package forgé ne doit pas pouvoir introduire un template lisant un credential.
    assertTemplatesAreSafe(item);

    const data = {
      solutionId,
      folderId: item.folderRef ? (folderRefMap.get(item.folderRef) ?? null) : null,
      capabilityId: item.capabilityRef ? (capabilityRefMap.get(item.capabilityRef) ?? null) : null,
      description: item.description,
      position: item.position,
      method: item.method,
      pathTemplate: item.pathTemplate,
      headers: JSON.stringify(item.headers),
      queryParams: JSON.stringify(item.queryParams),
      bodyType: item.bodyType,
      // Canonisé à l'import : un package forgé à la main, ou exporté avant que l'éditeur
      // ne travaille en paires, ne doit pas réintroduire un corps form malformé.
      bodyTemplate: normalizeRequestBody(item.bodyType, item.bodyTemplate),
      params: JSON.stringify(item.params),
      pagination: JSON.stringify(item.pagination),
      extraction: JSON.stringify(item.extraction),
      requiresConfirmation: item.requiresConfirmation ?? null,
      expectedStatus: item.expectedStatus,
    };

    const existing = await db.apiRequest.findFirst({ where: { solutionId, name: item.name } });

    if (!existing) {
      const created = await db.apiRequest.create({ data: { name: item.name, ...data } });
      refMap.set(item.ref, created.id);
      result.created++;
      continue;
    }

    const decision = decisions[`apiRequest:${item.ref}`] ?? "skip";
    if (decision === "skip") {
      refMap.set(item.ref, existing.id);
      result.skipped++;
    } else if (decision === "overwrite") {
      await db.apiRequest.update({ where: { id: existing.id }, data });
      refMap.set(item.ref, existing.id);
      result.updated++;
    } else {
      const name = await makeUniqueName(item.name, async (candidate) =>
        !!(await db.apiRequest.findFirst({ where: { solutionId, name: candidate } }))
      );
      const created = await db.apiRequest.create({ data: { name, ...data } });
      refMap.set(item.ref, created.id);
      result.duplicated++;
    }
  }

  return { result, refMap };
}

// ---------------------------------------------------------------------------
// Séquences — appariées par (solution, nom). Secret-free : que des références.
// ---------------------------------------------------------------------------

export async function exportApiSequences(db: Db, solutionIds: string[]): Promise<ExportedApiSequence[]> {
  if (solutionIds.length === 0) return [];
  const rows = await db.apiSequence.findMany({ where: { solutionId: { in: solutionIds } } });
  return rows.map((r) => {
    // requestId d'une étape = id source de la requête = son `ref` dans le package.
    const steps = parseSequenceSteps(r.steps).map((s) => ({
      role: s.role,
      requestRef: s.requestId,
      inputBindings: s.inputBindings,
    }));
    return { ref: r.id, solutionRef: r.solutionId, capabilityRef: r.capabilityId, name: r.name, description: r.description, position: r.position, steps };
  });
}

export async function previewApiSequences(
  db: Db,
  items: ExportedApiSequence[],
  solutions: { ref: string; name: string }[]
): Promise<ImportPreviewItem[]> {
  const preview: ImportPreviewItem[] = [];
  const solutionNomByRef = new Map(solutions.map((s) => [s.ref, s.name]));

  for (const item of items) {
    const solutionName = solutionNomByRef.get(item.solutionRef);
    const solution = solutionName ? await db.solution.findFirst({ where: { name: solutionName } }) : null;
    const existing = solution ? await db.apiSequence.findFirst({ where: { solutionId: solution.id, name: item.name } }) : null;
    preview.push({ type: "apiSequence", ref: item.ref, name: item.name, status: existing ? "conflict" : "new", existingId: existing?.id });
  }
  return preview;
}

export async function applyApiSequences(
  db: Db,
  items: ExportedApiSequence[],
  decisions: ImportDecisions,
  solutionRefMap: Map<string, string>,
  capabilityRefMap: Map<string, string>,
  requestRefMap: Map<string, string>
): Promise<{ result: ImportApplyResult; refMap: Map<string, string> }> {
  const result = emptyApplyResult();
  // Table ref->id : les flux CSV peuvent cibler une séquence, et doivent la retrouver.
  const refMap = new Map<string, string>();

  for (const item of items) {
    const solutionId = solutionRefMap.get(item.solutionRef);
    if (!solutionId) {
      throw badRequest(`Dépendance manquante : la solution de la séquence "${item.name}" n'est pas incluse dans le package`);
    }

    // Remappe les étapes vers les requêtes importées ; une requête absente est une dépendance manquante.
    const steps = item.steps.map((step) => {
      const requestId = requestRefMap.get(step.requestRef);
      if (!requestId) {
        throw badRequest(`Dépendance manquante : une requête composée par la séquence "${item.name}" n'est pas incluse dans le package`);
      }
      return { role: step.role, requestId, inputBindings: step.inputBindings };
    });

    const data = {
      solutionId,
      capabilityId: item.capabilityRef ? (capabilityRefMap.get(item.capabilityRef) ?? null) : null,
      description: item.description,
      position: item.position,
      steps: JSON.stringify(steps),
    };

    const existing = await db.apiSequence.findFirst({ where: { solutionId, name: item.name } });

    if (!existing) {
      const created = await db.apiSequence.create({ data: { name: item.name, ...data } });
      refMap.set(item.ref, created.id);
      result.created++;
      continue;
    }

    const decision = decisions[`apiSequence:${item.ref}`] ?? "skip";
    if (decision === "skip") {
      refMap.set(item.ref, existing.id);
      result.skipped++;
    } else if (decision === "overwrite") {
      await db.apiSequence.update({ where: { id: existing.id }, data });
      refMap.set(item.ref, existing.id);
      result.updated++;
    } else {
      const name = await makeUniqueName(item.name, async (candidate) =>
        !!(await db.apiSequence.findFirst({ where: { solutionId, name: candidate } }))
      );
      const created = await db.apiSequence.create({ data: { name, ...data } });
      refMap.set(item.ref, created.id);
      result.duplicated++;
    }
  }

  return { result, refMap };
}
