// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  calls: [] as { method: string; path: string; body?: unknown }[],
  bundle: null as unknown,
}));

vi.mock("@/providers/locale-provider", () => ({
  useLocale: () => ({
    t: (key: string, vars?: Record<string, unknown>) =>
      vars ? `${key}:${JSON.stringify(vars)}` : key,
    format: { number: (v: number) => String(v) },
  }),
}));
vi.mock("@/lib/api/platform-request", () => ({
  platformRequest: vi.fn(
    async (method: string, path: string, opts?: { body?: unknown }) => {
      state.calls.push({ method, path, body: opts?.body });
      return state.bundle;
    },
  ),
}));

import type { components } from "@/generated/api";

import { bundleEligible, ProductBundleCard } from "./product-bundle-card";

type Product = components["schemas"]["CatalogProduct"];

const product = (over: Partial<Product> = {}) =>
  ({
    uuid: "p-1",
    sku: "KIT",
    name: "Kit",
    unit_type: "piece",
    uses_fixed_barcode: true,
    ...over,
  }) as Product;

let container: HTMLDivElement;
let root: Root;

const render = async (p: Product, canWrite: boolean) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(ProductBundleCard, { product: p, canWrite }),
      ),
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};

beforeEach(() => {
  state.calls = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("ProductBundleCard (TEC-1341)", () => {
  it("only fixed barcode piece products are bundles", () => {
    expect(bundleEligible(product())).toBe(true);
    expect(bundleEligible(product({ uses_fixed_barcode: false }))).toBe(false);
    expect(bundleEligible(product({ unit_type: "roll_meter" }))).toBe(false);
  });

  it("shows components and the bundles the stock makes", async () => {
    state.bundle = {
      product_uuid: "p-1",
      eligible: true,
      is_bundle: true,
      available: 2,
      used_in: [],
      components: [
        {
          product_uuid: "c-1",
          sku: "SH",
          name: "Shampoo",
          active: true,
          quantity: 2,
          on_hand: 7,
        },
      ],
    };
    await render(product(), true);
    expect(state.calls[0]).toMatchObject({
      method: "GET",
      path: "/v1/catalog/products/p-1/bundle",
    });
    expect(
      container.querySelector('[data-testid="bundle-available"]')?.textContent,
    ).toContain('"n":"2"');
    expect(
      container.querySelector('[data-testid="bundle-components"]')?.textContent,
    ).toContain("SH · Shampoo");
  });

  it("hides the card from readers of a plain fixed barcode product", async () => {
    state.bundle = {
      product_uuid: "p-1",
      eligible: true,
      is_bundle: false,
      available: null,
      used_in: [],
      components: [],
    };
    await render(product(), false);
    expect(
      container.querySelector('[data-testid="product-bundle"]'),
    ).toBeNull();
  });

  it("does not load for serial products", async () => {
    await render(product({ uses_fixed_barcode: false }), true);
    expect(state.calls).toHaveLength(0);
    expect(
      container.querySelector('[data-testid="product-bundle"]'),
    ).toBeNull();
  });
});
