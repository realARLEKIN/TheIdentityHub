import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createEnvironnement, getEnvironnement, listEnvironnements, updateEnvironnement } from "@/lib/api";

export function useEnvironnements(params?: { clientId?: string }) {
  return useQuery({ queryKey: ["environnements", params], queryFn: () => listEnvironnements(params) });
}

export function useEnvironnement(id: string | undefined) {
  return useQuery({
    queryKey: ["environnements", id],
    queryFn: () => getEnvironnement(id!),
    enabled: !!id,
  });
}

export function useCreateEnvironnement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createEnvironnement,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["environnements"] });
      // Les tuiles de la liste des clients affichent un décompte d'environnements :
      // sans cette invalidation, elles gardent l'ancien chiffre après une création.
      queryClient.invalidateQueries({ queryKey: ["clients"] });
    },
  });
}

export function useUpdateEnvironnement(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Parameters<typeof updateEnvironnement>[1]) => updateEnvironnement(id, data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["environnements"] }),
  });
}
