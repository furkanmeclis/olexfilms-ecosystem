import { proxyIntegrationsToUpstream } from "@/lib/server/integrations-proxy";

type RouteContext = {
  params: Promise<{ path: string[] }>;
};

/**
 * Integration API (TEC-1351): `X-Api-Key` passthrough to Go
 * `/v1/integrations/*`. No session cookie is read or written. This static
 * segment wins over the panel BFF's `/api/v1/[...path]`, which itself
 * refuses `integrations/*`.
 */
async function handle(request: Request, context: RouteContext) {
  const { path } = await context.params;
  try {
    return await proxyIntegrationsToUpstream(path ?? [], request);
  } catch (err) {
    console.error("[bff:integrations]", (path ?? []).join("/"), err);
    return new Response(
      JSON.stringify({ success: false, error: "internal_error" }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
}

export const GET = handle;
export const POST = handle;
