import type { components } from "@/generated/api";
import { platformRequest } from "@/lib/api/platform-request";

export type CreditCode = components["schemas"]["CreditCode"];

/** Platform super admin "Kod kredisi" (2026-12-11). */
export const creditCodesService = {
  lookup(barcode: string) {
    return platformRequest<CreditCode[]>(
      "GET",
      `/v1/platform/stock/credit-codes?${new URLSearchParams({ barcode })}`,
    );
  },
  /** The remaining credits become exactly `credits` (not added). */
  setCredits(unitUUID: string, credits: number) {
    return platformRequest<CreditCode>(
      "PUT",
      `/v1/platform/stock/units/${encodeURIComponent(unitUUID)}/credits`,
      { body: { credits } },
    );
  },
};
