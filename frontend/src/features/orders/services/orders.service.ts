import type { ServerListQuery } from "@/components/entity";
import type { components } from "@/generated/api";
import {
  platformDownloadFile,
  platformFormRequest,
} from "@/lib/api/platform-form-request";
import { platformRequest } from "@/lib/api/platform-request";

type Schemas = components["schemas"];

export type Order = Schemas["Order"];
export type OrderStatus = Schemas["OrderStatus"];
export type OrderItem = Schemas["OrderItem"];
export type OrderHistoryEntry = Schemas["OrderHistoryEntry"];
export type OrderItemInput = Schemas["OrderItemInput"];
export type OrderCreateInput = Schemas["OrderCreateInput"];
export type OrderSupplementInput = Schemas["OrderSupplementInput"];
export type OrderLink = Schemas["OrderLink"];
export type OrderDiscrepancy = Schemas["OrderDiscrepancy"];
export type OrderDiscrepancyInput = Schemas["OrderDiscrepancyInput"];
export type OrderUnitAssignInput = Schemas["OrderUnitAssignInput"];
export type OrderRateSnapshot = Schemas["OrderRateSnapshot"];
export type OrderSuggestions = Schemas["OrderSuggestions"];
export type OrderSuggestion = Schemas["OrderSuggestion"];
export type OrderCutPreview = Schemas["OrderCutPreview"];
export type OrderPickLocation = Schemas["OrderPickLocation"];
export type OrderPickList = Schemas["OrderPickList"];
export type OrderPickRow = Schemas["OrderPickRow"];
export type OrderPickLine = Schemas["OrderPickLine"];
export type DeliveryMethod = Schemas["DeliveryMethod"];
export type OrderImport = Schemas["OrderImport"];
export type OrderImportRow = Schemas["OrderImportRow"];
export type DeliveryMethodInput = Schemas["DeliveryMethodInput"];
export type OrderInvoice = Schemas["OrderInvoice"];
export type OrderInvoiceInput = Schemas["OrderInvoiceInput"];
export type OrderInvoiceStatus = Schemas["OrderInvoiceStatus"];
export type OrderDocumentKind = "shipping" | "receipt";
export type OrderQuote = Schemas["OrderQuote"];
export type OrderQuoteItem = Schemas["OrderQuoteItem"];
export type BuyerDiscount = Schemas["BuyerDiscount"];
export type BuyerDiscountInput = Schemas["BuyerDiscountInput"];

/** Shipping info sent with the ship transition (TEC-768). */
export type OrderShippingInput = {
  delivery_method_uuid?: string;
  tracking_no?: string;
  /** TEC-1228: printed on the shipping note. */
  package_count?: number;
  desi?: number;
  weight_kg?: number;
};

export type OrderPriority = Schemas["OrderPriority"];
export type OrderScheduleInput = Schemas["OrderScheduleInput"];

/** Side of the active organization in the list: sales or purchases. */
export type OrderSide = "seller" | "buyer";

/**
 * GET /v1/orders params (TEC-170, TEC-373): `side` plus the list contract
 * (`sort` order_no/status/total/created_at, `q`, CSV `status`,
 * `seller_org_uuid` / `buyer_org_uuid`, `total_min` / `total_max`,
 * `created_from` / `created_to`).
 */
export type OrderListQuery = ServerListQuery & { side: OrderSide };

/** POST /v1/orders/export (TEC-373): csv, xlsx or pdf of the list. */
export const ORDERS_EXPORT_PATH = "/v1/orders/export";

/** An organization in the caller's organizations.read scope. */
export type ScopeOrganization = { uuid: string; name: string };

export type Page<T> = {
  items: T[];
  total: number;
  limit: number;
  offset: number;
};

const enc = encodeURIComponent;

/**
 * Orders API (TEC-165..169) through the BFF with the active organization.
 * Writes go through platformRequest, so a STEP_UP_REQUIRED answer opens the
 * step-up dialog and retries (withStepUpRetry).
 */
export const ordersService = {
  list(params: OrderListQuery) {
    return platformRequest<Page<Order>>("GET", "/v1/orders", {
      query: params,
    });
  },
  get(uuid: string) {
    return platformRequest<Order>("GET", `/v1/orders/${enc(uuid)}`);
  },
  /** Party filter options: organizations in the organizations.read scope. */
  async listOrganizations(): Promise<ScopeOrganization[]> {
    const data = await platformRequest<{ items: ScopeOrganization[] }>(
      "GET",
      "/v1/tenant/organizations",
      { query: { limit: 100 } },
    );
    return (data.items ?? []).map((o) => ({ uuid: o.uuid, name: o.name }));
  },
  /**
   * TEC-1024: dealers the center may order for — active dealers directly
   * under the active organization (centerUuid), searched by name / code.
   */
  async listChildDealers(
    centerUuid: string,
    q: string,
  ): Promise<ScopeOrganization[]> {
    const data = await platformRequest<{
      items: (ScopeOrganization & {
        status?: string;
        parent?: { uuid: string } | null;
      })[];
    }>("GET", "/v1/tenant/organizations", {
      // TEC-1062: only the order form lists the pending pool recipients.
      query: {
        type: "dealer",
        limit: 200,
        include_pending: "true",
        ...(q ? { q } : {}),
      },
    });
    return (
      (data.items ?? [])
        // TEC-1062: "pending" are the waiting pool / retail recipients.
        .filter(
          (o) =>
            o.parent?.uuid === centerUuid &&
            (o.status === "active" || o.status === "pending"),
        )
        .map((o) => ({ uuid: o.uuid, name: o.name }))
    );
  },
  /**
   * TEC-1336: buyers the center may order for — its dealers (as
   * listChildDealers) and the active distributors directly under it.
   */
  async listCenterOrderBuyers(
    centerUuid: string,
    q: string,
  ): Promise<(ScopeOrganization & { type: "dealer" | "distributor" })[]> {
    const [dealers, distributors] = await Promise.all([
      this.listChildDealers(centerUuid, q),
      platformRequest<{
        items: (ScopeOrganization & {
          status?: string;
          parent?: { uuid: string } | null;
        })[];
      }>("GET", "/v1/tenant/organizations", {
        query: { type: "distributor", limit: 200, ...(q ? { q } : {}) },
      }),
    ]);
    return [
      ...(distributors.items ?? [])
        .filter((o) => o.parent?.uuid === centerUuid && o.status === "active")
        .map((o) => ({
          uuid: o.uuid,
          name: o.name,
          type: "distributor" as const,
        })),
      ...dealers.map((o) => ({ ...o, type: "dealer" as const })),
    ];
  },
  create(body: OrderCreateInput) {
    return platformRequest<Order>("POST", "/v1/orders", { body });
  },
  /**
   * TEC-1222: a supplementary order of a shipped or delivered order;
   * seller, buyer and warehouse come from the main order.
   */
  createSupplement(parentUuid: string, body: OrderSupplementInput) {
    return platformRequest<Order>(
      "POST",
      `/v1/orders/${enc(parentUuid)}/supplements`,
      { body },
    );
  },
  /**
   * TEC-1064: price preview of a new order — list price, the dealer's
   * default discount and the current rate to TRY (nothing is written).
   */
  quote(body: Schemas["OrderQuoteInput"]) {
    return platformRequest<OrderQuote>("POST", "/v1/orders/quote", { body });
  },
  /** TEC-1064: discounts agreed with an organization under the caller. */
  getDiscount(orgUuid: string) {
    return platformRequest<BuyerDiscount>(
      "GET",
      `/v1/tenant/pricing/discounts/${enc(orgUuid)}`,
    );
  },
  setDiscount(orgUuid: string, body: BuyerDiscountInput) {
    return platformRequest<BuyerDiscount>(
      "PUT",
      `/v1/tenant/pricing/discounts/${enc(orgUuid)}`,
      { body },
    );
  },
  /**
   * TEC-1064: organizations directly under the active one (parentUuid) —
   * the buyers a discount can be agreed with — searched by name / code.
   */
  async listChildBuyers(
    parentUuid: string,
    q: string,
  ): Promise<ScopeOrganization[]> {
    const data = await platformRequest<{
      items: (ScopeOrganization & {
        type?: string;
        parent?: { uuid: string } | null;
      })[];
    }>("GET", "/v1/tenant/organizations", {
      query: { limit: 200, ...(q ? { q } : {}) },
    });
    return (data.items ?? [])
      .filter(
        (o) =>
          o.parent?.uuid === parentUuid &&
          (o.type === "dealer" || o.type === "distributor"),
      )
      .map((o) => ({ uuid: o.uuid, name: o.name }));
  },
  /**
   * TEC-1058: the plotter mark of one line (also after shipping). TEC-1221:
   * plotterCredits sets the line's usage credits (0 clears, absent keeps).
   */
  setPlotterCut(
    uuid: string,
    itemUuid: string,
    plotterCut: boolean,
    plotterCredits?: number,
  ) {
    return platformRequest<Order>(
      "PATCH",
      `/v1/orders/${enc(uuid)}/items/${enc(itemUuid)}`,
      {
        body: {
          plotter_cut: plotterCut,
          ...(plotterCredits !== undefined
            ? { plotter_credits: plotterCredits }
            : {}),
        },
      },
    );
  },
  replaceItems(uuid: string, items: OrderItemInput[]) {
    return platformRequest<Order>("PUT", `/v1/orders/${enc(uuid)}/items`, {
      body: { items },
    });
  },
  transition(
    uuid: string,
    status: OrderStatus,
    reason?: string,
    shipping?: OrderShippingInput,
    discrepancies?: OrderDiscrepancyInput[],
  ) {
    return platformRequest<Order>(
      "POST",
      `/v1/orders/${enc(uuid)}/transitions`,
      {
        body: {
          status,
          ...(reason ? { reason } : {}),
          ...shipping,
          ...(discrepancies?.length ? { discrepancies } : {}),
        },
      },
    );
  },
  /**
   * TEC-1227: ship the picked part of a preparing order; the rest becomes
   * a backorder and the order moves to ready.
   */
  partialShip(uuid: string, reason?: string) {
    return platformRequest<Order>(
      "POST",
      `/v1/orders/${enc(uuid)}/partial-ship`,
      { body: reason ? { reason } : {} },
    );
  },
  /** TEC-1227: close a receipt record (delivered, returned or closed). */
  resolveDiscrepancy(uuid: string, discrepancy: string, resolution: string) {
    return platformRequest<Order>(
      "POST",
      `/v1/orders/${enc(uuid)}/discrepancies/${enc(discrepancy)}/resolve`,
      { body: { resolution } },
    );
  },
  addDiscrepancyPhoto(uuid: string, discrepancy: string, file: File) {
    const form = new FormData();
    form.append("file", file);
    return platformFormRequest<Order>(
      "POST",
      `/v1/orders/${enc(uuid)}/discrepancies/${enc(discrepancy)}/photos`,
      form,
    );
  },
  downloadDiscrepancyPhoto(uuid: string, discrepancy: string, index: number) {
    return platformDownloadFile(
      `/v1/orders/${enc(uuid)}/discrepancies/${enc(discrepancy)}/photos/${index}`,
    );
  },
  /** TEC-1228: priority and due date. */
  setSchedule(uuid: string, body: OrderScheduleInput) {
    return platformRequest<Order>("PUT", `/v1/orders/${enc(uuid)}/schedule`, {
      body,
    });
  },
  /** TEC-1228: take the warehouse job (takeover: a manager takes it over). */
  claim(uuid: string, takeover = false) {
    return platformRequest<Order>("POST", `/v1/orders/${enc(uuid)}/claim`, {
      body: { takeover },
    });
  },
  releaseClaim(uuid: string) {
    return platformRequest<Order>("DELETE", `/v1/orders/${enc(uuid)}/claim`);
  },
  assignUnit(uuid: string, item: string, body: OrderUnitAssignInput) {
    return platformRequest<Order>(
      "POST",
      `/v1/orders/${enc(uuid)}/items/${enc(item)}/units`,
      { body },
    );
  },
  /**
   * TEC-1241: what assigning the scanned roll or closed box to a meter
   * line does (box opening, cut, remainder, remnant, credits); read only.
   */
  cutPreview(uuid: string, item: string, barcode: string, meters?: string) {
    return platformRequest<OrderCutPreview>(
      "GET",
      `/v1/orders/${enc(uuid)}/items/${enc(item)}/cut-preview`,
      { query: { barcode, ...(meters ? { meters } : {}) } },
    );
  },
  /** TEC-1030: the seller's accounting records an external invoice. */
  markInvoiced(uuid: string, body: OrderInvoiceInput) {
    return platformRequest<Order>("POST", `/v1/orders/${enc(uuid)}/invoices`, {
      body,
    });
  },
  deleteInvoice(uuid: string, invoice: string) {
    return platformRequest<Order>(
      "DELETE",
      `/v1/orders/${enc(uuid)}/invoices/${enc(invoice)}`,
    );
  },
  unassignUnit(uuid: string, item: string, unit: string) {
    return platformRequest<Order>(
      "DELETE",
      `/v1/orders/${enc(uuid)}/items/${enc(item)}/units/${enc(unit)}`,
    );
  },
  /** TEC-768: units proposed for the rest of a preparing line. */
  suggest(uuid: string, item: string, includeUnlocated: boolean) {
    return platformRequest<OrderSuggestions>(
      "GET",
      `/v1/orders/${enc(uuid)}/items/${enc(item)}/suggestions`,
      { query: includeUnlocated ? { include_unlocated: "true" } : {} },
    );
  },
  /** Assigns the confirmed suggestions in one transaction. */
  applySuggestions(uuid: string, item: string, rows: OrderSuggestion[]) {
    const units = rows.map((s) => ({
      unit_uuid: s.unit_uuid,
      ...(s.meters ? { meters: s.meters } : {}),
      ...(s.quantity != null && !s.meters ? { quantity: s.quantity } : {}),
      // TEC-1241: a proposed closed box is opened on apply.
      ...(s.open_box ? { open_box: true } : {}),
    }));
    return platformRequest<Order>(
      "POST",
      `/v1/orders/${enc(uuid)}/items/${enc(item)}/suggestions/apply`,
      { body: { units } },
    );
  },
  async pickLocations(uuid: string, item: string) {
    const data = await platformRequest<{ items: OrderPickLocation[] }>(
      "GET",
      `/v1/orders/${enc(uuid)}/items/${enc(item)}/pick-locations`,
    );
    return data.items ?? [];
  },
  pickList(uuid: string) {
    return platformRequest<OrderPickList>(
      "GET",
      `/v1/orders/${enc(uuid)}/pick-list`,
    );
  },
  regenerateShippingDocument(uuid: string) {
    return platformRequest<Order>(
      "POST",
      `/v1/orders/${enc(uuid)}/shipping-document`,
    );
  },
  downloadOrderSlip(uuid: string, lang: string, tz: string) {
    const query = new URLSearchParams({ lang, tz });
    return platformDownloadFile(
      `/v1/orders/${enc(uuid)}/order-slip.pdf?${query}`,
    );
  },
  downloadDocument(uuid: string, kind: OrderDocumentKind) {
    return platformDownloadFile(`/v1/orders/${enc(uuid)}/documents/${kind}`);
  },
  /** Excel order import (center / distributor): the filled template. */
  downloadImportTemplate() {
    return platformDownloadFile("/v1/orders/import-template");
  },
  /** Preview (apply false: run and rolled back) or apply the file. */
  importOrders(file: File, apply: boolean) {
    const form = new FormData();
    form.append("file", file);
    if (apply) form.append("apply", "true");
    return platformFormRequest<OrderImport>("POST", "/v1/orders/import", form);
  },
  attachReceipt(uuid: string, file: File) {
    const form = new FormData();
    form.append("file", file);
    return platformFormRequest<Order>(
      "POST",
      `/v1/orders/${enc(uuid)}/receipt-document`,
      form,
    );
  },
};

/** TEC-768: delivery method catalog of the active organization. */
export const deliveryMethodsService = {
  list(params: ServerListQuery) {
    return platformRequest<Page<DeliveryMethod>>(
      "GET",
      "/v1/delivery-methods",
      { query: params },
    );
  },
  /** Active methods for the ship dialog (catalog order). */
  async listActive(): Promise<DeliveryMethod[]> {
    const data = await platformRequest<Page<DeliveryMethod>>(
      "GET",
      "/v1/delivery-methods",
      { query: { active: "true", sort: "sort_order", limit: 100 } },
    );
    return data.items ?? [];
  },
  create(body: DeliveryMethodInput) {
    return platformRequest<DeliveryMethod>("POST", "/v1/delivery-methods", {
      body,
    });
  },
  update(uuid: string, body: DeliveryMethodInput) {
    return platformRequest<DeliveryMethod>(
      "PUT",
      `/v1/delivery-methods/${enc(uuid)}`,
      { body },
    );
  },
  remove(uuid: string) {
    return platformRequest<void>("DELETE", `/v1/delivery-methods/${enc(uuid)}`);
  },
};

export const orderKeys = {
  all: ["orders"] as const,
  list: (params: OrderListQuery) => ["orders", "list", params] as const,
  detail: (uuid: string) => ["orders", "detail", uuid] as const,
  organizations: ["orders", "organizations"] as const,
  centerOrderBuyers: (center: string, q: string) =>
    ["orders", "center-order-buyers", center, q] as const,
  childDealers: (center: string, q: string) =>
    ["orders", "child-dealers", center, q] as const,
  products: (q: string) => ["orders", "products", q] as const,
  price: (uuid: string) => ["orders", "price", uuid] as const,
  quote: (buyer: string, products: string[]) =>
    ["orders", "quote", buyer, products] as const,
  discount: (org: string) => ["orders", "discount", org] as const,
  childBuyers: (parent: string, q: string) =>
    ["orders", "child-buyers", parent, q] as const,
  suggestions: (uuid: string, item: string, unlocated: boolean) =>
    ["orders", "suggestions", uuid, item, unlocated] as const,
  cutPreview: (uuid: string, item: string, barcode: string, meters: string) =>
    ["orders", "cut-preview", uuid, item, barcode, meters] as const,
  pickLocations: (uuid: string, item: string) =>
    ["orders", "pick-locations", uuid, item] as const,
  pickList: (uuid: string) => ["orders", "pick-list", uuid] as const,
  deliveryMethods: (params: ServerListQuery) =>
    ["orders", "delivery-methods", params] as const,
  activeDeliveryMethods: ["orders", "delivery-methods", "active"] as const,
};
