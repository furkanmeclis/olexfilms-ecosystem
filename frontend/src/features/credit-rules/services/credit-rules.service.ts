import type { ServerListQuery } from "@/components/entity";
import {
  catalogService,
  type CatalogProduct,
} from "@/features/catalog/services/catalog.service";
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
const PRODUCT_PAGE = 100;

/** `product_uuid` filter value of the system wide rules (product null). */
export const ALL_PRODUCTS = "all";

/**
 * Every product of the brand, sorted by category then name. The pickers
 * filter on the client: a first page of 20 by name (the old remote search)
 * showed only the window films, and the server search ignores the
 * category name.
 */
export async function allCatalogProducts(): Promise<CatalogProduct[]> {
  const out: CatalogProduct[] = [];
  for (let offset = 0; ; offset += PRODUCT_PAGE) {
    const page = await catalogService.listProducts({
      limit: PRODUCT_PAGE,
      offset,
      sort: "category",
    });
    out.push(...page.items);
    if (page.items.length === 0 || out.length >= page.total) break;
  }
  return out;
}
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

/** The system wide default rule (product null, scope default) or null. */
export async function systemDefaultRule(): Promise<CreditRule | null> {
  const page = await creditRulesService.list({
    scope: "default",
    product_uuid: ALL_PRODUCTS,
    limit: 1,
    offset: 0,
  });
  return page.items.find((r) => r.product === null) ?? null;
}

export const creditRulesKeys = {
  all: ["credit-rules"] as const,
  list: (params: ServerListQuery) => ["credit-rules", "list", params] as const,
  defaults: (productUuids: readonly string[]) =>
    ["credit-rules", "defaults", [...productUuids].sort()] as const,
  system: ["credit-rules", "system"] as const,
  products: ["credit-rules", "products"] as const,
  bodyTypes: ["credit-rules", "body-types"] as const,
  settings: ["credit-rules", "settings"] as const,
};
