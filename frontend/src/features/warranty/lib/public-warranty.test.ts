import { describe, expect, it, vi } from "vitest";

import {
  dealerMapHref,
  fetchPublicWarranty,
  parseRetryAfter,
  phoneHref,
  warrantyCounts,
  warrantyTerm,
  hasActiveWarranty,
  sortWarranties,
  statusTone,
  type PublicService,
  type UpstreamFetcher,
} from "./public-warranty";

const CODE = "AbCdEfGhIjKlMnOpQrSt_-";

const sampleService: PublicService = {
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
      public_code: CODE,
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

function reply(status: number, body: unknown, headers: HeadersInit = {}) {
  const fetcher: UpstreamFetcher = vi.fn(async () => ({
    status,
    headers: new Headers(headers),
    body: new TextEncoder().encode(JSON.stringify(body)).buffer as ArrayBuffer,
  }));
  return fetcher;
}

const req = { clientIp: "203.0.113.5", forwardedHost: "olexfilms.app" };

describe("fetchPublicWarranty", () => {
  it("returns the service page and forwards IP and host", async () => {
    const fetcher = reply(200, { success: true, data: sampleService });
    const result = await fetchPublicWarranty(CODE, req, fetcher);
    expect(result).toEqual({ kind: "ok", service: sampleService });
    const [path, init] = vi.mocked(fetcher).mock.calls[0]!;
    expect(path).toBe(`public/service-warranties/${CODE}`);
    const h = new Headers(init.headers);
    expect(h.get("x-forwarded-for")).toBe("203.0.113.5");
    expect(h.get("x-forwarded-host")).toBe("olexfilms.app");
  });

  it("treats a malformed code as not found without a request", async () => {
    const fetcher = reply(200, {});
    expect(await fetchPublicWarranty("bad code", req, fetcher)).toEqual({
      kind: "not_found",
    });
    expect(await fetchPublicWarranty("x".repeat(33), req, fetcher)).toEqual({
      kind: "not_found",
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("accepts an old hub warranty number (TEC-248)", async () => {
    const fetcher = reply(200, {
      data: sampleService,
    });
    const out = await fetchPublicWarranty("DS7K2M9QX4", req, fetcher);
    expect(out.kind).toBe("ok");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("maps 404, 429 and failures", async () => {
    expect(await fetchPublicWarranty(CODE, req, reply(404, {}))).toEqual({
      kind: "not_found",
    });
    expect(
      await fetchPublicWarranty(
        CODE,
        req,
        reply(429, {}, { "Retry-After": "42" }),
      ),
    ).toEqual({ kind: "rate_limited", retryAfter: 42 });
    expect(await fetchPublicWarranty(CODE, req, reply(500, {}))).toEqual({
      kind: "error",
    });
    const broken: UpstreamFetcher = async () => {
      throw new Error("down");
    };
    expect(await fetchPublicWarranty(CODE, req, broken)).toEqual({
      kind: "error",
    });
  });
});

describe("helpers", () => {
  it("orders active warranties first and spots an active one", () => {
    const w = sampleService.warranties[0]!;
    const list = sortWarranties([
      { ...w, public_code: "void1", status: "void" },
      { ...w, public_code: "exp1", status: "expired" },
      { ...w, public_code: "act2", end_at: "2028-01-01T00:00:00Z" },
      w,
    ]);
    expect(list.map((x) => x.public_code)).toEqual([
      CODE,
      "act2",
      "exp1",
      "void1",
    ]);
    expect(hasActiveWarranty(sampleService)).toBe(true);
    expect(
      hasActiveWarranty({
        ...sampleService,
        warranties: [{ ...w, status: "void" }],
      }),
    ).toBe(false);
  });

  it("parses Retry-After seconds", () => {
    expect(parseRetryAfter("30")).toBe(30);
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter("soon")).toBeNull();
    expect(parseRetryAfter("0")).toBeNull();
  });

  it("maps status to badge tone", () => {
    expect(statusTone("active")).toBe("success");
    expect(statusTone("expired")).toBe("warning");
    expect(statusTone("void")).toBe("danger");
  });
});

describe("warrantyCounts (TEC-1353)", () => {
  it("counts active and ended (expired or void) warranties", () => {
    const w = sampleService.warranties[0]!;
    expect(
      warrantyCounts([
        w,
        { ...w, status: "expired" },
        { ...w, status: "void" },
      ]),
    ).toEqual({ active: 1, ended: 2 });
    expect(warrantyCounts([])).toEqual({ active: 0, ended: 0 });
  });
});

describe("warrantyTerm (TEC-1353)", () => {
  it("is whole years for a multiple of twelve months", () => {
    expect(
      warrantyTerm("2026-01-15T10:00:00Z", "2027-01-15T20:59:59Z"),
    ).toEqual({ value: 1, unit: "year" });
    expect(
      warrantyTerm("2026-03-14T00:00:00Z", "2031-03-14T00:00:00Z"),
    ).toEqual({ value: 5, unit: "year" });
  });

  it("is months otherwise and days under a month", () => {
    expect(
      warrantyTerm("2026-03-14T00:00:00Z", "2026-09-14T00:00:00Z"),
    ).toEqual({ value: 6, unit: "month" });
    expect(
      warrantyTerm("2025-01-20T00:00:00Z", "2026-07-20T00:00:00Z"),
    ).toEqual({ value: 18, unit: "month" });
    expect(
      warrantyTerm("2026-03-01T00:00:00Z", "2026-03-11T00:00:00Z"),
    ).toEqual({ value: 10, unit: "day" });
  });

  it("is null for an empty or unreadable period", () => {
    expect(
      warrantyTerm("2026-03-01T00:00:00Z", "2026-03-01T00:00:00Z"),
    ).toBeNull();
    expect(warrantyTerm("x", "2026-03-01T00:00:00Z")).toBeNull();
  });
});

describe("dealer contact links (TEC-1353)", () => {
  it("keeps digits and the leading plus in the tel link", () => {
    expect(phoneHref("+90 (212) 555 01 42")).toBe("tel:+902125550142");
    expect(phoneHref("0212 555+01 42")).toBe("tel:02125550142");
  });

  it("links the map point, else the address, else nothing", () => {
    expect(dealerMapHref(sampleService.dealer)).toBe(
      "https://www.google.com/maps/search/?api=1&query=40.9765,28.7873",
    );
    expect(
      dealerMapHref({
        ...sampleService.dealer,
        latitude: null,
        longitude: null,
      }),
    ).toBe(
      "https://www.google.com/maps/search/?api=1&query=Florya%20Cad.%20No%3A%201%2C%20%C4%B0stanbul",
    );
    expect(
      dealerMapHref({
        ...sampleService.dealer,
        latitude: null,
        longitude: null,
        address: null,
      }),
    ).toBeNull();
  });
});
