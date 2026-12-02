import type { components } from "@/generated/api";

/**
 * Public warranty page (TEC-189, one page per service since TEC-1005):
 * `/warranty/{code}` reads Go `GET /v1/public/service-warranties/{code}` on
 * the server. code is the service number (printed warranty cards), else a
 * warranty public code (per-warranty links before TEC-1005); the page then
 * moves to `/warranty/{service_no}`. The response has no holder data; since
 * TEC-1353 it carries the whole plate and the dealer's contact.
 */
export type PublicService = components["schemas"]["PublicService"];
export type PublicServiceWarranty =
  components["schemas"]["PublicServiceWarranty"];
export type PublicWarrantyStatus = PublicServiceWarranty["status"];

/**
 * Same shape as the Go path check: new codes are 22 base64url characters,
 * the old hub's warranty numbers (e.g. `DS7K2M9QX4`) are shorter and kept
 * by the migrator (TEC-248).
 */
export const PUBLIC_CODE_RE = /^[A-Za-z0-9_-]{4,32}$/;

/** Outcome of a failed PDF download, shown on the page (`?pdf=`). */
export type PdfNotice = "rate_limited" | "unavailable";

export function parsePdfNotice(
  value: string | string[] | undefined,
): PdfNotice | null {
  const v = Array.isArray(value) ? value[0] : value;
  return v === "rate_limited" || v === "unavailable" ? v : null;
}

/**
 * Same-origin download link of the service PDF (TEC-248, TEC-1005): the
 * route handler forwards it to Go
 * `GET /v1/public/service-warranties/{code}/pdf`.
 */
export function publicWarrantyPdfHref(
  code: string,
  locale: string,
  timeZone: string,
): string {
  const q = new URLSearchParams({ lang: locale, tz: timeZone });
  return `/warranty/${encodeURIComponent(code)}/pdf?${q.toString()}`;
}

export type PublicWarrantyResult =
  | { kind: "ok"; service: PublicService }
  | { kind: "not_found" }
  | { kind: "rate_limited"; retryAfter: number | null }
  | { kind: "error" };

/** Seconds of a Retry-After header (delta-seconds form), else null. */
export function parseRetryAfter(
  value: string | null | undefined,
): number | null {
  if (!value) return null;
  const n = Number.parseInt(value.trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export type UpstreamResponse = {
  status: number;
  headers: Headers;
  body: ArrayBuffer;
};

export type UpstreamFetcher = (
  pathWithQuery: string,
  init: { method: string; headers?: HeadersInit },
) => Promise<UpstreamResponse>;

export type PublicWarrantyRequest = {
  /** Browser IP: the Go per-IP rate limit keys on it. */
  clientIp: string | null;
  /** Browser host: Go resolves the brand from it (K3, K20). */
  forwardedHost: string | null;
};

/** Whether any warranty of the service is active (the PDF is offered). */
export function hasActiveWarranty(service: PublicService): boolean {
  return service.warranties.some((w) => w.status === "active");
}

/**
 * The warranties in display order: active first (soonest end first), then
 * expired, then void.
 */
export function sortWarranties(
  warranties: readonly PublicServiceWarranty[],
): PublicServiceWarranty[] {
  const rank = { active: 0, expired: 1, void: 2 } as const;
  return [...warranties].sort(
    (a, b) =>
      rank[a.status] - rank[b.status] ||
      a.end_at.localeCompare(b.end_at) ||
      a.public_code.localeCompare(b.public_code),
  );
}

/** A warranty box of the public page: one or more merged warranties. */
export type PublicWarrantyGroup = PublicServiceWarranty & {
  /** How many warranties the box stands for (TEC-1342). */
  count: number;
};

/**
 * TEC-1342: warranties of the same stock code (the product name when the
 * code is missing), status and period (same start and end day, i.e. the
 * same duration) are shown as one box with a count; their applied parts
 * are merged. The order of the input is kept.
 */
export function groupWarranties(
  warranties: readonly PublicServiceWarranty[],
): PublicWarrantyGroup[] {
  const out: PublicWarrantyGroup[] = [];
  const byKey = new Map<string, PublicWarrantyGroup>();
  for (const w of warranties) {
    const product = w.product.sku?.trim() || `name:${w.product.name}`;
    const key = [
      product,
      w.status,
      w.start_at.slice(0, 10),
      w.end_at.slice(0, 10),
    ].join("|");
    const seen = byKey.get(key);
    if (seen) {
      seen.count += 1;
      for (const part of w.parts) {
        if (!seen.parts.includes(part)) seen.parts = [...seen.parts, part];
      }
      continue;
    }
    const group = { ...w, parts: [...w.parts], count: 1 };
    byKey.set(key, group);
    out.push(group);
  }
  return out;
}

/**
 * Looks a public code up. A malformed code is not_found without a request
 * (Go answers the same 404); 429 keeps Retry-After; anything else unexpected
 * is error.
 */
export async function fetchPublicWarranty(
  code: string,
  request: PublicWarrantyRequest,
  fetcher: UpstreamFetcher,
): Promise<PublicWarrantyResult> {
  if (!PUBLIC_CODE_RE.test(code)) return { kind: "not_found" };
  const headers = new Headers({ Accept: "application/json" });
  if (request.clientIp) headers.set("X-Forwarded-For", request.clientIp);
  if (request.forwardedHost)
    headers.set("X-Forwarded-Host", request.forwardedHost);

  let res: UpstreamResponse;
  try {
    res = await fetcher(
      `public/service-warranties/${encodeURIComponent(code)}`,
      { method: "GET", headers },
    );
  } catch {
    return { kind: "error" };
  }
  if (res.status === 404) return { kind: "not_found" };
  if (res.status === 429) {
    return {
      kind: "rate_limited",
      retryAfter: parseRetryAfter(res.headers.get("retry-after")),
    };
  }
  if (res.status !== 200) return { kind: "error" };
  try {
    const envelope = JSON.parse(new TextDecoder().decode(res.body)) as {
      data?: PublicService;
    };
    if (!envelope.data?.service_no) return { kind: "error" };
    return { kind: "ok", service: envelope.data };
  } catch {
    return { kind: "error" };
  }
}

/** The warranties counted by the summary of the page (TEC-1353). */
export function warrantyCounts(warranties: readonly PublicServiceWarranty[]): {
  active: number;
  ended: number;
} {
  const active = warranties.filter((w) => w.status === "active").length;
  return { active, ended: warranties.length - active };
}

/** Length of a warranty in the largest whole unit (TEC-1353). */
export type WarrantyTerm = { value: number; unit: "year" | "month" | "day" };

const DAY_MS = 86_400_000;
/** Mean month of the Gregorian calendar, in days. */
const MONTH_DAYS = 30.436875;

/**
 * Start → end as "5 years", "18 months" or "20 days": whole years when the
 * period is a multiple of twelve months, else months, else days. null for
 * an unreadable or empty period.
 */
export function warrantyTerm(
  startAt: string,
  endAt: string,
): WarrantyTerm | null {
  const start = Date.parse(startAt);
  const end = Date.parse(endAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
    return null;
  const days = (end - start) / DAY_MS;
  const months = Math.round(days / MONTH_DAYS);
  if (months >= 12 && months % 12 === 0)
    return { value: months / 12, unit: "year" };
  if (months >= 1) return { value: months, unit: "month" };
  return { value: Math.max(1, Math.round(days)), unit: "day" };
}

/** `tel:` target of a phone as typed (digits and a leading plus only). */
export function phoneHref(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  return `tel:${digits}`;
}

/**
 * Map link of the dealer (TEC-1353): the point when both coordinates are
 * set, else the address search; null without either.
 */
export function dealerMapHref(dealer: PublicService["dealer"]): string | null {
  const base = "https://www.google.com/maps/search/?api=1&query=";
  if (dealer.latitude != null && dealer.longitude != null)
    return `${base}${dealer.latitude},${dealer.longitude}`;
  const address = [dealer.address, dealer.city].filter(Boolean).join(", ");
  return dealer.address ? `${base}${encodeURIComponent(address)}` : null;
}

/** Badge tone of a warranty status. */
export function statusTone(
  status: PublicWarrantyStatus,
): "success" | "warning" | "danger" {
  if (status === "active") return "success";
  if (status === "expired") return "warning";
  return "danger";
}
