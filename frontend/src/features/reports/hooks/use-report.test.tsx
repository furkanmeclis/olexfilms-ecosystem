// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ locale: "tr" }));
const api = vi.hoisted(() => ({ report: vi.fn(), catalog: vi.fn() }));

vi.mock("@/providers/locale-provider", () => ({
  useLocale: () => ({ locale: state.locale, t: (k: string) => k }),
}));
vi.mock("@/hooks/use-active-organization", () => ({
  useActiveOrganization: () => ({ uuid: "org-1" }),
}));
vi.mock("@/features/reports/services/reports.service", async (orig) => ({
  ...(await orig<
    typeof import("@/features/reports/services/reports.service")
  >()),
  reportsService: api,
}));

import { useReport, useReportCatalog } from "./use-report";

function Probe() {
  useReport("acme", "stock.summary", { period: "30d" });
  useReportCatalog("acme");
  return null;
}

describe("useReport (TEC-1339)", () => {
  it("sends the UI language and asks again after a language switch", async () => {
    api.report.mockResolvedValue({ report: "stock.summary" });
    api.catalog.mockResolvedValue({ items: [] });
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const root = createRoot(document.createElement("div"));
    const render = () =>
      act(async () => {
        root.render(
          createElement(
            QueryClientProvider,
            { client: qc },
            createElement(Probe),
          ),
        );
      });
    await render();
    expect(api.report).toHaveBeenLastCalledWith(
      "stock.summary",
      expect.objectContaining({ locale: "tr" }),
    );
    expect(api.catalog).toHaveBeenLastCalledWith("tr");

    state.locale = "ar";
    await render();
    expect(api.report).toHaveBeenLastCalledWith(
      "stock.summary",
      expect.objectContaining({ locale: "ar" }),
    );
    expect(api.catalog).toHaveBeenLastCalledWith("ar");
    act(() => root.unmount());
  });
});
