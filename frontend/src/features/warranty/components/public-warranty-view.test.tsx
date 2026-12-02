// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { registerMessages } from "@/lib/i18n/messages";
import ar from "@/locales/ar";
import tr from "@/locales/tr";

import type {
  PublicService,
  PublicWarrantyResult,
} from "../lib/public-warranty";
import {
  PublicWarrantySkeleton,
  PublicWarrantyView,
} from "./public-warranty-view";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const service: PublicService = {
  service_no: "DS7K2M9QX4",
  package: "Full body",
  service_date: "2026-01-15T10:00:00Z",
  brand: { name: "Olexfilms", slug: "olex" },
  dealer: {
    name: "AFM Florya",
    city: "İstanbul",
    phone: "+90 212 555 01 42",
    address: "Florya Cad. No: 1",
    latitude: 40.9765,
    longitude: 28.7873,
  },
  vehicle: {
    brand_name: "BMW",
    brand_logo_uuid: "0b5c4a39-6a43-4d47-9a3f-1f3a2b4c5d6e",
    model_name: "M3",
    model_year: 2024,
    plate_masked: "34 *** 12",
    vin_last4: "6752",
    plate: "34 ABC 112",
    plate_country: "TR",
  },
  warranties: [
    {
      public_code: "AbCdEfGhIjKlMnOpQrSt_-",
      status: "active",
      start_at: "2026-01-15T10:00:00Z",
      end_at: "2027-01-15T20:59:59Z",
      days_remaining: 105,
      product: { name: "Olex PPF Gloss" },
      category: "PPF",
      parts: ["body_kaput"],
    },
  ],
};

function withStatus(status: "expired" | "void"): PublicService {
  return {
    ...service,
    warranties: service.warranties.map((w) => ({
      ...w,
      status,
      days_remaining: 0,
    })),
  };
}

let container: HTMLDivElement;
let root: Root;

beforeAll(() => {
  registerMessages("tr", tr);
  registerMessages("ar", ar);
});

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(
  result: PublicWarrantyResult,
  locale: "en" | "tr" | "ar" = "en",
  extra: { pdfNotice?: "rate_limited" | "unavailable" | null } = {},
) {
  act(() =>
    root.render(
      createElement(PublicWarrantyView, {
        result,
        locale,
        timeZone: "Europe/Istanbul",
        path: "/warranty/DS7K2M9QX4",
        // Half way through 2026-01-15 → 2027-01-15.
        now: new Date("2026-07-16T15:30:00Z"),
        ...extra,
      }),
    ),
  );
}

describe("PublicWarrantyView", () => {
  it("shows the vehicle with the whole plate and the trim package (TEC-1353)", () => {
    render({ kind: "ok", service });
    expect(container.querySelector('[data-screen="warranty"]')).not.toBeNull();
    const vehicle = container.querySelector('[data-slot="vehicle"]');
    expect(vehicle?.textContent).toContain("BMW M3");
    expect(vehicle?.textContent).toContain("2024");
    expect(
      container.querySelector('[data-slot="vehicle-package"]')?.textContent,
    ).toBe("Full body");
    expect(container.querySelector('[data-slot="plate"]')?.textContent).toBe(
      "34 ABC 112",
    );
    expect(
      container.querySelector('[data-slot="plate-country"]')?.textContent,
    ).toBe("TR");
    expect(
      container.querySelector('[data-slot="service-no"]')?.textContent,
    ).toBe("DS7K2M9QX4");
    // The masked plate, the VIN and the service date left the page.
    const text = container.textContent ?? "";
    expect(text).not.toContain("34 *** 12");
    expect(text).not.toContain("6752");
    const logo = container.querySelector<HTMLImageElement>(
      '[data-slot="vehicle-brand-logo"]',
    );
    expect(logo?.getAttribute("src")).toContain(
      "/brand-logos/0b5c4a39-6a43-4d47-9a3f-1f3a2b4c5d6e",
    );
  });

  it("falls back to the masked plate and hides the country badge", () => {
    render({
      kind: "ok",
      service: {
        ...service,
        vehicle: { ...service.vehicle, plate: null, plate_country: null },
      },
    });
    expect(container.querySelector('[data-slot="plate"]')?.textContent).toBe(
      "34 *** 12",
    );
    expect(container.querySelector('[data-slot="plate-country"]')).toBeNull();
  });

  it("shows the warranty with status, period and dates, without days or parts", () => {
    render({ kind: "ok", service });
    const item = container.querySelector('[data-slot="warranty-item"]');
    const badge = item?.querySelector("[data-status]");
    expect(badge?.getAttribute("data-status")).toBe("active");
    expect(badge?.textContent).toBe("Active");
    expect(item?.textContent).toContain("Olex PPF Gloss");
    expect(item?.textContent).toContain("PPF");
    expect(
      item?.querySelector('[data-slot="warranty-term"]')?.textContent,
    ).toBe("1 year");
    expect(item?.textContent).toContain("Jan 15, 2026");
    expect(item?.textContent).toContain("Jan 15, 2027");
    expect(container.querySelector('[data-slot="days-remaining"]')).toBeNull();
    expect(container.textContent).not.toContain("Hood");
    expect(container.textContent).not.toContain("body_kaput");
  });

  it("counts active and ended warranties in the summary", () => {
    const w = service.warranties[0]!;
    render(
      {
        kind: "ok",
        service: {
          ...service,
          warranties: [
            w,
            { ...w, public_code: "Second1234", status: "expired" },
            { ...w, public_code: "Third12345", status: "void" },
          ],
        },
      },
      "tr",
    );
    expect(
      container.querySelector('[data-summary="active"]')?.textContent,
    ).toBe("Aktif garanti: 1");
    expect(container.querySelector('[data-summary="ended"]')?.textContent).toBe(
      "Biten garanti: 2",
    );
  });

  it("shows only the ended count when no warranty is active", () => {
    render({ kind: "ok", service: withStatus("expired") });
    expect(container.querySelector("[data-status]")?.textContent).toBe(
      "Expired",
    );
    expect(container.querySelector('[data-summary="active"]')).toBeNull();
    expect(container.querySelector('[data-summary="ended"]')?.textContent).toBe(
      "Ended warranties: 1",
    );
    // An ended warranty has no progress bar.
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
  });

  it("keeps the dealer contact closed behind the phone button", () => {
    render({ kind: "ok", service }, "tr");
    const details = container.querySelector<HTMLDetailsElement>(
      '[data-slot="dealer-contact"]',
    );
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    const summary = details?.querySelector("summary");
    expect(summary?.getAttribute("aria-label")).toBe("AFM Florya: İletişim");
    expect(summary?.textContent).toContain("AFM Florya");
    expect(summary?.textContent).toContain("İstanbul");
    expect(
      details?.querySelector('[data-slot="dealer-address"]')?.textContent,
    ).toBe("Florya Cad. No: 1");
    const phone = details?.querySelector<HTMLAnchorElement>(
      '[data-slot="dealer-phone"]',
    );
    expect(phone?.getAttribute("href")).toBe("tel:+902125550142");
    expect(phone?.textContent).toBe("+90 212 555 01 42");
    const map = details?.querySelector<HTMLAnchorElement>(
      '[data-slot="dealer-map"]',
    );
    expect(map?.getAttribute("href")).toBe(
      "https://www.google.com/maps/search/?api=1&query=40.9765,28.7873",
    );
    expect(map?.getAttribute("rel")).toContain("noopener");
    expect(map?.textContent).toBe("Haritada aç");
  });

  it("shows a dealer without contact as a plain card", () => {
    render({
      kind: "ok",
      service: {
        ...service,
        dealer: {
          name: "Çukurova Oto Film",
          city: "",
          phone: null,
          address: null,
          latitude: null,
          longitude: null,
        },
      },
    });
    expect(container.querySelector('[data-slot="dealer-contact"]')).toBeNull();
    expect(
      container.querySelector('[data-slot="dealer"]')?.textContent,
    ).toContain("Çukurova Oto Film");
  });

  it("renders the not found screen", () => {
    render({ kind: "not_found" }, "tr");
    expect(container.querySelector('[data-screen="not-found"]')).not.toBeNull();
    expect(container.textContent).toContain("Garanti bulunamadı");
    expect(container.querySelector('[data-slot="retry"]')).toBeNull();
    expect(container.querySelectorAll("h1")).toHaveLength(1);
  });

  it("renders the rate limited screen with the wait time and a retry link", () => {
    render({ kind: "rate_limited", retryAfter: 30 });
    expect(
      container.querySelector('[data-screen="rate-limited"]'),
    ).not.toBeNull();
    expect(container.textContent).toContain("Try again in 30 seconds.");
    const retry = container.querySelector<HTMLAnchorElement>(
      '[data-slot="retry"]',
    );
    expect(retry?.getAttribute("href")).toBe("/warranty/DS7K2M9QX4?lang=en");
    expect(retry?.textContent).toBe("Try again");
  });

  it("renders the error screen as an alert with a retry link", () => {
    render({ kind: "error" });
    const screen = container.querySelector('[data-screen="error"]');
    expect(screen?.getAttribute("role")).toBe("alert");
    expect(screen?.querySelector('[data-slot="retry"]')).not.toBeNull();
  });

  it("is right-to-left in Arabic with native digits and a left-to-right plate", () => {
    render({ kind: "ok", service }, "ar");
    const main = container.querySelector("main");
    expect(main?.getAttribute("dir")).toBe("rtl");
    expect(main?.getAttribute("lang")).toBe("ar");
    expect(container.querySelector("[data-status]")?.textContent).toBe("نشط");
    const ltr = Array.from(container.querySelectorAll('[dir="ltr"]')).map(
      (n) => n.textContent,
    );
    expect(ltr).toContain("TR34 ABC 112");
    expect(ltr).toContain("+90 212 555 01 42");
    expect(
      container.querySelector('[data-summary="active"]')?.textContent,
    ).toContain("١");
  });

  it("shows the elapsed-period progress bar (TEC-248)", () => {
    render({ kind: "ok", service });
    const bar = container.querySelector('[role="progressbar"]');
    expect(bar).not.toBeNull();
    expect(bar?.getAttribute("aria-valuenow")).toBe("50");
    expect(bar?.getAttribute("data-percent")).toBe("50");
    expect(bar?.getAttribute("data-tone")).toBe("success");
    expect(bar?.getAttribute("aria-label")).toBeTruthy();
  });

  it("turns the bar to the warning tone in the last 30 days", () => {
    act(() =>
      root.render(
        createElement(PublicWarrantyView, {
          result: { kind: "ok", service },
          locale: "en",
          timeZone: "Europe/Istanbul",
          path: "/warranty/DS7K2M9QX4",
          now: new Date("2026-12-28T12:00:00Z"),
        }),
      ),
    );
    expect(
      container
        .querySelector('[data-slot="warranty-progress"]')
        ?.getAttribute("data-tone"),
    ).toBe("warning");
    expect(
      container.querySelector('[data-summary="active"]')?.textContent,
    ).toBe("Active warranties: 1");
  });

  it("links the anonymous PDF of an active warranty (TEC-248)", () => {
    render({ kind: "ok", service }, "tr");
    const link = container.querySelector<HTMLAnchorElement>(
      '[data-slot="pdf-download"]',
    );
    expect(link?.getAttribute("href")).toBe(
      "/warranty/DS7K2M9QX4/pdf?lang=tr&tz=Europe%2FIstanbul",
    );
    expect(link?.textContent).toContain("Garanti belgesini indir");
    expect(container.querySelector('[data-slot="pdf-notice"]')).toBeNull();
  });

  it("has no PDF link for an expired or void warranty", () => {
    render({
      kind: "ok",
      service: withStatus("void"),
    });
    expect(container.querySelector('[data-slot="pdf-download"]')).toBeNull();
    expect(container.querySelector("[data-status]")?.textContent).toBe(
      "Voided",
    );
  });

  it("shows the notice of a failed PDF download", () => {
    render({ kind: "ok", service }, "en", { pdfNotice: "rate_limited" });
    const notice = container.querySelector('[data-slot="pdf-notice"]');
    expect(notice?.getAttribute("role")).toBe("alert");
    expect(notice?.textContent).toContain("Too many lookups");
  });

  it("renders not found without vehicle logo, progress or PDF link", () => {
    render({ kind: "not_found" });
    expect(container.querySelector('[data-screen="not-found"]')).not.toBeNull();
    expect(
      container.querySelector('[data-slot="vehicle-brand-logo"]'),
    ).toBeNull();
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    expect(container.querySelector('[data-slot="pdf-download"]')).toBeNull();
    expect(
      container.querySelector('[data-slot="warranty-summary"]'),
    ).toBeNull();
  });

  it("lists every warranty of the service", () => {
    const w = service.warranties[0]!;
    render(
      {
        kind: "ok",
        service: {
          ...service,
          warranties: [
            w,
            {
              ...w,
              public_code: "Second1234",
              product: { name: "Olex Ceramic" },
              end_at: "2026-07-15T10:00:00Z",
              parts: [],
            },
          ],
        },
      },
      "tr",
    );
    const items = container.querySelectorAll('[data-slot="warranty-item"]');
    expect(items).toHaveLength(2);
    expect(container.textContent).toContain("Olex Ceramic");
    const terms = Array.from(
      container.querySelectorAll('[data-slot="warranty-term"]'),
    ).map((n) => n.textContent);
    expect(terms).toContain("1 yıl");
    expect(terms).toContain("6 ay");
  });

  it("opens every language from the menu with ?lang=", () => {
    render({ kind: "not_found" });
    const menu = container.querySelector('[data-slot="language-menu"]');
    expect(menu?.querySelector("summary")?.getAttribute("aria-label")).toBe(
      "Language",
    );
    expect(menu?.querySelector("summary")?.textContent).toContain("English");
    const links = container.querySelectorAll("nav a");
    expect(links).toHaveLength(15);
    expect(links[0]?.getAttribute("href")).toBe("/warranty/DS7K2M9QX4?lang=tr");
    expect(
      container.querySelector('nav a[aria-current="true"]')?.textContent,
    ).toBe("English");
  });

  it("shows the vertical logo and the footer credit on every screen", () => {
    render({ kind: "error" });
    expect(
      container.querySelector('[data-slot="brand-logo"]')?.getAttribute("src"),
    ).toBe("/olex-logo-dikey.svg");
    expect(
      container.querySelector('[data-slot="powered-by"]')?.textContent,
    ).toBe("Powered by Technowide");
  });
});

describe("PublicWarrantySkeleton", () => {
  it("is a busy status on the same surface", () => {
    act(() => root.render(createElement(PublicWarrantySkeleton)));
    const main = container.querySelector("main");
    expect(main?.getAttribute("data-slot")).toBe("public-warranty");
    expect(main?.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelector('[role="status"]')).not.toBeNull();
  });
});
