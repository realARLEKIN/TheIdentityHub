import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createSolution, deleteSolution, duplicateSolution, getSolution, listSolutions, updateSolution } from "@/lib/api";

export function useSolutions() {
  return useQuery({ queryKey: ["solutions"], queryFn: listSolutions });
}

export function useSolution(id: string | undefined) {
  return useQuery({ queryKey: ["solutions", id], queryFn: () => getSolution(id!), enabled: !!id });
}

export function useCreateSolution() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createSolution,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["solutions"] });
      // Le visualiseur rattaché change où les raccourcis apparaissent.
      queryClient.invalidateQueries({ queryKey: ["visualizers"] });
    },
  });
}

export function useUpdateSolution(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Parameters<typeof updateSolution>[1]) => updateSolution(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["solutions"] });
      // Le visualiseur rattaché change où les raccourcis apparaissent.
      queryClient.invalidateQueries({ queryKey: ["visualizers"] });
    },
  });
}

export function useDuplicateSolution() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: { id: string } & Parameters<typeof duplicateSolution>[1]) => duplicateSolution(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["solutions"] });
      // La copie peut emporter une nouvelle méthode, et change le décompte d'usage de l'ancienne.
      queryClient.invalidateQueries({ queryKey: ["auth-methods"] });
    },
  });
}

export function useDeleteSolution() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, cascade }: { id: string; cascade?: boolean }) => deleteSolution(id, cascade),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["solutions"] });
      queryClient.invalidateQueries({ queryKey: ["environnements"] });
    },
  });
}
