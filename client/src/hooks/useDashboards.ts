import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createDashboard,
  createDashboardWidget,
  deleteDashboard,
  deleteDashboardWidget,
  duplicateDashboard,
  duplicateDashboardWidget,
  listDashboards,
  listDashboardWidgets,
  reorderDashboards,
  reorderDashboardWidgets,
  runDashboard,
  runDashboardWidget,
  runSupervision,
  updateDashboard,
  updateDashboardWidget,
} from "@/lib/api";
import type { Dashboard, DashboardWidget } from "@/lib/types";

export function useDashboards(solutionId: string | undefined) {
  return useQuery({
    queryKey: ["dashboards", solutionId],
    queryFn: () => listDashboards(solutionId!),
    enabled: !!solutionId,
  });
}

/** Toutes solutions confondues — pour la sélection à l'export. */
export function useAllDashboards() {
  return useQuery({ queryKey: ["dashboards", "all"], queryFn: () => listDashboards() });
}

export function useCreateDashboard(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Omit<Parameters<typeof createDashboard>[0], "solutionId">) =>
      createDashboard({ solutionId, ...data }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["dashboards", solutionId] }),
  });
}

export function useUpdateDashboard(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Parameters<typeof updateDashboard>[1] }) =>
      updateDashboard(id, data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["dashboards", solutionId] }),
  });
}

export function useDeleteDashboard(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteDashboard(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["dashboards", solutionId] }),
  });
}

/** Réordonnancement (glisser-déposer) avec mise à jour optimiste du cache — pilote l'ordre de
 * rendu en Supervision (les dashboards y sont chargés triés par `ordre` côté serveur). */
export function useReorderDashboards(solutionId: string) {
  const queryClient = useQueryClient();
  const key = ["dashboards", solutionId];
  return useMutation({
    mutationFn: (orderedIds: string[]) => reorderDashboards(orderedIds.map((id) => ({ id }))),
    onMutate: async (orderedIds) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<Dashboard[]>(key);
      if (previous) {
        const byId = new Map(previous.map((d) => [d.id, d]));
        queryClient.setQueryData<Dashboard[]>(
          key,
          orderedIds.map((id, ordre) => ({ ...byId.get(id)!, ordre }))
        );
      }
      return { previous };
    },
    onError: (_e, _v, ctx) => ctx?.previous && queryClient.setQueryData(key, ctx.previous),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

/** Exécution : sans invalidation de cache — aucune exécution n'est persistée. */
export function useRunDashboard() {
  return useMutation({
    mutationFn: ({ id, ...data }: { id: string; environnementId: string; confirmed?: boolean }) =>
      runDashboard(id, data),
  });
}

/** Supervision : lance d'un bloc tous les dashboards de la solution de l'environnement. */
export function useRunSupervision() {
  return useMutation({ mutationFn: runSupervision });
}

/**
 * Rafraîchissement d'UNE source de la supervision (le bouton d'un widget).
 *
 * Mutation distincte de `useRunSupervision`, et c'est nécessaire : partager la même ferait
 * passer `isPending` à vrai pendant qu'une seule tuile se recharge — et la page entière
 * basculerait sur son squelette d'attente, effaçant tout ce qu'on voulait justement garder.
 */
export function useRefreshSupervisionSource() {
  return useMutation({
    mutationFn: (data: { environnementId: string; capabilityKey: string; confirmed?: boolean }) => runSupervision(data),
  });
}

export function useDuplicateDashboard(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, suffixe }: { id: string; suffixe: string }) => duplicateDashboard(id, suffixe),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["dashboards", solutionId] }),
  });
}

// ---------------------------------------------------------------------------
// Widgets de catalogue — réutilisables, attachés aux dashboards par référence.
// Une modification de widget peut changer un dashboard : on invalide les deux caches.
// ---------------------------------------------------------------------------

function invalidateWidgetsAndDashboards(queryClient: ReturnType<typeof useQueryClient>, solutionId: string) {
  queryClient.invalidateQueries({ queryKey: ["dashboard-widgets", solutionId] });
  queryClient.invalidateQueries({ queryKey: ["dashboards", solutionId] });
}

export function useDashboardWidgets(solutionId: string | undefined) {
  return useQuery({
    queryKey: ["dashboard-widgets", solutionId],
    queryFn: () => listDashboardWidgets(solutionId!),
    enabled: !!solutionId,
  });
}

export function useCreateDashboardWidget(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Omit<Parameters<typeof createDashboardWidget>[0], "solutionId">) =>
      createDashboardWidget({ solutionId, ...data }),
    onSuccess: () => invalidateWidgetsAndDashboards(queryClient, solutionId),
  });
}

export function useUpdateDashboardWidget(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Parameters<typeof updateDashboardWidget>[1] }) =>
      updateDashboardWidget(id, data),
    onSuccess: () => invalidateWidgetsAndDashboards(queryClient, solutionId),
  });
}

export function useDeleteDashboardWidget(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteDashboardWidget(id),
    onSuccess: () => invalidateWidgetsAndDashboards(queryClient, solutionId),
  });
}

export function useDuplicateDashboardWidget(solutionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, suffixe }: { id: string; suffixe: string }) => duplicateDashboardWidget(id, suffixe),
    onSuccess: () => invalidateWidgetsAndDashboards(queryClient, solutionId),
  });
}

/** Réordonnancement (glisser-déposer) avec mise à jour optimiste du cache. */
export function useReorderDashboardWidgets(solutionId: string) {
  const queryClient = useQueryClient();
  const key = ["dashboard-widgets", solutionId];
  return useMutation({
    mutationFn: (orderedIds: string[]) => reorderDashboardWidgets(orderedIds.map((id) => ({ id }))),
    onMutate: async (orderedIds) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<DashboardWidget[]>(key);
      if (previous) {
        const byId = new Map(previous.map((w) => [w.id, w]));
        queryClient.setQueryData<DashboardWidget[]>(
          key,
          orderedIds.map((id, ordre) => ({ ...byId.get(id)!, ordre }))
        );
      }
      return { previous };
    },
    onError: (_e, _v, ctx) => ctx?.previous && queryClient.setQueryData(key, ctx.previous),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

/** Aperçu d'un seul widget — sans persistance, comme les autres runners. */
export function useRunDashboardWidget() {
  return useMutation({
    mutationFn: ({ id, ...data }: { id: string; environnementId: string; confirmed?: boolean }) =>
      runDashboardWidget(id, data),
  });
}
