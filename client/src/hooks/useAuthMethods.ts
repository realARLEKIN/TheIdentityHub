import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createAuthMethod, deleteAuthMethod, duplicateAuthMethod, getAuthMethod, listAuthMethods, updateAuthMethod } from "@/lib/api";

export function useAuthMethods() {
  return useQuery({ queryKey: ["auth-methods"], queryFn: listAuthMethods });
}

export function useAuthMethod(id: string | undefined) {
  return useQuery({ queryKey: ["auth-methods", id], queryFn: () => getAuthMethod(id!), enabled: !!id });
}

export function useCreateAuthMethod() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createAuthMethod,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["auth-methods"] }),
  });
}

export function useUpdateAuthMethod(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Parameters<typeof updateAuthMethod>[1]) => updateAuthMethod(id, data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["auth-methods"] }),
  });
}

export function useDuplicateAuthMethod() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, suffixe }: { id: string; suffixe: string }) => duplicateAuthMethod(id, suffixe),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["auth-methods"] }),
  });
}

export function useDeleteAuthMethod() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, cascade }: { id: string; cascade?: boolean }) => deleteAuthMethod(id, cascade),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["auth-methods"] });
      queryClient.invalidateQueries({ queryKey: ["solutions"] });
      queryClient.invalidateQueries({ queryKey: ["environnements"] });
    },
  });
}
