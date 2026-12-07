import type { ServerListQuery } from "@/components/entity";
import type { components } from "@/generated/api";
import { platformRequest } from "@/lib/api/platform-request";

type Schemas = components["schemas"];

export type CreditRule = Schemas["CreditRule"];
export type CreditRuleScope = Schemas["CreditRuleScope"];
export type CreditPartValue = Schemas["CreditPartValue"];
export type CreditRuleUpsertInput = Schemas["CreditRuleUpsertInput"];
export type CreditRuleUpsertResult = Schemas["CreditRuleUpsertResult"];
export type CreditSettings = Schemas["CreditSettings"];
export type CreditSettingsInput = Schemas["CreditSettingsInput"];
export type CreditQuote = Schemas["CreditQuote"];
export type CreditQuoteInput = Schemas["CreditQuoteInput"];
export type CreditLevel = Schemas["CreditLevel"];
export type ProductUsageCreditsBulkInput =
  Schemas["ProductUsageCreditsBulkInput"];

export const CREDIT_RULE_SCOPES: CreditRuleScope[] = [
  "default",
  "car_brand",
  "body_type",
  "car_model",
];

export type CreditRulePage = {
  items: CreditRule[];
  total: number;
  limit: number;
  offset: number;
};

const enc = encodeURIComponent;
const RULES = "/v1/credit-rules";

/**
 * Kredi tanımları API: per part usage credits of the products by scope
 * (default, car_brand, body_type, car_model), the brand tolerance and the
 * bulk default credits. Writes need credit_rules.manage.
 */
export const creditRulesService = {
  list(params: ServerListQuery) {
    return platformRequest<CreditRulePage>("GET", RULES, { query: params });
  },
  get(uuid: string) {
    return platformRequest<CreditRule>("GET", `${RULES}/${enc(uuid)}`);
  },
  upsert(body: CreditRuleUpsertInput) {
    return platformRequest<CreditRuleUpsertResult>("POST", RULES, { body });
  },
  update(uuid: string, parts: CreditPartValue[]) {
    return platformRequest<CreditRule>("PUT", `${RULES}/${enc(uuid)}`, {
      body: { parts },
    });
  },
  remove(uuid: string) {
    return platformRequest<void>("DELETE", `${RULES}/${enc(uuid)}`);
  },
  bodyTypes() {
    return platformRequest<string[]>("GET", "/v1/car-body-types");
  },
  settings() {
    return platformRequest<CreditSettings>("GET", "/v1/credit-settings");
  },
  updateSettings(body: CreditSettingsInput) {
    return platformRequest<CreditSettings>("PUT", "/v1/credit-settings", {
      body,
    });
  },
  bulkUsageCredits(body: ProductUsageCreditsBulkInput) {
    return platformRequest<{ updated: number }>(
      "POST",
      "/v1/products/usage-credits/bulk",
      { body },
    );
  },
};

export const creditRulesKeys = {
  all: ["credit-rules"] as const,
  list: (params: ServerListQuery) => ["credit-rules", "list", params] as const,
  defaults: (productUuids: readonly string[]) =>
    ["credit-rules", "defaults", [...productUuids].sort()] as const,
  bodyTypes: ["credit-rules", "body-types"] as const,
  settings: ["credit-rules", "settings"] as const,
};
