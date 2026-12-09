import type { ServerListQuery } from "@/components/entity";
import type { components } from "@/generated/api";
import { platformDownloadFile } from "@/lib/api/platform-form-request";
import { platformRequest } from "@/lib/api/platform-request";

type Schemas = components["schemas"];

export type StockUnitRow = Schemas["StockUnitRow"];
export type StockUnitStatus = Schemas["StockUnitStatus"];
/** TEC-1066: in-stock totals of one warehouse (counts only, no prices). */
export type StockWarehouseSummary = Schemas["StockWarehouseSummary"];
export type StockProduct = Schemas["StockProduct"];

/**
 * GET /v1/stock/organizations/{uuid}/units params (TEC-216, TEC-373): the
 * list contract (`sort` product/barcode/status/quantity/meters/updated_at,
 * `q`, CSV `status` / `location_uuid`, `product_uuid`, `barcode` with
 * `barcode_match=exact|prefix`, `updated_from` / `updated_to`).
 */
export type StockUnitListQuery = ServerListQuery;

/**
 * GET /v1/stock/organizations/{uuid}/products filters; the TEC-763 table
 * passes its list state (`sort` product/sku/category/quantity/meters/
 * updated_at, `q`, `status`).
 */
export type StockProductListQuery =
  | {
      q?: string;
      product_uuid?: string;
      status?: "in_stock" | "out_of_stock";
      limit: number;
      offset: number;
    }
  | ServerListQuery;

export type Page<T> = {
  items: T[];
  total: number;
  limit: number;
  offset: number;
};

/** At most this many labels in one units.pdf request (backend cap). */
export const MAX_UNIT_LABELS = 1000;

/** POST .../units/export of an organization (TEC-373): csv, xlsx or pdf. */
export function stockUnitsExportPath(orgUuid: string): string {
  return `/v1/stock/organizations/${encodeURIComponent(orgUuid)}/units/export`;
}

/**
 * POST /v1/stock/organizations/{uuid}/products/export (TEC-761): the
 * product stock (organization_product_stocks) of the organization.
 */
export function stockProductsExportPath(orgUuid: string): string {
  return `/v1/stock/organizations/${encodeURIComponent(orgUuid)}/products/export`;
}

/**
 * GET /v1/stock/labels/units.pdf with one `barcode` per unit (TEC-373:
 * labels for the selected units).
 */
export function unitLabelsPath(barcodes: readonly string[]): string {
  const query = barcodes
    .slice(0, MAX_UNIT_LABELS)
    .map((b) => `barcode=${encodeURIComponent(b)}`)
    .join("&");
  return `/v1/stock/labels/units.pdf?${query}`;
}

/** A dealer the viewer may pick (distributor subtree, K4). */
export type StockDealerOption = { uuid: string; name: string };

const enc = encodeURIComponent;

/**
 * Dealer "My stock" reads (TEC-224, K12): the units and the product
 * projection of one organization. A distributor passes a dealer of its
 * subtree (stock.read at scope subtree, TEC-216) and reads it as is.
 */
export const stockService = {
  /**
   * POST /v1/stock/labels/units/mark-printed (TEC-1224): after the user
   * confirms the sheet was printed, reserved units become printed. The
   * GET units.pdf no longer changes state. Sent in MAX_UNIT_LABELS chunks.
   */
  async markUnitsPrinted(barcodes: readonly string[]): Promise<number> {
    let marked = 0;
    for (let i = 0; i < barcodes.length; i += MAX_UNIT_LABELS) {
      const res = await platformRequest<{ marked: number }>(
        "POST",
        "/v1/stock/labels/units/mark-printed",
        { body: { barcodes: barcodes.slice(i, i + MAX_UNIT_LABELS) } },
      );
      marked += res.marked;
    }
    return marked;
  },
  /** GET /v1/stock/warehouse-summary (TEC-1066): totals per warehouse. */
  warehouseSummary() {
    return platformRequest<{ items: StockWarehouseSummary[] }>(
      "GET",
      "/v1/stock/warehouse-summary",
    );
  },
  listUnits(orgUuid: string, params: StockUnitListQuery) {
    return platformRequest<Page<StockUnitRow>>(
      "GET",
      `/v1/stock/organizations/${enc(orgUuid)}/units`,
      { query: params },
    );
  },
  /**
   * TEC-1078: the split family of a barcode (the roll and every part cut
   * from it, wherever it is now) — `family=<barcode>` on the unit list.
   */
  listFamily(orgUuid: string, barcode: string) {
    return platformRequest<Page<StockUnitRow>>(
      "GET",
      `/v1/stock/organizations/${enc(orgUuid)}/units`,
      { query: { family: barcode, limit: 100, offset: 0 } },
    );
  },
  listProducts(orgUuid: string, params: StockProductListQuery) {
    return platformRequest<Page<StockProduct>>(
      "GET",
      `/v1/stock/organizations/${enc(orgUuid)}/products`,
      { query: params },
    );
  },
  /**
   * Product stock of one bin (TEC-764 location panel): the
   * bin_product_stocks projection, same list contract as listProducts.
   */
  listLocationProducts(locationUuid: string, params: StockProductListQuery) {
    return platformRequest<Page<StockProduct>>(
      "GET",
      `/v1/stock/locations/${enc(locationUuid)}/products`,
      { query: params },
    );
  },
  /** Label sheet PDF of the given unit barcodes. */
  unitLabels(barcodes: readonly string[]) {
    return platformDownloadFile(unitLabelsPath(barcodes));
  },
  /** Dealers in the organizations.read scope (a distributor's subtree). */
  async listDealers(
    q = "",
    types: readonly ("dealer" | "distributor")[] = ["dealer"],
  ): Promise<StockDealerOption[]> {
    const query = q.trim();
    const pages = await Promise.all(
      types.map((type) =>
        platformRequest<{ items: StockDealerOption[] }>(
          "GET",
          "/v1/tenant/organizations",
          // The list endpoint caps `limit` at 100 (apiquery).
          { query: { type, limit: 100, ...(query ? { q: query } : {}) } },
        ),
      ),
    );
    return pages
      .flatMap((data) => data.items ?? [])
      .map((o) => ({ uuid: o.uuid, name: o.name }))
      .sort((a, b) => a.name.localeCompare(b.name, "tr"));
  },
};

export const stockKeys = {
  all: ["stock"] as const,
  units: (orgUuid: string, params: StockUnitListQuery) =>
    ["stock", "units", orgUuid, params] as const,
  products: (orgUuid: string, params: StockProductListQuery) =>
    ["stock", "products", orgUuid, params] as const,
  locationProducts: (locationUuid: string, params: StockProductListQuery) =>
    ["stock", "location-products", locationUuid, params] as const,
  family: (orgUuid: string, barcode: string) =>
    ["stock", "family", orgUuid, barcode] as const,
  dealers: ["stock", "dealers"] as const,
  warehouseSummary: ["stock", "warehouse-summary"] as const,
};
