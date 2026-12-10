import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createApiFolder,
  createApiRequest,
  createApiSequence,
  createCapability,
  detectCapabilityFields,
  listCapabilityImplementers,
  deleteApiFolder,
  deleteApiRequest,
  deleteApiSequence,
  deleteCapability,
  duplicateApiRequest,
  duplicateApiSequence,
  duplicateCapability,
  attachCapabilities,
  getApiRequest,
  importPostmanCollection,
  getApiSequence,
  listApiFolders,
  listApiRequests,
  listApiSequences,
  listCapabilities,
  reorderApiFolders,
  reorderApiRequests,
  reorderApiSequences,
  runApiRequest,
  runCapabilityAll,
  runSequence,
  updateApiFolder,
  updateApiRequest,
  updateApiSequence,
  updateCapability,
} from "@/lib/api";
import type { ApiRequest, ApiRequestFolder, ApiSequence } from "@/lib/types";

// ---------------------------------------------------------------------------
// Capabilities
// ---------------------------------------------------------------------------

export function useCapabilities() {
  return useQuery({ queryKey: ["api-capabilities"], queryFn: listCapabilities });
}

/** Requêtes qui implémentent une capability — pour proposer un échantillonnage. */
export function useCapabilityImplementers(capabilityId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["capability-implementers", capabilityId],
    queryFn: () => listCapabilityImplementers(capabilityId!),
    enabled: !!capabilityId && enabled,
  });
}

/** Échantillonnage d'une requête pour détecter les champs renvoyés (pas de cache : action). */
export function useDetectCapabilityFields() {
  return useMutation({ mutationFn: detectCapabilityFields });
}

export function useCreateCapability() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createCapability,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["api-capabilities"] }),
  });
}

export function useUpdateCapability() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Parameters<typeof updateCapability>[1] }) =>
      updateCapability(id, data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["api-capabilities"] }),
  });
}

export function useDeleteCapability() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteCapability(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["api-capabilities"] }),
  });
}

export function useDuplicateCapability() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, suffix }: { id: string; suffix: string }) => duplicateCapability(id, suffix),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["api-capabilities"] }),
  });
}

// ---------------------------------------------------------------------------
// Dossiers et requêtes — toujours cadrés par la Solution propriétaire.
// ---------------------------------------------------------------------------

function invalidateCatalog(queryClient: ReturnType<typeof useQueryClient>, solutionId: string) {
  queryClient.invalidateQueries({ queryKey: ["api-folders", solutionId] });
  queryClient.invalidateQueries({ queryKey: ["api-requests", solutionId] });
  queryClient.invalidateQueries({ queryKey: ["api-sequences", solutionId] });
  // Le compteur d'implémentations affiché sur l'écran des capabilities
  queryClient.invalidateQueries({ queryKey: ["api-capabilities"] });
}

export function useApiFolders(solutionId: string | undefined) {
  return useQuery({
    queryKey: ["api-folders", solutionId],
    queryFn: () => listApiFolders(solutionId!),
    enabled: !!solutionId,
  });
}

export function useCreateApiFolder(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: { name: string; parentId?: string | null; position?: number }) => createApiFolder({ solutionId, ...data }),
    onSuccess: () => invalidateCatalog(queryClient, solutionId),
  });
}

export function useUpdateApiFolder(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Parameters<typeof updateApiFolder>[1] }) =>
      updateApiFolder(id, data),
    onSuccess: () => invalidateCatalog(queryClient, solutionId),
  });
}

export function useDeleteApiFolder(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteApiFolder(id),
    onSuccess: () => invalidateCatalog(queryClient, solutionId),
  });
}

/**
 * Réordonnancement des dossiers (glisser-déposer), y compris changement de dossier parent.
 * Mise à jour optimiste du cache pour un classement instantané, puis réconciliation.
 */
export function useReorderApiFolders(solutionId: string) {
  const queryClient = useQueryClient();
  const key = ["api-folders", solutionId];
  return useMutation({
    mutationFn: (items: { id: string; parentId: string | null }[]) => reorderApiFolders(items),
    onMutate: async (items) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ApiRequestFolder[]>(key);
      if (previous) {
        const byId = new Map(previous.map((f) => [f.id, f]));
        const patched = items.map((it, position) => ({ ...byId.get(it.id)!, parentId: it.parentId, position }));
        const touched = new Set(items.map((i) => i.id));
        queryClient.setQueryData<ApiRequestFolder[]>(key, [...patched, ...previous.filter((f) => !touched.has(f.id))]);
      }
      return { previous };
    },
    onError: (_e, _v, ctx) => ctx?.previous && queryClient.setQueryData(key, ctx.previous),
    onSettled: () => invalidateCatalog(queryClient, solutionId),
  });
}

/**
 * Réordonnancement des requêtes, y compris changement de dossier (les deux dans le même geste).
 * Chaque item porte son `folderId` cible ; le cache est mis à jour de façon optimiste.
 */
export function useReorderApiRequests(solutionId: string) {
  const queryClient = useQueryClient();
  const key = ["api-requests", solutionId];
  return useMutation({
    mutationFn: (items: { id: string; folderId: string | null }[]) => reorderApiRequests(items),
    onMutate: async (items) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ApiRequest[]>(key);
      if (previous) {
        const byId = new Map(previous.map((r) => [r.id, r]));
        const patched = items.map((it, position) => ({ ...byId.get(it.id)!, folderId: it.folderId, position }));
        // Conserve d'éventuelles requêtes hors du lot (filtre de recherche) sans les perdre.
        const touched = new Set(items.map((i) => i.id));
        const untouched = previous.filter((r) => !touched.has(r.id));
        queryClient.setQueryData<ApiRequest[]>(key, [...patched, ...untouched]);
      }
      return { previous };
    },
    onError: (_e, _v, ctx) => ctx?.previous && queryClient.setQueryData(key, ctx.previous),
    onSettled: () => invalidateCatalog(queryClient, solutionId),
  });
}

/** Rattachement en lot de requêtes à des capabilities (après un import Postman). */
export function useAttachCapabilities(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: attachCapabilities,
    onSuccess: () => invalidateCatalog(queryClient, solutionId),
  });
}

/** Import d'une collection Postman dans le catalogue de la Solution. */
export function useImportPostmanCollection(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: importPostmanCollection,
    onSuccess: () => invalidateCatalog(queryClient, solutionId),
  });
}

export function useApiRequests(solutionId: string | undefined) {
  return useQuery({
    queryKey: ["api-requests", solutionId],
    queryFn: () => listApiRequests(solutionId!),
    enabled: !!solutionId,
  });
}

/** Une requête isolée par id — utile quand seul l'id est connu (ex. requête résolue via une capability). */
export function useApiRequest(id: string | undefined) {
  return useQuery({
    queryKey: ["api-request", id],
    queryFn: () => getApiRequest(id!),
    enabled: !!id,
  });
}

export function useCreateApiRequest(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Omit<Parameters<typeof createApiRequest>[0], "solutionId">) =>
      createApiRequest({ solutionId, ...data }),
    onSuccess: () => invalidateCatalog(queryClient, solutionId),
  });
}

export function useUpdateApiRequest(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Parameters<typeof updateApiRequest>[1] }) =>
      updateApiRequest(id, data),
    onSuccess: () => invalidateCatalog(queryClient, solutionId),
  });
}

export function useDeleteApiRequest(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteApiRequest(id),
    onSuccess: () => invalidateCatalog(queryClient, solutionId),
  });
}

export function useDuplicateApiRequest(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, suffix }: { id: string; suffix: string }) => duplicateApiRequest(id, suffix),
    onSuccess: () => invalidateCatalog(queryClient, solutionId),
  });
}

/**
 * Exécution : volontairement sans invalidation de cache — aucune exécution n'est
 * persistée (cf. décision d'architecture), le dernier résultat vit dans l'état local
 * du Runner et dans la console d'activité.
 */
export function useRunApiRequest() {
  return useMutation({ mutationFn: runApiRequest });
}

// ---------------------------------------------------------------------------
// Séquences (chaînage / itération) — cadrées par la Solution, comme les requêtes.
// ---------------------------------------------------------------------------

/**
 * Catalogue ENTIER, toutes solutions confondues — ce que demande un scénario d'opérations en
 * masse, dont une étape peut cibler n'importe quelle solution. Les écrans rattachés à une
 * solution gardent, eux, la variante filtrée et conditionnée ci-dessus.
 */
export function useAllApiRequests() {
  return useQuery({ queryKey: ["api-requests", "all"], queryFn: () => listApiRequests() });
}

export function useAllApiSequences() {
  return useQuery({ queryKey: ["api-sequences", "all"], queryFn: () => listApiSequences() });
}

export function useApiSequences(solutionId: string | undefined) {
  return useQuery({
    queryKey: ["api-sequences", solutionId],
    queryFn: () => listApiSequences(solutionId!),
    enabled: !!solutionId,
  });
}

/** Une séquence isolée par id (avec ses `.steps`) — pour résoudre les params d'une séquence via capability. */
export function useApiSequence(id: string | undefined) {
  return useQuery({
    queryKey: ["api-sequence", id],
    queryFn: () => getApiSequence(id!),
    enabled: !!id,
  });
}

export function useCreateApiSequence(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Omit<Parameters<typeof createApiSequence>[0], "solutionId">) =>
      createApiSequence({ solutionId, ...data }),
    onSuccess: () => invalidateCatalog(queryClient, solutionId),
  });
}

export function useUpdateApiSequence(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Parameters<typeof updateApiSequence>[1] }) =>
      updateApiSequence(id, data),
    onSuccess: () => invalidateCatalog(queryClient, solutionId),
  });
}

export function useDeleteApiSequence(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteApiSequence(id),
    onSuccess: () => invalidateCatalog(queryClient, solutionId),
  });
}

export function useDuplicateApiSequence(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, suffix }: { id: string; suffix: string }) => duplicateApiSequence(id, suffix),
    onSuccess: () => invalidateCatalog(queryClient, solutionId),
  });
}

/** Réordonnancement des séquences (glisser-déposer), mise à jour optimiste du cache. */
export function useReorderApiSequences(solutionId: string) {
  const queryClient = useQueryClient();
  const key = ["api-sequences", solutionId];
  return useMutation({
    mutationFn: (orderedIds: string[]) => reorderApiSequences(orderedIds.map((id) => ({ id }))),
    onMutate: async (orderedIds) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ApiSequence[]>(key);
      if (previous) {
        const byId = new Map(previous.map((s) => [s.id, s]));
        const touched = new Set(orderedIds);
        const patched = orderedIds.map((id, position) => ({ ...byId.get(id)!, position }));
        const untouched = previous.filter((s) => !touched.has(s.id));
        queryClient.setQueryData<ApiSequence[]>(key, [...patched, ...untouched]);
      }
      return { previous };
    },
    onError: (_e, _v, ctx) => ctx?.previous && queryClient.setQueryData(key, ctx.previous),
    onSettled: () => invalidateCatalog(queryClient, solutionId),
  });
}

/** Exécution d'une séquence — sans persistance, comme le runner de requêtes. */
export function useRunSequence() {
  return useMutation({ mutationFn: runSequence });
}

// ---------------------------------------------------------------------------
// Consommateurs de capabilities (Lot 5) — sans persistance ni invalidation de cache.
// ---------------------------------------------------------------------------

/** Widget « Santé des sources » de la Vue d'ensemble (capability `sources.list`). */
export function useRunCapabilityAll() {
  return useMutation({
    mutationFn: ({ capabilityKey, clientId }: { capabilityKey: string; clientId?: string }) =>
      runCapabilityAll(capabilityKey, clientId),
  });
}
