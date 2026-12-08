import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getIscIdentityAnalysis,
  getIscReadiness,
  getLastIscLoad,
  getVisualizerAvailability,
  installIscPack,
  listIscEnvironments,
  loadIscModel,
  scanIscProfile,
  searchIscIdentities,
} from "@/lib/visualizers";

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

/*
 * Onglet « Identités » : valeurs réelles du tenant. Jamais persistées côté client non plus :
 * pas de cache durable (gcTime court), pas de nouvelle tentative automatique vers le tenant.
 */
const DATA_QUERY = { retry: false, gcTime: 60_000, refetchOnWindowFocus: false } as const;

export function useIscIdentitySearch(p: { environnementId: string; profileId: string; q: string; offset: number; limit?: number } | null) {
  return useQuery({
    queryKey: ["visualizers", "isc", "data", "search", p],
    queryFn: () => searchIscIdentities(p!),
    enabled: Boolean(p?.environnementId && p.profileId),
    ...DATA_QUERY,
  });
}

export function useIscIdentityAnalysis(environnementId: string, identityId: string | null, profileId?: string) {
  return useQuery({
    queryKey: ["visualizers", "isc", "data", "identity", environnementId, identityId, profileId],
    queryFn: () => getIscIdentityAnalysis(environnementId, identityId!, profileId),
    enabled: Boolean(environnementId && identityId),
    ...DATA_QUERY,
  });
}

export function useScanIscProfile() {
  return useMutation({ mutationFn: scanIscProfile });
}
