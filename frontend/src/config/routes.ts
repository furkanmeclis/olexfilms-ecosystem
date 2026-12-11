export const routes = {
  public: {
    root: "/",
    health: "/health",
    share: {
      slug: (slug: string) => `/share/${slug}`,
      signed: (token: string) => `/share/s/${token}`,
    },
    /** TEC-247: landing warranty lookup target (TEC-189 public page). */
    warranty: (no: string) => `/warranty/${encodeURIComponent(no)}`,
    /** TEC-250: public dealer showcase. */
    dealer: (code: string) => `/bayi/${encodeURIComponent(code)}`,
    /** TEC-320: public read-only quote (TEC-315 token link). */
    quote: (token: string) => `/teklif/${encodeURIComponent(token)}`,
    /** TEC-320: public dealer application form (TEC-317). */
    dealerApplication: "/bayi-basvuru",
  },
  tenant: {
    home: (slug: string) => `/t/${slug}`,
    login: (slug: string) => `/t/${slug}/login`,
    profile: {
      root: (slug: string) => `/t/${slug}/profile`,
      password: (slug: string) => `/t/${slug}/profile/password`,
      preferences: (slug: string) => `/t/${slug}/profile/preferences`,
    },
    /** TEC-391: AI usage report of the organization (ai.usage.read). */
    aiUsage: (slug: string) => `/t/${slug}/settings/ai-usage`,
    exports: {
      root: (slug: string) => `/t/${slug}/settings/exports`,
      detail: (slug: string, uuid: string) =>
        `/t/${slug}/settings/exports/${uuid}`,
    },
    imports: {
      root: (slug: string) => `/t/${slug}/settings/imports`,
      detail: (slug: string, uuid: string) =>
        `/t/${slug}/settings/imports/${uuid}`,
    },
    /** TEC-771: settings area (sub-navigation in config/settings-nav.ts). */
    settings: {
      root: (slug: string) => `/t/${slug}/settings`,
      exportDefaults: (slug: string) => `/t/${slug}/settings/export-defaults`,
      /** Phone-first account opening: staff and a dealer with its owner. */
      team: (slug: string) => `/t/${slug}/settings/team`,
      teamNew: (slug: string) => `/t/${slug}/settings/team/new`,
      dealerNew: (slug: string) => `/t/${slug}/settings/dealers/new`,
      /** TEC-1062: the center's waiting pool of order recipients. */
      dealerPool: (slug: string) => `/t/${slug}/settings/dealers/pool`,
      /** TEC-1064: discounts agreed with the organizations under it. */
      dealerDiscounts: (slug: string) => `/t/${slug}/settings/dealer-discounts`,
    },
    features: {
      root: (slug: string) => `/t/${slug}/settings/modules`,
    },
    showcase: {
      root: (slug: string) => `/t/${slug}/settings/showcase`,
    },
    /** TEC-500: distributor photo standard overrides. */
    photoStandard: {
      root: (slug: string) => `/t/${slug}/settings/photo-standard`,
    },
    /**
     * TEC-1033: the center's brand catalogs (same screens as the platform
     * settings, opened in the center's organization context).
     */
    centerCatalogs: {
      certificateTypes: (slug: string) =>
        `/t/${slug}/settings/certificate-types`,
      photoAngles: (slug: string) => `/t/${slug}/settings/photo-angles`,
      reviewQuestions: (slug: string) => `/t/${slug}/settings/review-questions`,
      contractTemplates: (slug: string) =>
        `/t/${slug}/settings/contract-templates`,
      contractTemplateEdit: (slug: string, uuid: string) =>
        `/t/${slug}/settings/contract-templates/${uuid}`,
      partConsumptionExpectations: (slug: string) =>
        `/t/${slug}/settings/part-consumption-expectations`,
      /** Kredi tanımları (per part credit rules of the products). */
      creditRules: (slug: string) => `/t/${slug}/settings/credit-rules`,
    },
    /** TEC-147. Search hits link `/catalog/products/{uuid}` (TEC-145). */
    catalog: {
      products: (slug: string) => `/t/${slug}/catalog/products`,
      productCreate: (slug: string) => `/t/${slug}/catalog/products/new`,
      product: (slug: string, uuid: string) =>
        `/t/${slug}/catalog/products/${uuid}`,
      productEdit: (slug: string, uuid: string) =>
        `/t/${slug}/catalog/products/${uuid}/edit`,
      categories: (slug: string) => `/t/${slug}/catalog/categories`,
      /** TEC-507: center recommended prices (publish + history). */
      recommendedPrices: (slug: string) =>
        `/t/${slug}/catalog/recommended-prices`,
      /** TEC-507: price discipline report (center, distributor). */
      priceDiscipline: (slug: string) => `/t/${slug}/catalog/price-discipline`,
      services: (slug: string) => `/t/${slug}/service-catalog`,
    },
    /** TEC-311 service subscriptions and the center cancellation queue. */
    serviceSubscriptions: {
      list: (slug: string) => `/t/${slug}/service-subscriptions`,
      detail: (slug: string, uuid: string) =>
        `/t/${slug}/service-subscriptions/${uuid}`,
      cancelRequests: (slug: string) =>
        `/t/${slug}/service-subscriptions/cancel-requests`,
    },
    /** TEC-477: fleets (list, card, bulk service plans). */
    fleets: {
      list: (slug: string) => `/t/${slug}/fleets`,
      detail: (slug: string, uuid: string, tab?: string) =>
        `/t/${slug}/fleets/${uuid}${tab ? `?tab=${tab}` : ""}`,
      newPlan: (slug: string, uuid: string, vehicles?: string[]) =>
        `/t/${slug}/fleets/${uuid}/plans/new${
          vehicles?.length ? `?vehicles=${vehicles.join(",")}` : ""
        }`,
      plan: (slug: string, uuid: string, plan: string) =>
        `/t/${slug}/fleets/${uuid}/plans/${plan}`,
    },
    /** TEC-482: staff certificates and center / distributor approvals. */
    certificates: {
      list: (slug: string) => `/t/${slug}/certificates`,
      verification: (slug: string) => `/t/${slug}/certificates/verification`,
      approvals: (slug: string) => `/t/${slug}/certificates/approvals`,
    },
    /** TEC-349 staff cards and payments, own-book reports. */
    staff: {
      list: (slug: string) => `/t/${slug}/staff`,
      detail: (slug: string, uuid: string) => `/t/${slug}/staff/${uuid}`,
    },
    /** TEC-1218: staff user (member) detail with what the user did. */
    users: {
      detail: (slug: string, uuid: string, tab?: string) =>
        `/t/${slug}/users/${uuid}${tab ? `?tab=${tab}` : ""}`,
    },
    /** TEC-1218: contract detail (subject record linked). */
    contracts: {
      detail: (slug: string, uuid: string) => `/t/${slug}/contracts/${uuid}`,
    },
    accountingReports: (slug: string) => `/t/${slug}/accounting/reports`,
    /** TEC-176 accounting; statement and disputes: TEC-195. */
    accounting: {
      root: (slug: string) => `/t/${slug}/accounting`,
      accounts: (slug: string) => `/t/${slug}/accounting/accounts`,
      cari: (slug: string) => `/t/${slug}/accounting/cari`,
      cariDetail: (slug: string, uuid: string) =>
        `/t/${slug}/accounting/cari/${uuid}`,
      entries: (slug: string) => `/t/${slug}/accounting/entries`,
      /** TEC-1218: one ledger entry with its source record. */
      entryDetail: (slug: string, uuid: string) =>
        `/t/${slug}/accounting/entries/${uuid}`,
      statement: (slug: string, uuid: string) =>
        `/t/${slug}/accounting/cari/${uuid}/statement`,
      disputes: (slug: string) => `/t/${slug}/accounting/disputes`,
      disputeDetail: (slug: string, uuid: string) =>
        `/t/${slug}/accounting/disputes/${uuid}`,
      /** TEC-1070: accounting queue (orders to invoice, returns). */
      queue: (slug: string) => `/t/${slug}/accounting/queue`,
    },
    /** TEC-348 dealer sale prices, quick sale, suppliers, purchases. */
    dealerSales: {
      prices: (slug: string) => `/t/${slug}/dealer-sales/prices`,
      quickSale: (slug: string) => `/t/${slug}/dealer-sales/quick-sale`,
      suppliers: (slug: string) => `/t/${slug}/dealer-sales/suppliers`,
      purchases: (slug: string) => `/t/${slug}/dealer-sales/purchases`,
    },
    /** TEC-181 service wizard, TEC-183 list and detail. */
    services: {
      list: (slug: string) => `/t/${slug}/services`,
      detail: (slug: string, uuid: string) => `/t/${slug}/services/${uuid}`,
      create: (slug: string) => `/t/${slug}/services/new`,
      wizard: (slug: string, uuid: string) =>
        `/t/${slug}/services/${uuid}/wizard`,
    },
    /** TEC-170 orders: list, new draft, detail, draft edit. */
    /** TEC-1066: dealers in the organizations.read scope (read only). */
    dealers: {
      list: (slug: string) => `/t/${slug}/dealers`,
    },
    /** TEC-1217: organization (dealer / distributor) detail with tabs. */
    organizations: {
      detail: (slug: string, uuid: string, tab?: string) =>
        `/t/${slug}/organizations/${uuid}${tab ? `?tab=${tab}` : ""}`,
    },
    orders: {
      list: (slug: string) => `/t/${slug}/orders`,
      create: (slug: string) => `/t/${slug}/orders/new`,
      /** TEC-1222: new supplementary order of a shipped or delivered order. */
      supplement: (slug: string, parentUuid: string) =>
        `/t/${slug}/orders/new?supplement_of=${encodeURIComponent(parentUuid)}`,
      detail: (slug: string, uuid: string) => `/t/${slug}/orders/${uuid}`,
      edit: (slug: string, uuid: string) => `/t/${slug}/orders/${uuid}/edit`,
      /**
       * TEC-768: printable pick list and the delivery method catalog (the
       * catalog lives in the settings area, TEC-771).
       */
      pickList: (slug: string, uuid: string) =>
        `/t/${slug}/orders/${uuid}/pick-list`,
      deliveryMethods: (slug: string) => `/t/${slug}/settings/delivery-methods`,
    },
    /** TEC-191 warranty list and detail. */
    /** TEC-504: e-invoices of the brand center (Muhasebe > e-Fatura). */
    einvoices: {
      list: (slug: string) => `/t/${slug}/einvoices`,
      billable: (slug: string) => `/t/${slug}/einvoices/billable`,
      settings: (slug: string) => `/t/${slug}/einvoices/settings`,
      detail: (slug: string, uuid: string) => `/t/${slug}/einvoices/${uuid}`,
    },
    warranties: {
      list: (slug: string) => `/t/${slug}/warranties`,
      detail: (slug: string, uuid: string) => `/t/${slug}/warranties/${uuid}`,
    },
    /** TEC-340 warranty claim report (failure rate, dealer, parts). */
    warrantyClaims: {
      reports: (slug: string) => `/t/${slug}/warranty-claims/reports`,
      /** TEC-339 claim list and detail. */
      list: (slug: string) => `/t/${slug}/warranty-claims`,
      detail: (slug: string, uuid: string) =>
        `/t/${slug}/warranty-claims/${uuid}`,
    },
    /** TEC-197 stock transfer requests between siblings: list, new, detail. */
    transfers: {
      list: (slug: string) => `/t/${slug}/transfers`,
      create: (slug: string) => `/t/${slug}/transfers/new`,
      createReturn: (slug: string) => `/t/${slug}/transfers/returns/new`,
      /** TEC-1085: a return opened for a child, linked to an order. */
      createReturnFor: (
        slug: string,
        fromOrgUuid: string,
        orderUuid?: string,
      ) =>
        `/t/${slug}/transfers/returns/new?from=${encodeURIComponent(fromOrgUuid)}` +
        (orderUuid ? `&order=${encodeURIComponent(orderUuid)}` : ""),
      detail: (slug: string, uuid: string) => `/t/${slug}/transfers/${uuid}`,
    },
    /**
     * TEC-224 "My stock" (units on hand, consumed in services); TEC-763
     * unit history and reclassification requests.
     */
    stock: {
      root: (slug: string) => `/t/${slug}/stock`,
      /** TEC-1243: the on-hand units filtered to remnants. */
      remnants: (slug: string) => `/t/${slug}/stock?remnant=true`,
      unit: (slug: string, barcode: string) =>
        `/t/${slug}/stock/units/${encodeURIComponent(barcode)}`,
      reclassifications: (slug: string) => `/t/${slug}/stock/reclassifications`,
      reclassification: (slug: string, uuid: string) =>
        `/t/${slug}/stock/reclassifications/${uuid}`,
      /** TEC-764 stock settings: unit and location label templates. */
      labelTemplates: (slug: string) => `/t/${slug}/stock/label-templates`,
    },
    /** TEC-486: stock forecast and order suggestions add-on. */
    stockForecast: {
      list: (slug: string) => `/t/${slug}/stock-forecast`,
    },
    /** TEC-489: efficiency and waste analysis add-on. */
    efficiency: {
      root: (slug: string) => `/t/${slug}/efficiency`,
    },
    /** TEC-1212: reports center (catalog by category) and report detail. */
    reports: {
      root: (slug: string) => `/t/${slug}/reports`,
      detail: (slug: string, key: string) =>
        `/t/${slug}/reports/${encodeURIComponent(key)}`,
    },
    /** TEC-496: performance panel, ranking, region map and widgets. */
    performance: {
      root: (slug: string) => `/t/${slug}/performance`,
    },
    /** TEC-163 customers: list, new, detail (with vehicles), edit. */
    customers: {
      list: (slug: string) => `/t/${slug}/customers`,
      create: (slug: string) => `/t/${slug}/customers/new`,
      detail: (slug: string, uuid: string) => `/t/${slug}/customers/${uuid}`,
      edit: (slug: string, uuid: string) => `/t/${slug}/customers/${uuid}/edit`,
    },
    /** TEC-190 vehicle detail with the ownership transfer; TEC-372 list. */
    vehicles: {
      list: (slug: string) => `/t/${slug}/vehicles`,
      detail: (slug: string, uuid: string) => `/t/${slug}/vehicles/${uuid}`,
    },
    /** TEC-326 appointment calendar (day / week) and settings tab. */
    appointments: {
      calendar: (slug: string) => `/t/${slug}/appointments`,
      /** TEC-1218: one appointment with its customer / vehicle / service. */
      detail: (slug: string, uuid: string) => `/t/${slug}/appointments/${uuid}`,
      /** TEC-328: network occupancy (center / distributor). */
      occupancy: (slug: string) => `/t/${slug}/appointments/occupancy`,
      /** TEC-328: read-only calendar of one organization of the network. */
      organizationCalendar: (
        slug: string,
        organizationUuid: string,
        preset?: { name?: string; date?: string; view?: "day" | "week" },
      ) => {
        const qs = new URLSearchParams();
        if (preset?.name) qs.set("name", preset.name);
        if (preset?.date) qs.set("date", preset.date);
        if (preset?.view) qs.set("view", preset.view);
        const tail = qs.toString();
        return `/t/${slug}/appointments/occupancy/${encodeURIComponent(organizationUuid)}${tail ? `?${tail}` : ""}`;
      },
    },
    /** TEC-299 measurements: list, detail (part map, VIN, PDF), devices. */
    measurements: {
      list: (slug: string) => `/t/${slug}/measurements`,
      detail: (slug: string, uuid: string) => `/t/${slug}/measurements/${uuid}`,
      devices: (slug: string) => `/t/${slug}/settings/measurement-devices`,
    },
    /** TEC-221 center tasks: list, new, detail (edit, status, comments). */
    tasks: {
      list: (slug: string) => `/t/${slug}/tasks`,
      create: (slug: string) => `/t/${slug}/tasks/new`,
      detail: (slug: string, uuid: string) => `/t/${slug}/tasks/${uuid}`,
    },
    /** TEC-332 announcements: feed, composer and read report. */
    announcements: {
      list: (slug: string) => `/t/${slug}/announcements`,
      /** TEC-1218: one announcement (author linked). */
      detail: (slug: string, uuid: string) =>
        `/t/${slug}/announcements/${uuid}`,
    },
    /** TEC-408 campaigns: list, wizard, detail and approval queue. */
    campaigns: {
      list: (slug: string) => `/t/${slug}/campaigns`,
      create: (slug: string) => `/t/${slug}/campaigns/new`,
      detail: (slug: string, uuid: string) => `/t/${slug}/campaigns/${uuid}`,
      approvals: (slug: string) => `/t/${slug}/campaigns/approvals`,
    },
    /** TEC-333 document library: folders, items, language versions. */
    library: {
      list: (slug: string) => `/t/${slug}/library`,
    },
    /** TEC-390: AI assistant full page (the header opens it as a sheet). */
    assistant: (slug: string) => `/t/${slug}/assistant`,
    /** TEC-403: pending MCP / WhatsApp AI actions (Go mcp.ApprovalsPath). */
    assistantApprovals: (slug: string) => `/t/${slug}/assistant/approvals`,
    /** TEC-318 lead pipeline: list, new, detail + timeline. */
    leads: {
      list: (slug: string) => `/t/${slug}/leads`,
      create: (slug: string) => `/t/${slug}/leads/new`,
      detail: (slug: string, uuid: string) => `/t/${slug}/leads/${uuid}`,
    },
    /**
     * TEC-231 full warehouse (center and distributor, K12): location tree,
     * scan, stock entries, barcodes (center, K14). TEC-232 adds transfers,
     * counts and end of day under the same root.
     */
    warehouse: {
      root: (slug: string) => `/t/${slug}/warehouse`,
      locations: (slug: string) => `/t/${slug}/warehouse/locations`,
      /** TEC-1218: one warehouse with its stock and movements. */
      warehouseDetail: (slug: string, uuid: string) =>
        `/t/${slug}/warehouse/warehouses/${uuid}`,
      scan: (slug: string) => `/t/${slug}/warehouse/scan`,
      entries: (slug: string) => `/t/${slug}/warehouse/entries`,
      entry: (slug: string, uuid: string) =>
        `/t/${slug}/warehouse/entries/${uuid}`,
      barcodes: (slug: string) => `/t/${slug}/warehouse/barcodes`,
      // TEC-1006: every unit of a warehouse, in it or gone.
      units: (slug: string) => `/t/${slug}/warehouse/units`,
      // TEC-1008: bulk barcode operations (super_admin).
      bulk: (slug: string) => `/t/${slug}/warehouse/bulk`,
      // TEC-232 (slice 2)
      transfers: (slug: string) => `/t/${slug}/warehouse/transfers`,
      transfer: (slug: string, uuid: string) =>
        `/t/${slug}/warehouse/transfers/${uuid}`,
      counts: (slug: string) => `/t/${slug}/warehouse/counts`,
      count: (slug: string, uuid: string) =>
        `/t/${slug}/warehouse/counts/${uuid}`,
      endOfDay: (slug: string) => `/t/${slug}/warehouse/end-of-day`,
      // TEC-1229: ledger movements and min / max (critical stock).
      movements: (slug: string) => `/t/${slug}/warehouse/movements`,
      reorder: (slug: string) => `/t/${slug}/warehouse/reorder`,
      endOfDayReport: (slug: string, uuid: string) =>
        `/t/${slug}/warehouse/end-of-day/${uuid}`,
      // TEC-769: organization warehouse settings (end-of-day cutoff).
      settings: (slug: string) => `/t/${slug}/warehouse/settings`,
      // TEC-1226: stock adjustment documents and return inspection.
      adjustments: (slug: string) => `/t/${slug}/warehouse/adjustments`,
      adjustment: (slug: string, uuid: string) =>
        `/t/${slug}/warehouse/adjustments/${uuid}`,
      returns: (slug: string) => `/t/${slug}/warehouse/returns`,
    },
  },
  /** Customer / fleet portal (TEC-90): its own Auth.js instance and BFF. */
  portal: {
    home: "/portal",
    login: "/portal/login",
    forgotPassword: "/portal/forgot-password",
    /** TEC-191: the user's warranties. */
    warranties: "/portal/warranties",
    /** TEC-242 dealer finder; linked from the landing page (TEC-247). */
    dealers: "/portal/dealers",
    /** TEC-241: the user's vehicles, a vehicle and a service. */
    vehicles: "/portal/vehicles",
    vehicle: (uuid: string) => `/portal/vehicles/${encodeURIComponent(uuid)}`,
    service: (uuid: string) => `/portal/services/${encodeURIComponent(uuid)}`,
    /** TEC-245: signed contracts and notification preferences. */
    contracts: "/portal/contracts",
    preferences: "/portal/preferences",
    /** TEC-771: the customer's / fleet user's profile. */
    profile: "/portal/profile",
    /** TEC-390: AI assistant (customer realm). */
    assistant: "/portal/assistant",
    /** TEC-327: my appointments and the booking flow (optional preselection). */
    appointments: "/portal/appointments",
    /** TEC-478: read-only fleet portal. */
    fleet: {
      vehicles: "/portal/fleet/vehicles",
      vehicle: (uuid: string) =>
        `/portal/fleet/vehicles/${encodeURIComponent(uuid)}`,
      services: "/portal/fleet/services",
      warranties: "/portal/fleet/warranties",
      account: "/portal/fleet/account",
      reports: "/portal/fleet/reports",
    },
    newAppointment: (preset?: {
      dealer?: { uuid: string; name: string };
      vehicle?: string;
    }) => {
      const q = new URLSearchParams();
      if (preset?.dealer) {
        q.set("dealer", preset.dealer.uuid);
        q.set("dealer_name", preset.dealer.name);
      }
      if (preset?.vehicle) q.set("vehicle", preset.vehicle);
      const qs = q.toString();
      return `/portal/appointments/new${qs ? `?${qs}` : ""}`;
    },
  },
  guest: {
    login: "/platform/login",
    register: "/platform/register",
    forgotPassword: "/platform/forgot-password",
    resetPassword: "/platform/reset-password",
    verifyEmail: "/platform/verify-email",
  },
  cms: {
    root: "/",
    home: "/",
    profile: {
      root: "/profile",
      password: "/profile/password",
      preferences: "/profile/preferences",
    },
  },
  platform: {
    root: "/platform",
    home: "/platform",
    roles: {
      root: "/platform/settings/roles",
      create: "/platform/settings/roles/create",
      detail: (uuid: string) => `/platform/settings/roles/${uuid}`,
      edit: (uuid: string) => `/platform/settings/roles/${uuid}/edit`,
    },
    users: {
      root: "/platform/users",
      create: "/platform/users/create",
      detail: (uuid: string) => `/platform/users/${uuid}`,
      edit: (uuid: string) => `/platform/users/${uuid}/edit`,
    },
    notifications: {
      root: "/platform/notifications",
      detail: (uuid: string) => `/platform/notifications/${uuid}`,
      center: "/platform/settings/notification-templates",
    },
    imports: {
      root: "/platform/settings/imports",
      detail: (uuid: string) => `/platform/settings/imports/${uuid}`,
    },
    exports: {
      root: "/platform/settings/exports",
      detail: (uuid: string) => `/platform/settings/exports/${uuid}`,
    },
    /** TEC-771: settings area (sub-navigation in config/settings-nav.ts). */
    settings: {
      root: "/platform/settings",
      exportDefaults: "/platform/settings/export-defaults",
    },
    access: {
      root: "/platform/settings/access",
    },
    authSettings: {
      root: "/platform/settings/auth",
    },
    integrations: {
      github: "/platform/settings/integrations/github",
      google: "/platform/settings/integrations/google",
      facebook: "/platform/settings/integrations/facebook",
      apple: "/platform/settings/integrations/apple",
      whatsapp: "/platform/settings/integrations/whatsapp",
      glorian: "/platform/settings/integrations/glorian",
      /** TEC-1351: machine-to-machine integration API keys. */
      apiKeys: "/platform/settings/integrations/api-keys",
    },
    legalTexts: "/platform/settings/legal-texts",
    /** TEC-403: registered MCP (OAuth) clients. */
    mcpClients: "/platform/settings/mcp-clients",
    /** TEC-391: AI settings, organization quotas and usage (super_admin). */
    ai: {
      root: "/platform/settings/ai",
      tab: (tab: string) =>
        `/platform/settings/ai?tab=${encodeURIComponent(tab)}`,
    },
    conversations: {
      root: "/platform/conversations",
      detail: (uuid: string) =>
        `/platform/conversations?c=${encodeURIComponent(uuid)}`,
    },
    organizations: {
      root: "/platform/organizations",
      create: "/platform/organizations/create",
      detail: (uuid: string) => `/platform/organizations/${uuid}`,
      edit: (uuid: string) => `/platform/organizations/${uuid}/edit`,
    },
    documentTemplates: {
      root: "/platform/settings/document-templates",
      edit: (uuid: string) => `/platform/settings/document-templates/${uuid}`,
    },
    certificateTypes: {
      root: "/platform/settings/certificate-types",
    },
    /** TEC-500: central intake photo angles (photo standard add-on). */
    photoAngles: {
      root: "/platform/settings/photo-angles",
    },
    showcases: {
      root: "/platform/showcases",
    },
    /** 2026-12-11: super admin services list and full edit. */
    services: {
      root: "/platform/services",
      detail: (uuid: string) => `/platform/services/${uuid}`,
    },
    /** TEC-489: expected part consumption (efficiency add-on). */
    partConsumptionExpectations: {
      root: "/platform/settings/part-consumption-expectations",
    },
    /** Kredi tanımları (per part credit rules of the products). */
    creditRules: {
      root: "/platform/settings/credit-rules",
    },
    activity: {
      root: "/platform/settings/activity",
    },
    logs: {
      root: "/platform/settings/logs",
    },
    storage: {
      root: "/platform/settings/storage",
    },
    modules: {
      root: "/platform/settings/modules",
    },
    territories: {
      root: "/platform/settings/territories",
    },
    plateFormats: {
      root: "/platform/settings/plate-formats",
    },
    exchangeRates: {
      root: "/platform/settings/exchange-rates",
    },
    /** TEC-1214: brand price / order currency and the price conversion tool. */
    brandCurrency: {
      root: "/platform/settings/brands",
    },
    /** TEC-150: car brands / models (super_admin). */
    vehicleCatalog: {
      root: "/platform/settings/vehicle-catalog",
      brand: (uuid: string) => `/platform/settings/vehicle-catalog/${uuid}`,
    },
    serviceCatalog: {
      root: "/platform/settings/service-catalog",
    },
    /** TEC-290: contract template editor (Lexical, 13 languages). */
    contractTemplates: {
      root: "/platform/settings/contract-templates",
      edit: (uuid: string) => `/platform/settings/contract-templates/${uuid}`,
    },
    /** TEC-353: admin review questions (portal review form). */
    reviewQuestions: {
      root: "/platform/settings/review-questions",
    },
    /** TEC-222: system settings hub (TEC-215 key/value store + topic links). */
    systemSettings: {
      root: "/platform/settings/system",
    },
    profile: {
      root: "/platform/profile",
      password: "/platform/profile/password",
      preferences: "/platform/profile/preferences",
    },
  },
  errors: {
    unauthorized: "/unauthorized",
    forbidden: "/forbidden",
  },
} as const;

type NestedRoutes<T> = T extends string
  ? T
  : T extends (...args: never[]) => infer R
    ? R extends string
      ? R
      : never
    : T extends Record<string, unknown>
      ? NestedRoutes<T[keyof T]>
      : never;

export type AppRoute = NestedRoutes<typeof routes>;

/**
 * TEC-1217: entity kind dictionary (same as the backend `refs.Kind` and the
 * report `_link.kind`, TEC-1216).
 */
export const ENTITY_KINDS = [
  "service",
  "warranty",
  "warranty_claim",
  "customer",
  "vehicle",
  "order",
  "product",
  "stock_unit",
  "transfer",
  "organization",
  "user",
  "lead",
  "appointment",
  "task",
  "measurement",
  "contract",
  "invoice",
  "cari",
  "announcement",
  "warehouse",
  "subscription",
] as const;

export type EntityKind = (typeof ENTITY_KINDS)[number];

export function isEntityKind(value: unknown): value is EntityKind {
  return (
    typeof value === "string" &&
    (ENTITY_KINDS as readonly string[]).includes(value)
  );
}

type TenantEntityRoute = (slug: string, id: string) => string;

/**
 * Tenant detail page of every kind that has one. A kind missing here has no
 * page yet: `entityHref` returns null and `EntityLink` renders plain text.
 * `stock_unit` is addressed by its barcode, the others by uuid.
 */
const TENANT_ENTITY_ROUTES: Partial<Record<EntityKind, TenantEntityRoute>> = {
  service: routes.tenant.services.detail,
  warranty: routes.tenant.warranties.detail,
  warranty_claim: routes.tenant.warrantyClaims.detail,
  customer: routes.tenant.customers.detail,
  vehicle: routes.tenant.vehicles.detail,
  order: routes.tenant.orders.detail,
  product: routes.tenant.catalog.product,
  stock_unit: routes.tenant.stock.unit,
  transfer: routes.tenant.transfers.detail,
  organization: (slug, id) => routes.tenant.organizations.detail(slug, id),
  lead: routes.tenant.leads.detail,
  user: (slug, id) => routes.tenant.users.detail(slug, id),
  appointment: routes.tenant.appointments.detail,
  contract: routes.tenant.contracts.detail,
  announcement: routes.tenant.announcements.detail,
  warehouse: routes.tenant.warehouse.warehouseDetail,
  task: routes.tenant.tasks.detail,
  measurement: routes.tenant.measurements.detail,
  invoice: routes.tenant.einvoices.detail,
  cari: routes.tenant.accounting.cariDetail,
  subscription: routes.tenant.serviceSubscriptions.detail,
};

/** Whether the tenant shell has a detail page for the kind. */
export function hasEntityPage(kind: EntityKind): boolean {
  return Boolean(TENANT_ENTITY_ROUTES[kind]);
}

/**
 * TEC-1217: tenant detail page of a record (`null` when the kind has no page
 * or the id / slug is missing). Report links, search hits and `EntityLink`
 * all resolve through this registry.
 */
export function entityHref(
  kind: EntityKind | string | null | undefined,
  id: string | null | undefined,
  slug: string | null | undefined,
): string | null {
  if (!kind || !id || !slug || !isEntityKind(kind)) return null;
  const route = TENANT_ENTITY_ROUTES[kind];
  if (!route) return null;
  // stock.unit encodes the barcode itself.
  return route(slug, kind === "stock_unit" ? id : encodeURIComponent(id));
}
