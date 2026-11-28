// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/providers/locale-provider", () => ({
  useLocale: () => ({
    t: (key: string, vars?: Record<string, string>) =>
      vars ? `${key}:${JSON.stringify(vars)}` : key,
    format: { number: (v: number) => String(v) },
  }),
}));

import {
  mount,
  render,
  unmount,
  type Mounted,
} from "@/features/warehouse/components/test-helpers";

import { CollapsibleUnits, UNIT_PREVIEW } from "./order-detail-page";

let m: Mounted;
beforeEach(() => {
  m = mount();
});
afterEach(() => unmount(m));

const units = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    unit_uuid: `u-${i}`,
    barcode: `00-${String(i).padStart(8, "0")}`,
  }));

const chips = () => m.container.querySelectorAll('[data-testid="chip"]');
const toggle = () =>
  m.container.querySelector<HTMLButtonElement>(
    '[data-testid="assigned-units-toggle"]',
  );

describe("CollapsibleUnits (TEC-1333)", () => {
  const renderUnit = (u: { barcode: string }) => (
    <li data-testid="chip">{u.barcode}</li>
  );

  it("shows a short list in full without a toggle", async () => {
    await render(
      m,
      <CollapsibleUnits units={units(5)} renderUnit={renderUnit} />,
    );
    expect(chips()).toHaveLength(5);
    expect(toggle()).toBeNull();
  });

  it("shows the first units of a long list and opens the rest", async () => {
    await render(
      m,
      <CollapsibleUnits units={units(100)} renderUnit={renderUnit} />,
    );
    expect(chips()).toHaveLength(UNIT_PREVIEW);
    expect(toggle()?.textContent).toBe(
      `orders.assign.show_more:{"count":"${100 - UNIT_PREVIEW}"}`,
    );
    await act(async () => toggle()?.click());
    expect(chips()).toHaveLength(100);
    expect(toggle()?.getAttribute("aria-expanded")).toBe("true");
    await act(async () => toggle()?.click());
    expect(chips()).toHaveLength(UNIT_PREVIEW);
  });
});
