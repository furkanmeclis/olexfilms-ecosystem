import { describe, expect, it } from "vitest";

import {
  emptyParts,
  fillFromDefaults,
  invalidParts,
  parseCredits,
  scaleParts,
  sumCredits,
  toleranceLevel,
  unionParts,
} from "./credit-rules";

describe("parseCredits", () => {
  it("reads decimals with a dot or a comma, at most 2 digits", () => {
    expect(parseCredits("1.25")).toBe(1.25);
    expect(parseCredits("0,25")).toBe(0.25);
    expect(parseCredits("3")).toBe(3);
    expect(parseCredits("0")).toBe(0);
    expect(parseCredits(" 2.5 ")).toBe(2.5);
  });

  it("refuses empty, malformed, 3 decimals and above the max", () => {
    expect(parseCredits("")).toBeNull();
    expect(parseCredits("abc")).toBeNull();
    expect(parseCredits("1.255")).toBeNull();
    expect(parseCredits("-1")).toBeNull();
    expect(parseCredits("1001")).toBeNull();
    expect(parseCredits("101", 100)).toBeNull();
  });
});

describe("sumCredits", () => {
  it("adds exactly to 2 decimals", () => {
    expect(sumCredits([0.1, 0.2])).toBe(0.3);
    expect(sumCredits([1.25, 0.25, 2])).toBe(3.5);
  });
});

describe("empty / invalid parts", () => {
  it("lists the parts without a valid value", () => {
    const inputs = { a: "1", b: "", c: "x", d: "0" };
    expect(emptyParts(["a", "b", "c", "d", "e"], inputs)).toEqual([
      "b",
      "c",
      "e",
    ]);
    expect(invalidParts(["a", "b", "c", "d"], inputs)).toEqual(["c"]);
  });
});

describe("fillFromDefaults", () => {
  it("fills empty parts from the default rule and keeps typed ones", () => {
    const res = fillFromDefaults(
      ["a", "b", "c"],
      { a: "5", b: "" },
      { a: 1, b: 2.5 },
    );
    expect(res.inputs).toEqual({ a: "5", b: "2.5" });
    expect(res.filled).toEqual(["b"]);
    expect(res.missing).toEqual(["c"]);
  });

  it("reports every empty part when there is no default", () => {
    const res = fillFromDefaults(["a", "b"], { a: "1" }, {});
    expect(res.filled).toEqual([]);
    expect(res.missing).toEqual(["b"]);
  });
});

describe("scaleParts", () => {
  it("scales 25 down to 1 with the same ratio", () => {
    const parts = ["a", "b", "c"];
    const res = scaleParts(parts, { a: "10", b: "10", c: "5" }, 1);
    expect(res).toEqual({ a: "0.4", b: "0.4", c: "0.2" });
  });

  it("puts the rounding difference on the last filled part", () => {
    const parts = ["a", "b", "c", "d"];
    const res = scaleParts(parts, { a: "1", b: "1", c: "1", d: "" }, 1);
    // 0.33 + 0.33 + 0.34 = 1 (d stays empty)
    expect(res).toEqual({ a: "0.33", b: "0.33", c: "0.34", d: "" });
    const total = sumCredits(["a", "b", "c"].map((p) => Number(res?.[p] ?? 0)));
    expect(total).toBe(1);
  });

  it("skips zero parts for the difference and keeps them zero", () => {
    const res = scaleParts(["a", "b", "c"], { a: "1", b: "2", c: "0" }, 2);
    expect(res).toEqual({ a: "0.67", b: "1.33", c: "0" });
  });

  it("scales up too", () => {
    expect(scaleParts(["a", "b"], { a: "0.5", b: "1.5" }, 4)).toEqual({
      a: "1",
      b: "3",
    });
  });

  it("returns null without a filled value above zero", () => {
    expect(scaleParts(["a"], { a: "" }, 5)).toBeNull();
    expect(scaleParts(["a"], { a: "0" }, 5)).toBeNull();
    expect(scaleParts(["a"], { a: "1" }, Number.NaN)).toBeNull();
  });
});

describe("toleranceLevel", () => {
  const settings = { tolerance_pct: 10, extra_credits: 0.5 };

  it("is ok within the remaining credits", () => {
    expect(toleranceLevel(2, 2, settings)).toEqual({
      level: "ok",
      charged: 2,
    });
  });

  it("is yellow within the percent, orange within the extra", () => {
    // R = 2, 10% = 0.2: 2.15 → over 0.15 ≤ 0.2 → yellow, charges 2.
    expect(toleranceLevel(2.15, 2, settings)).toEqual({
      level: "yellow",
      charged: 2,
    });
    // over 0.6 ≤ 0.2 + 0.5 → orange.
    expect(toleranceLevel(2.6, 2, settings).level).toBe("orange");
    // over 0.8 > 0.7 → red, nothing charged.
    expect(toleranceLevel(2.8, 2, settings)).toEqual({
      level: "red",
      charged: 0,
    });
  });

  it("is red at once without a tolerance", () => {
    expect(
      toleranceLevel(1.01, 1, { tolerance_pct: 0, extra_credits: 0 }).level,
    ).toBe("red");
  });
});

describe("unionParts", () => {
  it("keeps the first-seen order without duplicates", () => {
    expect(unionParts([["a", "b"], ["b", "c"], []])).toEqual(["a", "b", "c"]);
  });
});
