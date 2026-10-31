import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  clearActivity,
  createKnowledge,
  deleteConversation,
  deleteKnowledge,
  getAssistantSettings,
  getAssistantStatus,
  getConversation,
  listActivity,
  listConversations,
  listKnowledge,
  updateAssistantSettings,
  updateKnowledge,
  type AssistantKnowledgePayload,
} from "@/lib/assistant";

export function useAssistantSettings() {
  return useQuery({ queryKey: ["assistant", "settings"], queryFn: getAssistantSettings });
}

export function useUpdateAssistantSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: updateAssistantSettings,
    onSuccess: (data) => qc.setQueryData(["assistant", "settings"], data),
  });
}

/** Lance le CLI (`--version`, `auth status`) : pas de nouvelle tentative automatique. */
export function useAssistantStatus(enabled = true) {
  return useQuery({ queryKey: ["assistant", "status"], queryFn: getAssistantStatus, enabled, retry: false, staleTime: 60_000 });
}

export function useConversations(enabled = true) {
  return useQuery({ queryKey: ["assistant", "conversations"], queryFn: listConversations, enabled });
}

export function useConversation(id: string | null) {
  return useQuery({ queryKey: ["assistant", "conversation", id], queryFn: () => getConversation(id!), enabled: Boolean(id) });
}

export function useDeleteConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: deleteConversation,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["assistant", "conversations"] }),
  });
}

export function useKnowledge() {
  return useQuery({ queryKey: ["assistant", "knowledge"], queryFn: listKnowledge });
}

export function useCreateKnowledge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createKnowledge,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["assistant", "knowledge"] }),
  });
}

export function useUpdateKnowledge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<AssistantKnowledgePayload> }) => updateKnowledge(id, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["assistant", "knowledge"] }),
  });
}

export function useDeleteKnowledge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: deleteKnowledge,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["assistant", "knowledge"] }),
  });
}

export function useActivity() {
  return useQuery({ queryKey: ["assistant", "activity"], queryFn: () => listActivity() });
}

export function useClearActivity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: clearActivity,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["assistant", "activity"] }),
  });
}
