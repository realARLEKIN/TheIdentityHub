import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createProcedure,
  deleteProcedure,
  duplicateProcedure,
  listProcedureTags,
  listProcedures,
  updateProcedure,
} from "@/lib/api";

export function useProcedures(filtres?: { solutionId?: string; tag?: string }) {
  return useQuery({
    queryKey: ["procedures", filtres?.solutionId ?? null, filtres?.tag ?? null],
    queryFn: () => listProcedures(filtres),
  });
}

/** Vocabulaire de tags existant — alimente l'autocomplétion à la saisie. */
export function useProcedureTags() {
  return useQuery({ queryKey: ["procedure-tags"], queryFn: listProcedureTags });
}

/**
 * Toute écriture invalide aussi `procedure-tags` : créer une procédure avec un tag inédit
 * doit le faire apparaître immédiatement dans l'autocomplétion, sans rechargement.
 */
function useInvalidate() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["procedures"] });
    queryClient.invalidateQueries({ queryKey: ["procedure-tags"] });
  };
}

export function useCreateProcedure() {
  const invalider = useInvalidate();
  return useMutation({ mutationFn: createProcedure, onSuccess: invalider });
}

export function useUpdateProcedure() {
  const invalider = useInvalidate();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Parameters<typeof updateProcedure>[1] }) =>
      updateProcedure(id, data),
    onSuccess: invalider,
  });
}

export function useDeleteProcedure() {
  const invalider = useInvalidate();
  return useMutation({ mutationFn: deleteProcedure, onSuccess: invalider });
}

export function useDuplicateProcedure() {
  const invalider = useInvalidate();
  return useMutation({
    mutationFn: ({ id, suffixe }: { id: string; suffixe: string }) => duplicateProcedure(id, suffixe),
    onSuccess: invalider,
  });
}
