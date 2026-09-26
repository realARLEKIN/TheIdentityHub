import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  applyFlowMatrixTemplate,
  createFlowMatrixTemplate,
  deleteFlowMatrixTemplate,
  duplicateFlowMatrixTemplate,
  getFlowMatrixTemplate,
  importFlowMatrixTemplate,
  listFlowMatrixTemplates,
  updateFlowMatrixTemplate,
} from "@/lib/api";

export function useFlowMatrixTemplates() {
  return useQuery({ queryKey: ["flow-matrix-templates"], queryFn: listFlowMatrixTemplates });
}

export function useFlowMatrixTemplate(id: string | undefined) {
  return useQuery({
    queryKey: ["flow-matrix-templates", id],
    queryFn: () => getFlowMatrixTemplate(id!),
    enabled: !!id,
  });
}

export function useCreateFlowMatrixTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createFlowMatrixTemplate,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["flow-matrix-templates"] }),
  });
}

export function useUpdateFlowMatrixTemplate(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Parameters<typeof updateFlowMatrixTemplate>[1]) => updateFlowMatrixTemplate(id, data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["flow-matrix-templates"] }),
  });
}

/** Import Excel : REMPLACE le contenu du modèle, comme pour une matrice. */
export function useImportFlowMatrixTemplate(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => importFlowMatrixTemplate(id, file),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["flow-matrix-templates"] }),
  });
}

export function useDeleteFlowMatrixTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteFlowMatrixTemplate,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["flow-matrix-templates"] }),
  });
}

export function useDuplicateFlowMatrixTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, suffixe }: { id: string; suffixe: string }) => duplicateFlowMatrixTemplate(id, suffixe),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["flow-matrix-templates"] }),
  });
}

/**
 * Application d'un modèle à une matrice : le contenu de la matrice est REMPLACÉ.
 *
 * Invalide les trois listes de la matrice ainsi que les compteurs de la fiche client —
 * les mêmes clés que l'import Excel, qui produit exactement le même effet.
 */
export function useApplyFlowMatrixTemplate(matrixId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (templateId: string) => applyFlowMatrixTemplate(matrixId, templateId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["zones", matrixId] });
      queryClient.invalidateQueries({ queryKey: ["systemes", matrixId] });
      queryClient.invalidateQueries({ queryKey: ["connexions", matrixId] });
      queryClient.invalidateQueries({ queryKey: ["flow-matrices"] });
    },
  });
}
