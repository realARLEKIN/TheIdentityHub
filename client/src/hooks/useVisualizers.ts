import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getIscReadiness, getLastIscLoad, getVisualizerAvailability, installIscPack, listIscEnvironments, loadIscModel } from "@/lib/visualizers";

/** Par Solution rattachée à un visualiseur : ses appels obligatoires sont-ils prêts ? */
export function useVisualizerAvailability() {
  return useQuery({ queryKey: ["visualizers", "availability"], queryFn: getVisualizerAvailability, staleTime: 30_000 });
}

export function useIscEnvironments() {
  return useQuery({ queryKey: ["visualizers", "isc", "environments"], queryFn: listIscEnvironments });
}

export function useIscReadiness(solutionId: string | undefined) {
  return useQuery({ queryKey: ["visualizers", "isc", "readiness", solutionId], queryFn: () => getIscReadiness(solutionId!), enabled: Boolean(solutionId) });
}

/** Dernier chargement gardé en mémoire par le serveur (comme la dernière supervision). */
export function useIscLastLoad(environnementId: string | undefined) {
  return useQuery({ queryKey: ["visualizers", "isc", "load", environnementId], queryFn: () => getLastIscLoad(environnementId!), enabled: Boolean(environnementId) });
}

export function useInstallIscPack() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: installIscPack,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["visualizers", "isc"] });
      // Le catalogue d'API reçoit de nouvelles requêtes et capabilities.
      for (const key of ["api-capabilities", "api-folders", "api-requests", "capability-implementers"]) qc.invalidateQueries({ queryKey: [key] });
    },
  });
}

export function useLoadIscModel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: loadIscModel,
    onSuccess: (data) => qc.setQueryData(["visualizers", "isc", "load", data.environnement.id], data),
  });
}
