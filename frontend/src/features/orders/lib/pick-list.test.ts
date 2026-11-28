import { describe, expect, it } from "vitest";

import {
  pickLineAssigned,
  pickLineDone,
  pickLineIsMeter,
  pickLineRequested,
  pickRowAmount,
} from "./pick-list";

const t = (key: string) => key.replace("orders.unit.", "");
const num = (v: number, o?: Intl.NumberFormatOptions) =>
  new Intl.NumberFormat("tr-TR", o).format(v);

describe("pick list amounts (TEC-1337)", () => {
  // A meter line of a box product (sold by the meter): unit type "piece".
  const meterLine = { meters: "10.00", quantity: null, assigned: "10.00" };
  const boxLine = { meters: null, quantity: 4, assigned: "1" };

  it("reads the measure from the line, not the product type", () => {
    expect(pickLineIsMeter(meterLine)).toBe(true);
    expect(pickLineIsMeter(boxLine)).toBe(false);
    expect(pickLineRequested(meterLine, t, num)).toBe("10 m");
    expect(pickLineAssigned(meterLine, t, num)).toBe("10 m");
    expect(pickLineRequested(boxLine, t, num)).toBe("4 pcs");
    expect(pickLineAssigned(boxLine, t, num)).toBe("1 pcs");
  });

  it("marks a line done when its amount is assigned", () => {
    expect(pickLineDone(meterLine)).toBe(true);
    expect(pickLineDone(boxLine)).toBe(false);
    expect(
      pickLineDone({ meters: "2.5", quantity: null, assigned: "1.25" }),
    ).toBe(false);
  });

  it("shows a row's meters or pieces", () => {
    expect(pickRowAmount({ meters: "10.00", quantity: null }, t, num)).toBe(
      "10 m",
    );
    expect(pickRowAmount({ meters: "2.50", quantity: null }, t, num)).toBe(
      "2,5 m",
    );
    expect(pickRowAmount({ meters: null, quantity: 3 }, t, num)).toBe("3 pcs");
    expect(pickRowAmount({ meters: null, quantity: null }, t, num)).toBe("—");
  });
});
