import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createConnexion,
  createFlowMatrix,
  createSysteme,
  createZone,
  deleteConnexion,
  deleteFlowMatrix,
  deleteSysteme,
  deleteZone,
  getFlowMatrix,
  importFlowMatrix,
  listConnexions,
  listFlowMatrices,
  listSystemes,
  listZones,
  updateConnexion,
  updateSysteme,
  updateZone,
} from "@/lib/api";

function invalidateFlowMatrix(queryClient: ReturnType<typeof useQueryClient>, matrixId: string) {
  queryClient.invalidateQueries({ queryKey: ["zones", matrixId] });
  queryClient.invalidateQueries({ queryKey: ["systemes", matrixId] });
  queryClient.invalidateQueries({ queryKey: ["connexions", matrixId] });
  // Les compteurs zones/systèmes affichés sur la liste des matrices
  queryClient.invalidateQueries({ queryKey: ["flow-matrices"] });
}

// Matrices
export function useFlowMatrices(clientId: string) {
  return useQuery({
    queryKey: ["flow-matrices", clientId],
    queryFn: () => listFlowMatrices(clientId),
    enabled: !!clientId,
  });
}

export function useFlowMatrix(id: string | undefined) {
  return useQuery({ queryKey: ["flow-matrix", id], queryFn: () => getFlowMatrix(id!), enabled: !!id });
}

export function useCreateFlowMatrix(clientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: { classification: string }) => createFlowMatrix({ clientId, ...data }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["flow-matrices"] }),
  });
}

export function useDeleteFlowMatrix() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteFlowMatrix(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["flow-matrices"] }),
  });
}

// Zones
export function useZones(matrixId: string) {
  return useQuery({ queryKey: ["zones", matrixId], queryFn: () => listZones(matrixId), enabled: !!matrixId });
}

export function useCreateZone(matrixId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: { nom: string; couleur?: string; parentId?: string | null }) =>
      createZone({ matrixId, ...data }),
    onSuccess: () => invalidateFlowMatrix(queryClient, matrixId),
  });
}

export function useUpdateZone(matrixId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Parameters<typeof updateZone>[1] }) => updateZone(id, data),
    onSuccess: () => invalidateFlowMatrix(queryClient, matrixId),
  });
}

export function useDeleteZone(matrixId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteZone(id),
    onSuccess: () => invalidateFlowMatrix(queryClient, matrixId),
  });
}

// Systèmes
export function useSystemes(matrixId: string) {
  return useQuery({ queryKey: ["systemes", matrixId], queryFn: () => listSystemes(matrixId), enabled: !!matrixId });
}

export function useCreateSysteme(matrixId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Omit<Parameters<typeof createSysteme>[0], "matrixId">) => createSysteme({ matrixId, ...data }),
    onSuccess: () => invalidateFlowMatrix(queryClient, matrixId),
  });
}

export function useUpdateSysteme(matrixId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Parameters<typeof updateSysteme>[1] }) => updateSysteme(id, data),
    onSuccess: () => invalidateFlowMatrix(queryClient, matrixId),
  });
}

export function useDeleteSysteme(matrixId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteSysteme(id),
    onSuccess: () => invalidateFlowMatrix(queryClient, matrixId),
  });
}

// Connexions
export function useConnexions(matrixId: string) {
  return useQuery({
    queryKey: ["connexions", matrixId],
    queryFn: () => listConnexions(matrixId),
    enabled: !!matrixId,
  });
}

export function useCreateConnexion(matrixId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createConnexion,
    onSuccess: () => invalidateFlowMatrix(queryClient, matrixId),
  });
}

export function useUpdateConnexion(matrixId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Parameters<typeof updateConnexion>[1] }) =>
      updateConnexion(id, data),
    onSuccess: () => invalidateFlowMatrix(queryClient, matrixId),
  });
}

export function useDeleteConnexion(matrixId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteConnexion(id),
    onSuccess: () => invalidateFlowMatrix(queryClient, matrixId),
  });
}

// Import Excel (remplacement complet)
export function useImportFlowMatrix(matrixId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => importFlowMatrix(matrixId, file),
    onSuccess: () => invalidateFlowMatrix(queryClient, matrixId),
  });
}
