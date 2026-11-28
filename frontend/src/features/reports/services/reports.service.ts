import type { components } from "@/generated/api";
import {
  platformDownloadFile,
  triggerBrowserDownload,
} from "@/lib/api/platform-form-request";
import { platformRequest } from "@/lib/api/platform-request";

type Schemas = components["schemas"];

export type ReportCatalogItem = Schemas["ReportCatalogItem"];
export type ReportEnvelope = Schemas["ReportEnvelope"];

/**
 * TEC-1212: query of one report (TEC-1210 contract): the PeriodBar query
 * (period or range_from / range_to, granularity, compare) plus limit /
 * all_time. Empty values are dropped from the URL.
 */
export type ReportQuery = Readonly<
  Record<string, string | number | boolean | null | undefined>
>;

function toQuery(q: ReportQuery): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(q)) {
    if (v === null || v === undefined || v === "" || v === false) continue;
    if (k === "compare" && v === "none") continue;
    if (k === "period" && q.range_from) continue;
    out[k] = String(v);
  }
  return out;
}

const enc = encodeURIComponent;

export const reportsService = {
  catalog(locale?: string) {
    return platformRequest<{ items: ReportCatalogItem[] }>(
      "GET",
      "/v1/reports/catalog",
      locale ? { query: { locale } } : undefined,
    );
  },
  report(key: string, query: ReportQuery) {
    return platformRequest<ReportEnvelope>("GET", `/v1/reports/${enc(key)}`, {
      query: toQuery(query),
    });
  },
  /** Server export (TEC-1210): same query, xlsx or csv. */
  async exportReport(
    key: string,
    query: ReportQuery,
    format: "xlsx" | "csv",
  ): Promise<void> {
    const { blob, filename } = await platformDownloadFile(
      `/v1/reports/${enc(key)}/export`,
      { ...toQuery(query), format },
    );
    triggerBrowserDownload(blob, filename ?? `${key}.${format}`);
  },
};

export const reportsKeys = {
  all: ["reports"] as const,
  catalog: (org: string) => ["reports", "catalog", org] as const,
  report: (org: string, key: string, query: ReportQuery) =>
    ["reports", "report", org, key, query] as const,
};
