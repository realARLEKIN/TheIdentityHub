import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  cancelCsvRun,
  createCsvFlow,
  csvRunEventsUrl,
  deleteCsvFlow,
  duplicateCsvFlow,
  getCsvRunProgress,
  listCsvFlows,
  reorderCsvFlows,
  runCsvFlow,
  updateCsvFlow,
  validateCsvFlow,
} from "@/lib/api";
import type { CsvFlowPayload, CsvRunProgress } from "@/lib/types";

const CLE = "csv-flows";

export function useCsvFlows(solutionId?: string) {
  return useQuery({
    queryKey: [CLE, solutionId ?? "all"],
    queryFn: () => listCsvFlows(solutionId),
  });
}

export function useCreateCsvFlow(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: CsvFlowPayload) => createCsvFlow({ ...data, solutionId }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [CLE] }),
  });
}

export function useUpdateCsvFlow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<CsvFlowPayload> }) => updateCsvFlow(id, data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [CLE] }),
  });
}

export function useDeleteCsvFlow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteCsvFlow,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [CLE] }),
  });
}

export function useDuplicateCsvFlow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, suffixe }: { id: string; suffixe: string }) => duplicateCsvFlow(id, suffixe),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [CLE] }),
  });
}

export function useReorderCsvFlows() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => reorderCsvFlows(ids.map((id) => ({ id }))),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [CLE] }),
  });
}

/** Validation des en-têtes : une action, jamais mise en cache. */
export function useValidateCsvFlow() {
  return useMutation({ mutationFn: validateCsvFlow });
}

export function useRunCsvFlow() {
  return useMutation({ mutationFn: runCsvFlow });
}

export function useCancelCsvRun() {
  return useMutation({ mutationFn: cancelCsvRun });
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
export function useCsvRunProgress(runId: string | null): CsvRunProgress | null {
  const [progress, setProgress] = useState<CsvRunProgress | null>(null);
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

    const appliquer = (p: CsvRunProgress) => {
      if (!vivant || p.processedRows < dernierNumero.current) return;
      dernierNumero.current = p.processedRows;
      setProgress(p);
    };

    getCsvRunProgress(runId).then(appliquer).catch(() => {});

    const source = new EventSource(csvRunEventsUrl(runId));
    source.onmessage = (e) => {
      try {
        const p = JSON.parse(e.data) as CsvRunProgress;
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
