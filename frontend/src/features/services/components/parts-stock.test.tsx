// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getService: vi.fn(),
  listStockUnits: vi.fn(),
  addItem: vi.fn(),
  quoteCredits: vi.fn(),
  removeItem: vi.fn(),
  transition: vi.fn(),
  updateService: vi.fn(),
  serviceNoAvailability: vi.fn(),
}));
const catalog = vi.hoisted(() => ({ listCategories: vi.fn() }));
const granted = vi.hoisted(() => ({ set: new Set<string>() }));
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}));

vi.mock("@/providers/locale-provider", () => ({
  useLocale: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params ? `${key} ${JSON.stringify(params)}` : key,
    format: {
      number: (v: number, o?: Intl.NumberFormatOptions) =>
        new Intl.NumberFormat("en", o).format(v),
    },
  }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
// A dealer: the wizard has no performer picker (TEC-1003).
vi.mock("@/hooks/use-active-organization", () => ({
  useActiveOrganization: () => ({ uuid: "o1", slug: "acme", type: "dealer" }),
}));
vi.mock("@/providers/permission-provider", () => ({
  usePermission: () => ({ can: (p: string) => granted.set.has(p) }),
}));
vi.mock("@/lib/toast", () => ({ appToast: toast }));
vi.mock("@/hooks/use-debounce", () => ({
  useDebounce: <T,>(value: T) => value,
}));
vi.mock(
  "@/features/services/services/service-wizard.service",
  async (orig) => ({
    ...(await orig<object>()),
    serviceWizardService: api,
  }),
);
// TEC-291: intake_contracts off, so the flow has no contract step.
vi.mock("@/features/modules/hooks/use-features", () => ({
  useFeature: () => ({ enabled: false, isLoading: false, isError: false }),
}));
vi.mock("@/features/catalog/services/catalog.service", () => ({
  catalogService: catalog,
}));

import type {
  Service,
  ServiceItem,
  ServiceStockUnit,
} from "@/features/services/services/service-wizard.service";
import { ApiError } from "@/lib/api/errors";

import { CarPartPicker } from "./car-part-picker";
import { CompleteStep } from "./complete-step";
import { PartsStep } from "./parts-step";
import { ServiceWizardPage } from "./service-wizard-page";
import { StockStep } from "./stock-step";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
// Radix checkboxes inside a form measure themselves.
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  granted.set = new Set(["services.write", "catalog.read"]);
  api.quoteCredits.mockResolvedValue(quote());
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

async function flush() {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function render(node: ReturnType<typeof createElement>) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client }, node));
  });
  await flush();
  return client;
}

async function type(el: Element | null, value: string) {
  if (!(el instanceof HTMLInputElement)) throw new Error("input not found");
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  await act(async () => {
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush();
}

async function click(el: Element | null | undefined) {
  if (!el) throw new Error("element not found");
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await flush();
}

async function key(el: Element | null, k: string) {
  if (!el) throw new Error("element not found");
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  });
  await flush();
}

async function submit(el: Element | null) {
  if (!(el instanceof HTMLFormElement)) throw new Error("form not found");
  await act(async () => {
    el.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await flush();
}

const $ = (sel: string) => container.querySelector(sel);
const $$ = (sel: string) => Array.from(container.querySelectorAll(sel));

const service = (over: Partial<Service> = {}): Service => ({
  uuid: "s1",
  item_categories: [],
  service_no: "DSAB12CD34",
  status: "draft",
  status_label: "Draft",
  organization: { uuid: "o1", name: "Bayi", type: "dealer" },
  applied_by: "Bayi",
  customer: {
    uuid: "c1",
    name: "Ayşe",
    surname: "Yılmaz",
    phone: "+905551234567",
    anonymized: false,
    company_name: null,
  },
  vehicle_uuid: "v1",
  car_brand: { uuid: "b1", name: "BMW" },
  car_model: { uuid: "m1", name: "X5" },
  model_year: 2022,
  plate: "34 ABC 123",
  plate_country: "TR",
  vin: null,
  km: null,
  package: null,
  notes: null,
  has_measurement: false,
  contract: null,
  contract_required: false,
  cancel_reason: null,
  completed_at: null,
  cancelled_at: null,
  created_at: "2026-10-01T00:00:00Z",
  updated_at: "2026-10-01T00:00:00Z",
  editable: true,
  items_editable: true,
  service_no_editable: true,
  available_transitions: ["pending", "completed"],
  is_warranty_reapply: false,
  items: [],
  ...over,
});

const quote = (over: Record<string, unknown> = {}) => ({
  credit_unit: true,
  required: 1,
  remaining: 3,
  charged: 1,
  level: "ok",
  legacy: true,
  parts: [],
  ...over,
});

const product = (
  uuid: string,
  name: string,
  unit_type: string,
  available_parts: string[],
) => ({ uuid, sku: `SKU-${uuid}`, name, unit_type, available_parts });

const rollUnit: ServiceStockUnit = {
  uuid: "u-roll",
  barcode: "R-001",
  unit_kind: "serial",
  product: product("p-roll", "PPF Roll", "roll_meter", [
    "body_kaput",
    "body_tavan",
  ]),
  quantity_on_hand: 1,
  initial_meters: "50.00",
  remaining_meters: "20.00",
};

const fixedUnit: ServiceStockUnit = {
  uuid: "u-fixed",
  barcode: "F-001",
  unit_kind: "fixed",
  product: product("p-fixed", "Cleaner", "piece", []),
  quantity_on_hand: 4,
  initial_meters: null,
  remaining_meters: null,
};

const item = (over: Partial<ServiceItem> = {}): ServiceItem => ({
  uuid: "i1",
  product: {
    uuid: "p-roll",
    sku: "SKU-p-roll",
    name: "PPF Roll",
    unit_type: "roll_meter",
  },
  barcode: "R-001",
  unit_kind: "serial",
  kind: "partial",
  quantity: null,
  meters: "12.50",
  applied_parts: ["body_kaput"],
  notes: null,
  created_at: "2026-10-01T00:00:00Z",
  correction: null,
  ...over,
});

describe("Step 2: SVG part picker", () => {
  it("toggles parts by click and keyboard, only available ones", async () => {
    const onChange = vi.fn();
    await render(
      createElement(CarPartPicker, {
        available: ["body_kaput", "window_on_cam"],
        selected: ["window_on_cam"],
        onChange,
      }),
    );
    const hood = $('path[data-part="body_kaput"]');
    expect(hood?.getAttribute("role")).toBe("checkbox");
    expect(hood?.getAttribute("aria-checked")).toBe("false");
    expect(hood?.getAttribute("aria-label")).toBe(
      "services.parts.names.body_kaput",
    );
    expect(hood?.getAttribute("tabindex")).toBe("0");
    expect(
      $('path[data-part="window_on_cam"]')?.getAttribute("aria-checked"),
    ).toBe("true");

    await click(hood);
    expect(onChange).toHaveBeenLastCalledWith(["window_on_cam", "body_kaput"]);

    await key($('path[data-part="window_on_cam"]'), " ");
    expect(onChange).toHaveBeenLastCalledWith([]);
    await key(hood, "Enter");
    expect(onChange).toHaveBeenCalledTimes(3);

    // Not in available_parts: disabled, not focusable, ignored.
    const roof = $('path[data-part="body_tavan"]');
    expect(roof?.getAttribute("aria-disabled")).toBe("true");
    expect(roof?.getAttribute("tabindex")).toBe("-1");
    await click(roof);
    expect(onChange).toHaveBeenCalledTimes(3);

    // The checkbox list mirrors the drawing.
    await click($('[data-part-check="body_kaput"]'));
    expect(onChange).toHaveBeenLastCalledWith(["window_on_cam", "body_kaput"]);
  });

  it("adds a preset to the selection (TEC-1076)", async () => {
    const onChange = vi.fn();
    await render(
      createElement(CarPartPicker, {
        available: ["body_kaput", "body_tavan", "window_on_cam"],
        selected: ["body_tavan", "window_on_cam"],
        onChange,
      }),
    );
    await click($('[data-preset="hood_only"]'));
    expect(onChange).toHaveBeenLastCalledWith([
      "body_tavan",
      "window_on_cam",
      "body_kaput",
    ]);
  });

  it("offers group presets and always shows the drawing (TEC-864, TEC-1076)", async () => {
    const onChange = vi.fn();
    const available = [
      "body_kaput",
      "body_on_tampon",
      "body_sol_on_camurluk",
      "body_sag_on_camurluk",
    ];
    await render(
      createElement(CarPartPicker, {
        available,
        selected: ["body_kaput"],
        onChange,
      }),
    );
    // Only body presets: the category has no windows.
    expect($('[data-preset-group="window"]')).toBeNull();
    expect($('[data-preset="windshield"]')).toBeNull();
    expect($('[data-preset="hood_only"]')?.getAttribute("aria-pressed")).toBe(
      "true",
    );
    // The drawing is not hidden behind a "detailed selection" toggle.
    expect($('[data-testid="car-part-drawing"]')).not.toBeNull();
    expect($('[data-testid="parts-detailed-toggle"]')).toBeNull();
    expect(
      $('path[data-part="body_kaput"]')?.getAttribute("aria-checked"),
    ).toBe("true");

    await click($('[data-preset="front_four"]'));
    expect(onChange).toHaveBeenLastCalledWith([
      "body_kaput",
      "body_on_tampon",
      "body_sol_on_camurluk",
      "body_sag_on_camurluk",
    ]);
  });

  it("combines front two windows and the windshield (revize 9.1)", async () => {
    const onChange = vi.fn();
    await render(
      createElement(CarPartPicker, {
        available: [
          "window_on_cam",
          "window_sol_on_kapi",
          "window_sag_on_kapi",
          "window_arka_cam",
        ],
        selected: ["window_sol_on_kapi", "window_sag_on_kapi"],
        onChange,
      }),
    );
    expect(
      $('[data-preset="front_two_windows"]')?.getAttribute("aria-pressed"),
    ).toBe("true");
    await click($('[data-preset="windshield"]'));
    expect(onChange).toHaveBeenLastCalledWith([
      "window_sol_on_kapi",
      "window_sag_on_kapi",
      "window_on_cam",
    ]);
  });

  it("lists the picked parts as removable chips", async () => {
    const onChange = vi.fn();
    await render(
      createElement(CarPartPicker, {
        available: ["body_kaput", "window_on_cam"],
        selected: ["body_kaput", "window_on_cam"],
        onChange,
      }),
    );
    const chips = $$("[data-selected-part]").map((c) =>
      c.getAttribute("data-selected-part"),
    );
    expect(chips).toEqual(["body_kaput", "window_on_cam"]);
    await click($('[data-selected-part="body_kaput"] button'));
    expect(onChange).toHaveBeenLastCalledWith(["window_on_cam"]);
  });

  it("takes the options from the category available_parts", async () => {
    catalog.listCategories.mockResolvedValue({
      items: [
        { uuid: "k1", name: "PPF", available_parts: ["body_kaput"] },
        { uuid: "k2", name: "Glass", available_parts: ["window_on_cam"] },
        { uuid: "k3", name: "Care", available_parts: [] },
      ],
      total: 3,
      limit: 100,
      offset: 0,
    });
    const onChange = vi.fn();
    await render(
      createElement(PartsStep, {
        service: service(),
        selected: [],
        onChange,
        onBack: vi.fn(),
        onNext: vi.fn(),
      }),
    );
    expect(catalog.listCategories).toHaveBeenCalledWith({
      active: true,
      limit: 100,
    });
    const enabled = () =>
      $$('path[role="checkbox"]:not([aria-disabled])').map((p) =>
        p.getAttribute("data-part"),
      );
    expect(enabled().sort()).toEqual(["body_kaput", "window_on_cam"]);

    await click($('[data-category="k2"]'));
    expect(enabled()).toEqual(["window_on_cam"]);
    await click($('path[data-part="window_on_cam"]'));
    expect(onChange).toHaveBeenLastCalledWith(["window_on_cam"]);
  });
});

describe("Step 4: products and stock", () => {
  function renderStock(svc: Service, parts: string[] = []) {
    const props = {
      service: svc,
      selectedParts: parts,
      onChanged: vi.fn(),
      onBack: vi.fn(),
      onNext: vi.fn(),
    };
    return render(createElement(StockStep, props)).then(() => props);
  }

  it("blocks meters above the rest of the roll and adds a cut", async () => {
    api.listStockUnits.mockResolvedValue({ items: [rollUnit, fixedUnit] });
    const saved = service({ items: [item()] });
    api.addItem.mockResolvedValue(saved);
    const props = await renderStock(service(), ["body_kaput", "window_on_cam"]);
    expect($$("[data-unit]")).toHaveLength(2);

    await click($('[data-unit="R-001"] [data-testid="pick-unit"]'));
    await type($('input[name="meters"]'), "25");
    expect($('[data-testid="meters-error"]')?.textContent).toContain(
      "services.stock.meters_errors.exceeds",
    );
    expect(
      ($('[data-testid="add-unit-submit"]') as HTMLButtonElement).disabled,
    ).toBe(true);
    await submit($('[data-testid="add-unit-form"]'));
    expect(api.addItem).not.toHaveBeenCalled();

    await type($('input[name="meters"]'), "12,5");
    expect($('[data-testid="meters-error"]')).toBeNull();
    await submit($('[data-testid="add-unit-form"]'));
    expect(api.addItem).toHaveBeenCalledWith("s1", {
      barcode: "R-001",
      product_uuid: "p-roll",
      kind: "partial",
      meters: 12.5,
      applied_parts: ["body_kaput"],
    });
    expect(props.onChanged).toHaveBeenCalledWith(saved);
  });

  it("assigns the product to some of the picked areas (TEC-1076)", async () => {
    api.listStockUnits.mockResolvedValue({ items: [rollUnit] });
    api.addItem.mockResolvedValue(service({ items: [item()] }));
    await renderStock(service(), ["body_kaput", "body_tavan", "window_on_cam"]);
    await click($('[data-testid="pick-unit"]'));
    // Only the picked parts of the product's category, all on by default.
    const checks = $$("[data-item-part]").map((c) => [
      c.getAttribute("data-item-part"),
      c.getAttribute("data-state"),
    ]);
    expect(checks).toEqual([
      ["body_kaput", "checked"],
      ["body_tavan", "checked"],
    ]);
    const form = $('[data-testid="add-unit-form"]');
    expect(
      form
        ?.querySelector('path[data-part="window_on_cam"]')
        ?.getAttribute("aria-disabled"),
    ).toBe("true");
    // The drawing toggles the product's areas too.
    await click(form?.querySelector('path[data-part="body_tavan"]'));
    expect($('[data-item-part="body_tavan"]')?.getAttribute("data-state")).toBe(
      "unchecked",
    );
    await click($('[data-testid="whole-roll"]'));
    await submit($('[data-testid="add-unit-form"]'));
    expect(api.addItem).toHaveBeenCalledWith(
      "s1",
      expect.objectContaining({ applied_parts: ["body_kaput"] }),
    );
  });

  it("moves on with the next button", async () => {
    api.listStockUnits.mockResolvedValue({ items: [] });
    const props = await renderStock(service({ items: [item()] }));
    expect($('[data-testid="complete-service"]')).toBeNull();
    await click($('[data-testid="stock-next"]'));
    expect(props.onNext).toHaveBeenCalledTimes(1);
  });

  it("adds pieces of a fixed barcode within the pieces on hand", async () => {
    api.listStockUnits.mockResolvedValue({ items: [fixedUnit] });
    api.addItem.mockResolvedValue(service());
    await renderStock(service(), ["body_kaput"]);
    await click($('[data-testid="pick-unit"]'));
    await type($('input[name="quantity"]'), "5");
    expect($('[data-testid="quantity-error"]')?.textContent).toContain(
      "services.stock.quantity_errors.exceeds",
    );
    await type($('input[name="quantity"]'), "3");
    await submit($('[data-testid="add-unit-form"]'));
    expect(api.addItem).toHaveBeenCalledWith("s1", {
      barcode: "F-001",
      product_uuid: "p-fixed",
      kind: "full",
      quantity: 3,
      applied_parts: [],
    });
  });

  it("opens a scanned barcode and shows server errors translated", async () => {
    api.listStockUnits.mockImplementation(
      (_uuid: string, params: { barcode?: string }) =>
        Promise.resolve({
          items: params.barcode === "R-001" ? [rollUnit] : [],
        }),
    );
    api.addItem.mockRejectedValue(
      new ApiError({
        status: 409,
        code: "SERVICE_UNIT_NOT_AVAILABLE",
        message: "unit not available",
      }),
    );
    await renderStock(service());
    await type($('input[name="barcode"]'), "NOPE");
    await submit($('[data-testid="scan-form"]'));
    expect($('[data-testid="scan-error"]')?.textContent).toBe(
      "services.stock.scan_not_found",
    );

    await type($('input[name="barcode"]'), "R-001");
    await submit($('[data-testid="scan-form"]'));
    expect(api.listStockUnits).toHaveBeenCalledWith("s1", {
      barcode: "R-001",
    });
    expect($('[data-testid="add-unit-form"]')?.textContent).toContain(
      "PPF Roll",
    );
    await click($('[data-testid="whole-roll"]'));
    await submit($('[data-testid="add-unit-form"]'));
    expect(api.addItem).toHaveBeenCalledWith(
      "s1",
      expect.objectContaining({ kind: "full", barcode: "R-001" }),
    );
    expect($('[data-testid="add-error"]')?.textContent).toBe(
      "services.stock.errors.SERVICE_UNIT_NOT_AVAILABLE",
    );
  });

  it("removes an item", async () => {
    api.listStockUnits.mockResolvedValue({ items: [] });
    const after = service({ items: [] });
    api.removeItem.mockResolvedValue(after);
    const props = await renderStock(service({ items: [item()] }));
    expect($$('[data-testid="service-item"]')).toHaveLength(1);
    expect($('[data-testid="service-item"]')?.textContent).toContain(
      "services.parts.names.body_kaput",
    );
    await click($('[data-testid="remove-item"]'));
    expect(api.removeItem).toHaveBeenCalledWith("s1", "i1");
    expect(props.onChanged).toHaveBeenCalledWith(after);
  });

  it("shows the credits of a piece unit and finishes the product (TEC-1221)", async () => {
    const pieceUnit: ServiceStockUnit = {
      uuid: "u-piece",
      barcode: "P-001",
      unit_kind: "serial",
      product: product("p-piece", "Glass Film", "piece", []),
      quantity_on_hand: 1,
      initial_meters: null,
      remaining_meters: null,
      credits: { credits_total: 5, credits_remaining: 3 },
    };
    api.listStockUnits.mockResolvedValue({ items: [pieceUnit, rollUnit] });
    api.addItem.mockRejectedValue(
      new ApiError({
        status: 409,
        code: "UNIT_CREDITS_INSUFFICIENT",
        message: "no credits",
      }),
    );
    await renderStock(
      service({
        items: [
          item({
            uuid: "i2",
            barcode: "P-002",
            kind: "full",
            meters: null,
            finished_product: true,
            credits: { credits_total: 5, credits_remaining: 0 },
          }),
        ],
      }),
    );
    // The picker row shows the credits; a roll carries none.
    expect(
      $('[data-unit="P-001"] [data-testid="unit-row-credits"]')?.textContent,
    ).toBe('services.stock.credits {"remaining":"3","total":"5"}');
    expect(
      $('[data-unit="R-001"] [data-testid="unit-row-credits"]'),
    ).toBeNull();
    // The selected item shows its unit's credits and the finished mark.
    const row = $('[data-testid="service-item"]');
    expect(
      row?.querySelector('[data-testid="item-credits"]')?.textContent,
    ).toBe('services.stock.credits {"remaining":"0","total":"5"}');
    expect(row?.textContent).toContain("services.stock.finished_product");

    await click($('[data-unit="P-001"] [data-testid="pick-unit"]'));
    expect($('[data-testid="unit-credits"]')).not.toBeNull();
    await click($('[data-testid="finish-product"]'));
    await submit($('[data-testid="add-unit-form"]'));
    expect(api.addItem).toHaveBeenCalledWith("s1", {
      barcode: "P-001",
      product_uuid: "p-piece",
      kind: "full",
      applied_parts: [],
      finish_product: true,
    });
    expect($('[data-testid="add-error"]')?.textContent).toBe(
      "services.stock.errors.UNIT_CREDITS_INSUFFICIENT",
    );
  });

  it("uses a cut piece with credits whole, without meters (TEC-1242)", async () => {
    const cutUnit: ServiceStockUnit = {
      uuid: "u-cut",
      barcode: "C-001",
      unit_kind: "serial",
      product: product("p-cut", "Black PPF", "piece", []),
      quantity_on_hand: 1,
      initial_meters: "3.00",
      remaining_meters: "3.00",
      credits: { credits_total: 5, credits_remaining: 4 },
    };
    api.listStockUnits.mockResolvedValue({ items: [cutUnit] });
    api.addItem.mockResolvedValue(service());
    await renderStock(service());
    // The row names the cut piece and its credits, not "meters left".
    const row = $('[data-unit="C-001"]');
    expect(row?.textContent).toContain(
      'services.stock.cut_piece {"meters":"3.00"}',
    );
    expect(row?.textContent).not.toContain("services.stock.remaining");
    expect(
      row?.querySelector('[data-testid="unit-row-credits"]')?.textContent,
    ).toBe('services.stock.credits {"remaining":"4","total":"5"}');

    await click($('[data-unit="C-001"] [data-testid="pick-unit"]'));
    // No meters field and no whole-roll switch: the piece is used whole.
    expect($('input[name="meters"]')).toBeNull();
    expect($('[data-testid="whole-roll"]')).toBeNull();
    expect($('[data-testid="cut-piece"]')).not.toBeNull();
    expect($('[data-testid="unit-credits"]')).not.toBeNull();
    await submit($('[data-testid="add-unit-form"]'));
    expect(api.addItem).toHaveBeenCalledWith("s1", {
      barcode: "C-001",
      product_uuid: "p-cut",
      kind: "full",
      applied_parts: [],
    });
  });

  it("quotes the credits of the picked parts and blocks a red level", async () => {
    const pieceUnit: ServiceStockUnit = {
      uuid: "u-piece",
      barcode: "P-001",
      unit_kind: "serial",
      product: product("p-piece", "Body PPF", "piece", [
        "body_kaput",
        "body_tavan",
      ]),
      quantity_on_hand: 1,
      initial_meters: null,
      remaining_meters: null,
      credits: { credits_total: 5, credits_remaining: 2 },
    };
    api.listStockUnits.mockResolvedValue({ items: [pieceUnit] });
    api.quoteCredits.mockImplementation((body: { parts: string[] }) =>
      Promise.resolve(
        body.parts.length === 2
          ? quote({
              required: 3.5,
              remaining: 2,
              charged: 0,
              level: "red",
              legacy: false,
              parts: [
                { part_key: "body_kaput", credits: 1.25, source: "car_model" },
                { part_key: "body_tavan", credits: 2.25, source: "default" },
              ],
            })
          : quote({
              required: 2.15,
              remaining: 2,
              charged: 2,
              level: "yellow",
              legacy: false,
              parts: [
                { part_key: "body_kaput", credits: 2.15, source: "body_type" },
              ],
            }),
      ),
    );
    api.addItem.mockResolvedValue(service());
    await renderStock(service(), ["body_kaput", "body_tavan"]);
    await click($('[data-testid="pick-unit"]'));
    expect(api.quoteCredits).toHaveBeenCalledWith({
      unit_uuid: "u-piece",
      service_uuid: "s1",
      parts: ["body_kaput", "body_tavan"],
    });
    const summary = $('[data-testid="credit-quote"]');
    expect(summary?.getAttribute("data-level")).toBe("red");
    expect($('[data-testid="quote-required"]')?.textContent).toBe("3.5");
    expect($('[data-testid="quote-remaining"]')?.textContent).toBe("2");
    expect(summary?.textContent).toContain(
      "services.stock.quote.source.car_model",
    );
    expect(
      ($('[data-testid="add-unit-submit"]') as HTMLButtonElement).disabled,
    ).toBe(true);
    await submit($('[data-testid="add-unit-form"]'));
    expect(api.addItem).not.toHaveBeenCalled();

    // One part less: within the tolerance (yellow), the remaining 2 go.
    await click($('[data-item-part="body_tavan"]'));
    expect($('[data-testid="credit-quote"]')?.getAttribute("data-level")).toBe(
      "yellow",
    );
    expect($('[data-testid="quote-charged"]')?.textContent).toBe("2");
    expect(
      ($('[data-testid="add-unit-submit"]') as HTMLButtonElement).disabled,
    ).toBe(false);
    await submit($('[data-testid="add-unit-form"]'));
    // The client sends no credit amount; the server computes it.
    expect(api.addItem).toHaveBeenCalledWith("s1", {
      barcode: "P-001",
      product_uuid: "p-piece",
      kind: "full",
      applied_parts: ["body_kaput"],
    });
  });

  it("shows what an item took with its tolerance level", async () => {
    api.listStockUnits.mockResolvedValue({ items: [] });
    await renderStock(
      service({
        items: [
          item({
            uuid: "i3",
            barcode: "P-003",
            kind: "full",
            meters: null,
            credits: { credits_total: 5, credits_remaining: 0 },
            credits_required: 2.15,
            credits_charged: 2,
            credit_level: "yellow",
          }),
        ],
      }),
    );
    expect($('[data-testid="item-credits-charged"]')?.textContent).toBe(
      'services.stock.quote.item_charged {"charged":"2","required":"2.15"}',
    );
  });

  it("offers no credits or finish option for a roll", async () => {
    api.listStockUnits.mockResolvedValue({ items: [rollUnit] });
    api.addItem.mockResolvedValue(service());
    await renderStock(service());
    await click($('[data-testid="pick-unit"]'));
    expect($('[data-testid="unit-credits"]')).toBeNull();
    expect($('[data-testid="finish-product"]')).toBeNull();
    // A roll is used by meters: no credit quote.
    expect(api.quoteCredits).not.toHaveBeenCalled();
  });
});

describe("Last step: service number and completion (TEC-1076)", () => {
  function renderComplete(svc: Service, showCertificateWarnings = true) {
    const props = {
      service: svc,
      onChanged: vi.fn(),
      onBack: vi.fn(),
      onCompleted: vi.fn(),
      showCertificateWarnings,
    };
    return render(createElement(CompleteStep, props)).then(() => props);
  }

  it("completes the service only with services.complete", async () => {
    const done = service({ status: "completed", items_editable: false });
    api.transition.mockResolvedValue(done);

    const noPerm = await renderComplete(service({ items: [item()] }));
    expect($('[data-testid="complete-service"]')).toBeNull();
    expect($('[data-testid="complete-hint"]')).not.toBeNull();
    expect(noPerm.onCompleted).not.toHaveBeenCalled();

    act(() => root.unmount());
    root = createRoot(container);
    granted.set.add("services.complete");
    const props = await renderComplete(service({ items: [item()] }));
    await click($('[data-testid="complete-service"]'));
    expect(api.transition).toHaveBeenCalledWith("s1", "completed");
    expect(props.onCompleted).toHaveBeenCalledWith(done);
  });

  it("does not complete a service without items", async () => {
    granted.set.add("services.complete");
    await renderComplete(service({ items: [] }));
    expect(
      ($('[data-testid="complete-service"]') as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("disables completion and explains the pending approval certificate warning", async () => {
    granted.set.add("services.complete");
    await renderComplete(
      service({
        items: [item()],
        certificate_warnings: [
          {
            uuid: "cw1",
            reason: "missing",
            decision: "pending_approval",
            type: { uuid: "ct1", name: { tr: "PPF Usta", en: "PPF Master" } },
            user: { uuid: "u1", name: "Ada", surname: "Usta" },
          },
        ],
      } as Partial<Service>),
    );
    expect($("[data-testid=certificate-warning-band]")).not.toBeNull();
    expect($("[data-testid=complete-hint]")?.textContent).toContain(
      "certificates.service.complete_pending",
    );
    expect(
      ($('[data-testid="complete-service"]') as HTMLButtonElement).disabled,
    ).toBe(true);
    await click($('[data-testid="complete-service"]'));
    expect(api.transition).not.toHaveBeenCalled();
  });

  it("hides certificate warning controls while the certificates module is off", async () => {
    granted.set.add("services.complete");
    await renderComplete(
      service({
        items: [item()],
        certificate_warnings: [
          {
            uuid: "cw1",
            reason: "missing",
            decision: "pending_approval",
          },
        ],
      } as Partial<Service>),
      false,
    );
    expect($("[data-testid=certificate-warning-band]")).toBeNull();
    expect($('[data-testid="complete-service"]')).not.toBeNull();
  });

  it("enters the service number here and saves it before completing", async () => {
    granted.set.add("services.complete");
    api.serviceNoAvailability.mockResolvedValue({ available: true });
    const renamed = service({ items: [item()], service_no: "OLX12345" });
    api.updateService.mockResolvedValue(renamed);
    const done = service({ status: "completed", service_no: "OLX12345" });
    api.transition.mockResolvedValue(done);
    const props = await renderComplete(service({ items: [item()] }));
    const input = $('input[name="service_no"]') as HTMLInputElement;
    expect(input.value).toBe("DSAB12CD34");
    expect($('[data-testid="summary-parts"]')?.textContent).toContain(
      "services.parts.names.body_kaput",
    );
    await type(input, "https://olexfilms.app/warranty/OLX12345");
    await click($('[data-testid="complete-service"]'));
    expect(api.updateService).toHaveBeenCalledWith("s1", {
      service_no: "OLX12345",
    });
    expect(props.onChanged).toHaveBeenCalledWith(renamed);
    expect(api.transition).toHaveBeenCalledWith("s1", "completed");
    expect(props.onCompleted).toHaveBeenCalledWith(done);
  });

  it("keeps the generated number when it is left alone", async () => {
    granted.set.add("services.complete");
    api.transition.mockResolvedValue(service({ status: "completed" }));
    await renderComplete(service({ items: [item()] }));
    await click($('[data-testid="complete-service"]'));
    expect(api.updateService).not.toHaveBeenCalled();
    expect(api.transition).toHaveBeenCalledWith("s1", "completed");
  });

  it("refuses an invalid or taken number", async () => {
    granted.set.add("services.complete");
    api.serviceNoAvailability.mockResolvedValue({ available: false });
    await renderComplete(service({ items: [item()] }));
    await type($('input[name="service_no"]'), "a b");
    await click($('[data-testid="complete-service"]'));
    expect(toast.error).toHaveBeenCalledWith("services.service_no.invalid");
    expect(api.updateService).not.toHaveBeenCalled();

    api.updateService.mockRejectedValue(
      new ApiError({ status: 409, code: "SERVICE_NO_TAKEN", message: "taken" }),
    );
    await type($('input[name="service_no"]'), "OLX99999");
    await click($('[data-testid="complete-service"]'));
    expect(toast.error).toHaveBeenLastCalledWith("services.service_no.taken");
    expect(api.transition).not.toHaveBeenCalled();
  });

  it("saves the number without services.complete and warns about a signed contract", async () => {
    const renamed = service({ items: [item()], service_no: "OLX12345" });
    api.updateService.mockResolvedValue(renamed);
    api.serviceNoAvailability.mockResolvedValue({ available: true });
    const props = await renderComplete(
      service({
        items: [item()],
        contract: { status: "executed" },
      } as Partial<Service>),
    );
    expect($('[data-testid="complete-service"]')).toBeNull();
    const saveBtn = $('[data-testid="service-no-save"]') as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
    await type($('input[name="service_no"]'), "OLX12345");
    expect($('[data-testid="service-no-contract-hint"]')).not.toBeNull();
    await click($('[data-testid="service-no-save"]'));
    expect(api.updateService).toHaveBeenCalledWith("s1", {
      service_no: "OLX12345",
    });
    expect(props.onChanged).toHaveBeenCalledWith(renamed);
  });

  it("locks the number of a completed service", async () => {
    await renderComplete(
      service({ items: [item()], service_no_editable: false }),
    );
    expect(($('input[name="service_no"]') as HTMLInputElement).disabled).toBe(
      true,
    );
  });
});

describe("Wizard flow: parts, roll and pieces, completion", () => {
  it("applies the step 2 parts to the items and completes on the last step", async () => {
    window.sessionStorage.clear();
    granted.set = new Set([
      "services.write",
      "services.complete",
      "customers.read",
      "vehicles.read",
      "catalog.read",
    ]);
    catalog.listCategories.mockResolvedValue({
      items: [
        {
          uuid: "k1",
          name: "PPF",
          available_parts: ["body_kaput", "body_tavan"],
        },
      ],
      total: 1,
      limit: 100,
      offset: 0,
    });
    api.getService.mockResolvedValue(service());
    api.listStockUnits.mockResolvedValue({ items: [rollUnit, fixedUnit] });
    const withRoll = service({ items: [item()] });
    const withBoth = service({
      items: [
        item(),
        item({
          uuid: "i2",
          product: {
            uuid: "p-fixed",
            sku: "SKU-p-fixed",
            name: "Cleaner",
            unit_type: "piece",
          },
          barcode: "F-001",
          unit_kind: "fixed",
          kind: "full",
          quantity: 2,
          meters: null,
          applied_parts: [],
        }),
      ],
    });
    api.addItem.mockResolvedValueOnce(withRoll).mockResolvedValueOnce(withBoth);
    api.transition.mockResolvedValue(
      service({
        status: "completed",
        items_editable: false,
        items: withBoth.items,
      }),
    );

    const client = await render(
      createElement(ServiceWizardPage, { slug: "acme", uuid: "s1" }),
    );
    // TEC-304: links the measurement step cached for this draft.
    const links = ["service-measurements", "links", "s1"];
    client.setQueryData(links, { links: [] });
    // Step 2 opens first for an existing draft.
    expect($('[data-testid="parts-step"]')).not.toBeNull();
    await click($('path[data-part="body_kaput"]'));
    expect($('[data-testid="parts-count"]')?.textContent).toContain(
      '"count":1',
    );
    expect(window.sessionStorage.getItem("service-wizard-parts:s1")).toBe(
      '["body_kaput"]',
    );

    await click($('[data-step="stock"]'));
    expect($('[data-testid="stock-step"]')).not.toBeNull();

    await click($('[data-unit="R-001"] [data-testid="pick-unit"]'));
    await type($('input[name="meters"]'), "12.5");
    await submit($('[data-testid="add-unit-form"]'));
    expect(api.addItem).toHaveBeenLastCalledWith("s1", {
      barcode: "R-001",
      product_uuid: "p-roll",
      kind: "partial",
      meters: 12.5,
      applied_parts: ["body_kaput"],
    });

    await click($('[data-unit="F-001"] [data-testid="pick-unit"]'));
    await type($('input[name="quantity"]'), "2");
    await submit($('[data-testid="add-unit-form"]'));
    expect(api.addItem).toHaveBeenLastCalledWith("s1", {
      barcode: "F-001",
      product_uuid: "p-fixed",
      kind: "full",
      quantity: 2,
      applied_parts: [],
    });
    expect($$('[data-testid="service-item"]')).toHaveLength(2);

    // TEC-1076: the completion (and the service number) is the last step.
    await click($('[data-step="complete"]'));
    expect($('[data-testid="complete-step"]')).not.toBeNull();
    await click($('[data-testid="complete-service"]'));
    expect(api.transition).toHaveBeenCalledWith("s1", "completed");
    expect(router.push).toHaveBeenCalledWith("/t/acme/services/s1");
    expect(window.sessionStorage.getItem("service-wizard-parts:s1")).toBeNull();
    // The completion's before/after match must be refetched on the detail.
    expect(client.getQueryState(links)?.isInvalidated).toBe(true);
  });
});
