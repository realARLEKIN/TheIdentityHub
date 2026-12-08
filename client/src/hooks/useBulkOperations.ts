import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  bulkRunEventsUrl,
  cancelBulkRun,
  createBulkScenario,
  deleteBulkScenario,
  duplicateBulkScenario,
  getBulkRunProgress,
  listBulkScenarios,
  planBulkRun,
  reorderBulkScenarios,
  runBulkScenario,
  updateBulkScenario,
} from "@/lib/api";
import type { BulkRunProgress, BulkScenarioPayload } from "@/lib/types";

const CLE = "bulk-scenarios";

/** Avec `clientId`, les scénarios reviennent annotés de ce qui les empêche de tourner chez lui. */
export function useBulkScenarios(clientId?: string) {
  return useQuery({
    queryKey: [CLE, clientId ?? "all"],
    queryFn: () => listBulkScenarios(clientId),
  });
}

export function useCreateBulkScenario() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: BulkScenarioPayload) => createBulkScenario(data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [CLE] }),
  });
}

export function useUpdateBulkScenario() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<BulkScenarioPayload> }) => updateBulkScenario(id, data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [CLE] }),
  });
}

export function useDeleteBulkScenario() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteBulkScenario,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [CLE] }),
  });
}

export function useDuplicateBulkScenario() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, suffixe }: { id: string; suffixe: string }) => duplicateBulkScenario(id, suffixe),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [CLE] }),
  });
}

export function useReorderBulkScenarios() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => reorderBulkScenarios(ids.map((id) => ({ id }))),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [CLE] }),
  });
}

/** Plan du lot : une action, jamais mise en cache (elle dépend du fichier en cours). */
export function usePlanBulkRun() {
  return useMutation({ mutationFn: planBulkRun });
}

export function useRunBulkScenario() {
  return useMutation({ mutationFn: runBulkScenario });
}

export function useCancelBulkRun() {
  return useMutation({ mutationFn: cancelBulkRun });
}

/**
 * Progression d'un run, en direct.
 *
 * Abonnement au flux d'événements du serveur plutôt qu'une interrogation en boucle : un lot de
 * 5 000 lignes avance en continu, et c'est le serveur qui sait quand il a avancé. Un premier
 * appel classique amorce l'affichage — sans lui, l'écran resterait vide jusqu'au premier
 * événement, qui peut tarder si la première ligne est lente.
 *
 * Le flux est refermé dès que le run est terminé : laisser la connexion ouverte retiendrait un
 * abonné côté serveur pour rien.
 */
export function useBulkRunProgress(runId: string | null): BulkRunProgress | null {
  const [progress, setProgress] = useState<BulkRunProgress | null>(null);
  // Évite d'écraser un état déjà avancé par la réponse tardive de l'amorçage.
  const dernierNumero = useRef(-1);

  useEffect(() => {
    if (!runId) {
      setProgress(null);
      dernierNumero.current = -1;
      return;
    }

    let vivant = true;
    dernierNumero.current = -1;

    const appliquer = (p: BulkRunProgress) => {
      if (!vivant || p.processedRows < dernierNumero.current) return;
      dernierNumero.current = p.processedRows;
      setProgress(p);
    };

    getBulkRunProgress(runId).then(appliquer).catch(() => {});

    const source = new EventSource(bulkRunEventsUrl(runId));
    source.onmessage = (e) => {
      try {
        const p = JSON.parse(e.data) as BulkRunProgress;
        appliquer(p);
        if (p.status !== "running") source.close();
      } catch {
        // Un événement illisible ne doit pas interrompre le suivi.
      }
    };
    // Une coupure du flux ne perd pas le run : il continue côté serveur et son état reste
    // interrogeable ; on ferme simplement la connexion morte.
    source.onerror = () => source.close();

    return () => {
      vivant = false;
      source.close();
    };
  }, [runId]);

  return progress;
}
