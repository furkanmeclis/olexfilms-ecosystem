import {
  clientIpFromHeaders,
  fetchUpstream,
  forwardedHostFromHeaders,
} from "@/lib/server/upstream";
import { isNullBodyStatus } from "@/lib/server/http-status";

/**
 * Integration API passthrough (TEC-1351): `/api/v1/integrations/*` → Go
 * `/v1/integrations/*`. External machines (e.g. the warranty card printing
 * app) authenticate with `X-Api-Key`; there is no user session.
 *
 * Like the mobile passthrough this proxy holds no session: no cookie is read
 * or forwarded (fetchUpstream strips Cookie and Origin), the panel tokens are
 * never attached and there is no CSRF check (the key is not an ambient
 * credential). The panel BFF refuses `integrations/*`, so a browser session
 * never reaches these endpoints.
 */

/** Request headers an integration may send upstream. */
const FORWARD_REQUEST_HEADERS = [
  "accept",
  "accept-language",
  "content-type",
  "user-agent",
  "x-api-key",
  "x-request-id",
] as const;

/** Response headers returned to the integration. */
const FORWARD_RESPONSE_HEADERS = [
  "content-type",
  "cache-control",
  "retry-after",
  "x-request-id",
] as const;

/** Rejects segments that could escape `/v1/integrations/*` once normalised. */
function isUnsafePath(segments: string[]): boolean {
  if (segments.length === 0) return true;
  return segments.some(
    (seg) => seg === "" || seg === "." || seg === ".." || /[/\\%?#]/.test(seg),
  );
}

function jsonError(status: number, code: string, message: string): Response {
  return new Response(
    JSON.stringify({ success: false, error: { code, message } }),
    {
      status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    },
  );
}

/** Builds the upstream request headers (exported for tests). */
export function integrationsUpstreamHeaders(request: Request): Headers {
  const out = new Headers();
  for (const key of FORWARD_REQUEST_HEADERS) {
    const value = request.headers.get(key);
    if (value) out.set(key, value);
  }
  if (!out.has("accept")) out.set("accept", "application/json");
  // Go rate limits key on the client IP.
  const clientIp = clientIpFromHeaders(request.headers);
  if (clientIp) out.set("X-Forwarded-For", clientIp);
  const forwardedHost = forwardedHostFromHeaders(request.headers);
  if (forwardedHost) out.set("X-Forwarded-Host", forwardedHost);
  return out;
}

export async function proxyIntegrationsToUpstream(
  pathSegments: string[],
  request: Request,
): Promise<Response> {
  if (isUnsafePath(pathSegments)) {
    return jsonError(404, "NOT_FOUND", "Not found");
  }
  const url = new URL(request.url);
  const path = `integrations/${pathSegments.join("/")}${url.search}`;
  const body =
    request.method === "GET" || request.method === "HEAD"
      ? null
      : await request.arrayBuffer();

  let result;
  try {
    result = await fetchUpstream(path, {
      method: request.method,
      headers: integrationsUpstreamHeaders(request),
      body: body && body.byteLength > 0 ? body : null,
    });
  } catch {
    return jsonError(
      503,
      "SERVICE_UNAVAILABLE",
      "The service is temporarily unavailable. Try again shortly.",
    );
  }

  const headers = new Headers();
  for (const key of FORWARD_RESPONSE_HEADERS) {
    const value = result.headers.get(key);
    if (value) headers.set(key, value);
  }
  return new Response(isNullBodyStatus(result.status) ? null : result.body, {
    status: result.status,
    headers,
  });
}
