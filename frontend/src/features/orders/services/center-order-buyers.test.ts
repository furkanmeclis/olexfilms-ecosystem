import { beforeEach, describe, expect, it, vi } from "vitest";

const req = vi.hoisted(() => ({ platformRequest: vi.fn() }));
vi.mock("@/lib/api/platform-request", () => ({
  platformRequest: req.platformRequest,
}));

import { ordersService } from "./orders.service";

describe("listCenterOrderBuyers (TEC-1336)", () => {
  beforeEach(() => req.platformRequest.mockReset());

  it("lists the center's active distributors and its dealers", async () => {
    req.platformRequest.mockImplementation(
      (_m: string, _p: string, opts?: { query?: { type?: string } }) =>
        Promise.resolve({
          items:
            opts?.query?.type === "distributor"
              ? [
                  {
                    uuid: "d1",
                    name: "İran",
                    status: "active",
                    parent: { uuid: "c" },
                  },
                  {
                    uuid: "d2",
                    name: "Pasif",
                    status: "suspended",
                    parent: { uuid: "c" },
                  },
                  {
                    uuid: "d3",
                    name: "Başka",
                    status: "active",
                    parent: { uuid: "x" },
                  },
                ]
              : [
                  {
                    uuid: "b1",
                    name: "Bayi",
                    status: "active",
                    parent: { uuid: "c" },
                  },
                  {
                    uuid: "b2",
                    name: "Alt bayi",
                    status: "active",
                    parent: { uuid: "d1" },
                  },
                ],
        }),
    );
    const out = await ordersService.listCenterOrderBuyers("c", "");
    expect(out).toEqual([
      { uuid: "d1", name: "İran", type: "distributor" },
      { uuid: "b1", name: "Bayi", type: "dealer" },
    ]);
  });
});
