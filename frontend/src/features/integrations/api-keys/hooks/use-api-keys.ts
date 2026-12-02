"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useAppMutation } from "@/lib/query/mutation";
import {
  apiKeysService,
  type ApiKeyListParams,
} from "@/features/integrations/api-keys/services/api-keys.service";

export const apiKeyKeys = {
  all: ["integration-api-keys"] as const,
  list: (params: Record<string, unknown>) =>
    [...apiKeyKeys.all, "list", params] as const,
};

export function useApiKeys(params: ApiKeyListParams, enabled = true) {
  return useQuery({
    queryKey: apiKeyKeys.list(params),
    queryFn: () => apiKeysService.list(params),
    enabled,
    placeholderData: (previous) => previous,
  });
}

export function useCreateApiKey() {
  const client = useQueryClient();
  return useAppMutation({
    mutationFn: (name: string) => apiKeysService.create(name),
    onSettled: () => client.invalidateQueries({ queryKey: apiKeyKeys.all }),
  });
}

export function useRevokeApiKey() {
  const client = useQueryClient();
  return useAppMutation({
    mutationFn: (uuid: string) => apiKeysService.revoke(uuid),
    onSettled: () => client.invalidateQueries({ queryKey: apiKeyKeys.all }),
  });
}
