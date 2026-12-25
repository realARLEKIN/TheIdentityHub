import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { addSpecificationAppliances, createSpecification, deleteSpecification, getSpecification, listSpecifications, updateSpecification } from "@/lib/api";
import type { SpecMatrix } from "@/lib/specifications/document";
import type { Specification, SpecificationContent } from "@/lib/specifications/types";
import { useConnexions, useSystemes, useZones } from "./useFlowMatrix";

const LIST = ["specifications"];

export const useSpecifications = () => useQuery({ queryKey: LIST, queryFn: listSpecifications });

export function useCreateSpecification() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createSpecification,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: LIST });
      for (const key of ["flow-matrices", "zones", "systems", "connections"]) qc.invalidateQueries({ queryKey: [key] });
    },
  });
}

export function useDeleteSpecification() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: deleteSpecification, onSuccess: () => qc.invalidateQueries({ queryKey: LIST }) });
}

/**
 * Une spécification et son enregistrement continu : chaque modification part du dernier contenu en
 * cache et enregistre le contenu entier, à la suite des précédentes (`scope`). En cas d'échec, le
 * texte reste à l'écran et la modification suivante l'emporte avec elle.
 */
export function useSpecification(id: string) {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const key = ["specification", id];
  const query = useQuery({ queryKey: key, queryFn: () => getSpecification(id), refetchOnWindowFocus: false, refetchOnReconnect: false });
  const save = useMutation({
    mutationFn: (content: SpecificationContent) => updateSpecification(id, { content }),
    scope: { id: `specification-${id}` },
    onSuccess: () => qc.invalidateQueries({ queryKey: LIST }),
    onError: () => toast.error(t("specifications.errors.saveFailed")),
  });
  const update = (change: (content: SpecificationContent) => SpecificationContent) => {
    const current = qc.getQueryData<Specification>(key);
    if (!current) return;
    const content = change(current.content);
    qc.setQueryData(key, { ...current, content });
    save.mutate(content);
  };
  const setMatrix = useMutation({
    mutationFn: (matrixId: string) => updateSpecification(id, { matrixId }),
    onSuccess: (r) => {
      qc.setQueryData<Specification>(key, (current) => current && { ...current, matrixId: r.matrixId, matrix: r.matrix });
      qc.invalidateQueries({ queryKey: LIST });
    },
    onError: () => toast.error(t("specifications.errors.saveFailed")),
  });
  const addAppliances = useMutation({
    mutationFn: ({ clusterId, appliances }: { clusterId: string; appliances: { name: string; ip: string }[] }) => addSpecificationAppliances(id, clusterId, appliances),
    // Même file que l'enregistrement : le serveur part du contenu à jour.
    scope: { id: `specification-${id}` },
    onSuccess: (r) => {
      qc.setQueryData<Specification>(key, r);
      for (const k of ["zones", "systems", "connections"]) qc.invalidateQueries({ queryKey: [k] });
    },
    onError: () => toast.error(t("specifications.errors.saveFailed")),
  });
  return { ...query, update, save, setMatrix, addAppliances };
}
export type AddAppliances = ReturnType<typeof useSpecification>["addAppliances"];
export type SpecificationUpdate = ReturnType<typeof useSpecification>["update"];

/** Contenu de la matrice liée ; `null` tant qu'il charge. */
export function useSpecificationMatrix(matrixId: string | null | undefined): SpecMatrix | null {
  const { data: zones } = useZones(matrixId ?? "");
  const { data: systems } = useSystemes(matrixId ?? "");
  const { data: connections } = useConnexions(matrixId ?? "");
  return useMemo(() => {
    if (!matrixId) return { zones: [], systems: [], connections: [] };
    return zones && systems && connections ? { zones, systems, connections } : null;
  }, [matrixId, zones, systems, connections]);
}
