import type { ServerListParams } from "@/components/entity";
import type { components } from "@/generated/api";
import { platformRequest } from "@/lib/api/platform-request";

type Schemas = components["schemas"];

/** TEC-1351: an integration API key in the list (never the key itself). */
export type IntegrationApiKey = Schemas["IntegrationAPIKey"];
/** The create answer: carries `api_key` this one time. */
export type CreatedIntegrationApiKey = Schemas["IntegrationAPIKeyCreated"];

export type Page<T> = {
  items: T[];
  total: number;
  limit: number;
  offset: number;
};

/**
 * GET /v1/platform/integrations/api-keys: `status` CSV (active, revoked),
 * sort created_at | last_used_at | name.
 */
export type ApiKeyListParams = ServerListParams & { status?: string };

export const API_KEY_STATUSES = ["active", "revoked"] as const;

const enc = encodeURIComponent;

export const apiKeysService = {
  list: (params: ApiKeyListParams) =>
    platformRequest<Page<IntegrationApiKey>>(
      "GET",
      "/v1/platform/integrations/api-keys",
      { query: params },
    ),

  create: (name: string) =>
    platformRequest<CreatedIntegrationApiKey>(
      "POST",
      "/v1/platform/integrations/api-keys",
      { body: { name } },
    ),

  revoke: (uuid: string) =>
    platformRequest<void>(
      "DELETE",
      `/v1/platform/integrations/api-keys/${enc(uuid)}`,
    ),
};
