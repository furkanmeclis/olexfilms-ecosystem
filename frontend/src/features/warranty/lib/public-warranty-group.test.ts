import { describe, expect, it } from "vitest";

import { groupWarranties, type PublicServiceWarranty } from "./public-warranty";

const w = (
  code: string,
  over: Partial<PublicServiceWarranty> = {},
): PublicServiceWarranty => ({
  public_code: code,
  status: "active",
  start_at: "2026-11-01T10:00:00Z",
  end_at: "2031-11-01T10:00:00Z",
  days_remaining: 1800,
  product: { name: "PPF Gloss", sku: "PPF-G" },
  category: "PPF",
  parts: [],
  ...over,
});

describe("groupWarranties (TEC-1342)", () => {
  it("merges the same stock code and period into one box with a count", () => {
    const out = groupWarranties([
      w("A", { parts: ["hood"] }),
      w("B", { parts: ["roof", "hood"] }),
      w("C", { end_at: "2028-11-01T10:00:00Z" }), // another duration
      w("D", { product: { name: "Seramik", sku: "CER" } }),
      w("E", { status: "void" }),
    ]);
    expect(out.map((g) => [g.public_code, g.count])).toEqual([
      ["A", 2],
      ["C", 1],
      ["D", 1],
      ["E", 1],
    ]);
    expect(out[0].parts).toEqual(["hood", "roof"]);
  });

  it("falls back to the product name without a stock code", () => {
    const out = groupWarranties([
      w("A", { product: { name: "Film" } }),
      w("B", { product: { name: "Film" } }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].count).toBe(2);
  });
});
